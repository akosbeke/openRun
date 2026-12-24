import { chainEnd, deepEqual, isOpenEndedBase, plannedId, withCopies } from '@plansays/engine';
import type {
  ActivityRecord,
  DistanceUnit,
  IsoDate,
  Plan,
  PlanRequest,
  RunSummary,
  TrackPoint,
} from '@plansays/engine';
import { ACTIVITIES_KEY, sortNewest } from '../activityStore';
import { ARCHIVE_KEY, ARCHIVE_REJECTED_KEY, archiveKey, loadWholeArchive } from '../archiveStore';
import {
  advance,
  archived,
  followersStart,
  linkedRunIds,
  rebuildNext,
  startTimesBefore,
} from '@plansays/training';
import type { ArchivedPlan, ChainState, StartTimes } from '@plansays/training';
import { localToday } from '../dates';
import { chainOf, collectExport } from '../export/collect';
import type { ExportSnapshot, Missing } from '../export/collect';
import { FITNESS_KEY, saveFitnessLog } from '../fitnessLog';
import { saveHrSetting } from '../hrSetting';
import { IMPORT_KEY } from '../import/importState';
import { LANGUAGE_KEY } from '../language';
import { newId, saveChain } from '../planStore';
import type { PlanStorage } from '../planStore';
import { RUNS_REJECTED_KEY, RUN_SUMMARIES_KEY } from '../runStore';
import { DRAFT_KEY } from '../setup/storage';
import { START_TIMES_KEY, START_TIMES_REJECTED_KEY, saveStartTimes } from '../startTimeStore';
import { THEME_KEY } from '../theme';
import { UNIT_KEY, saveUnit } from '../unit';
import { INDOOR_KEY } from '../watch/indoor';
import type { RestoreFile } from './read';

export type KeyChanges = {
  readonly set: ReadonlyMap<string, string>;
  readonly remove: readonly string[];
};

export type PlanLine = { readonly request: PlanRequest; readonly end?: IsoDate }; // no end: open-ended

export type RestoreSummary = {
  readonly savedAt?: string;
  readonly plan:
    | ({ readonly kind: 'restored' } & PlanLine)
    | { readonly kind: 'unreadable' | 'none'; readonly planHere: boolean };
  readonly toPastPlans?: PlanLine; // this device's current plan
  readonly pastPlansAdded: number;
  readonly runsAdded: number;
  readonly runsHere: number; // in both
  readonly activitiesAdded: number;
  readonly activitiesUnreadableHere: boolean; // replaced when the file has activities
  readonly startTimesChanged: number; // those here from today on that are gone or different
  readonly unlogged: number;
  readonly unreadable: readonly Missing[];
  readonly incomplete: boolean;
};

export type Merged = {
  readonly changes: KeyChanges;
  readonly tracks: ReadonlyMap<string, readonly TrackPoint[]>; // only those to add
  readonly summary: RestoreSummary;
};

type Read = Pick<PlanStorage, 'getItem'>;

class Changes implements KeyChanges {
  readonly set = new Map<string, string>();
  readonly remove: string[] = [];

  setItem(key: string, value: string): boolean {
    this.set.set(key, value);
    return true;
  }
}

// The file's plans, brought up to today; chain is left out unless its current plan is restored
type FilePlans = {
  readonly chain?: ChainState;
  readonly past: ReadonlyMap<string, ArchivedPlan>;
  readonly displaced: readonly ArchivedPlan[]; // past plans whose id an ended plan took
  readonly startTimes: StartTimes; // without those a plan that followed since would take over
};

type Content = Pick<ArchivedPlan, 'plan' | 'raceResult' | 'end'>;

const sameContent = (a: Content, b: Content): boolean =>
  deepEqual(a.plan, b.plan) && deepEqual(a.raceResult, b.raceResult) && a.end === b.end;

function bringUpToDate(
  { snapshot }: RestoreFile,
  unit: DistanceUnit,
  today: IsoDate,
  now: Date,
): FilePlans {
  const past = new Map(snapshot.pastPlans.map((entry) => [entry.id, entry]));
  const displaced: ArchivedPlan[] = [];
  const { startTimes = {} } = snapshot;
  if (snapshot.training === null) return { past, displaced, startTimes };
  const start = rebuildNext(chainOf(snapshot.training), unit);
  const advanced = advance(start, today, now.toISOString(), unit);
  const { state, archived } = advanced;
  for (const entry of archived) {
    const old = past.get(entry.id);
    if (old && !sameContent(old, entry)) displaced.push(old);
    past.set(entry.id, entry);
  }
  const followers = followersStart(start, advanced);
  return {
    chain: state,
    past,
    displaced,
    startTimes: followers === undefined ? startTimes : startTimesBefore(startTimes, followers),
  };
}

// The plans of a chain by the id each has or gets in the archive
const livePlans = (chain: ChainState | undefined, now: Date): Map<string, Content> =>
  new Map<string, Content>(
    chain && [
      [chain.currentId, archived(chain, 'completed', now.toISOString())],
      ...(chain.next ? [[chain.next.id, { plan: chain.next.plan }] as const] : []),
    ],
  );

type PlansHere = {
  readonly past: ReadonlyMap<string, ArchivedPlan>;
  readonly unreadable: readonly string[];
  readonly listed: ReadonlySet<string>;
  readonly moved?: ArchivedPlan; // the current plan, when the file's plan takes its place
  readonly raceId?: string; // the past race plan that the plan staying here points to
};

// A plan can be stored but not listed, such as after the list became unreadable, so the ids the
// restore takes are looked up too: writing one of them must not lose a plan
function plansHere(
  storage: Read,
  chain: ChainState | undefined,
  restored: boolean,
  takenIds: readonly string[],
  now: Date,
): PlansHere {
  const list = loadWholeArchive(storage);
  const listed = new Set([...list.entries.map((e) => e.id), ...list.droppedIds]);
  const unlisted = takenIds.filter(
    (id) => !listed.has(id) && storage.getItem(archiveKey(id)) !== null,
  );
  const found = loadWholeArchive({
    getItem: (key) => (key === ARCHIVE_KEY ? JSON.stringify(unlisted) : storage.getItem(key)),
  });
  return {
    past: new Map([...list.entries, ...found.entries].map((e) => [e.id, e])),
    unreadable: [...new Set([...list.droppedIds, ...found.droppedIds])],
    listed,
    ...(chain &&
      restored && {
        moved: archived(chain, chain.fallback ? 'completed' : 'abandoned', now.toISOString()),
      }),
    ...(chain?.raceId !== undefined && !restored && { raceId: chain.raceId }),
  };
}

// The file's past plans under the ids they get. One whose id belongs to a current or next plan, to
// a plan that ended since, or to the race plan the recovery here points to, gets a new id unless an
// equal plan is kept
function fileCopies(
  { past, displaced }: FilePlans,
  live: ReadonlyMap<string, Content>,
  here: PlansHere,
  freshId: () => string,
): Map<string, ArchivedPlan> {
  const own = [...here.past.values(), ...(here.moved ? [here.moved] : [])];
  const copies = new Map<string, ArchivedPlan>();
  const clashing = [...displaced];
  for (const [id, entry] of past) {
    if (live.has(id) || (id === here.raceId && here.past.has(id))) clashing.push(entry);
    else copies.set(id, entry);
  }
  for (const entry of clashing) {
    const kept = [...own, ...live.values(), ...copies.values()];
    if (kept.some((e) => sameContent(e, entry))) continue;
    const id = freshId();
    copies.set(id, { ...entry, id });
  }
  return copies;
}

const planLine = (plan: Plan): PlanLine => ({
  request: plan.request,
  ...(!isOpenEndedBase(plan) && { end: chainEnd(plan) }),
});

function mergePastPlans(
  storage: Read,
  file: FilePlans,
  live: ReadonlyMap<string, Content>,
  here: PlansHere,
  now: Date,
  changes: Changes,
): Pick<RestoreSummary, 'toPastPlans' | 'pastPlansAdded'> {
  const { past, unreadable, listed, moved } = here;
  const stored = (id: string) => storage.getItem(archiveKey(id));
  const used = new Set([...live.keys(), ...file.past.keys(), ...past.keys(), ...unreadable]);
  if (moved) used.add(moved.id);
  const freshId = () => {
    let id = newId(now);
    while (used.has(id) || stored(id) !== null) id = newId(now);
    used.add(id);
    return id;
  };
  const copies = fileCopies(file, live, here, freshId);

  // Past plans after the restore: when each was archived, and its text when it has to be written
  const final = new Map<string, { archivedAt: string; text?: string }>();
  const write = (id: string, entry: ArchivedPlan) =>
    final.set(id, { archivedAt: entry.archivedAt, text: JSON.stringify({ ...entry, id }) });
  for (const [id, entry] of copies) write(id, entry);

  if (moved) {
    const clash = live.get(moved.id) ?? copies.get(moved.id);
    if (clash === undefined) write(moved.id, moved);
    else if (!sameContent(clash, moved)) write(freshId(), moved);
  }

  for (const [id, entry] of past) {
    const { archivedAt } = entry;
    const twin = moved?.id === id ? moved : undefined;
    if (twin && sameContent(twin, entry)) continue;
    const holder = live.get(id) ?? copies.get(id) ?? twin;
    if (holder === undefined) final.set(id, { archivedAt });
    else if (!sameContent(holder, entry)) {
      // From the stored text, so what the loader leaves out stays too
      const fresh = freshId();
      const raw = JSON.parse(stored(id) ?? '') as Record<string, unknown>;
      final.set(fresh, { archivedAt, text: JSON.stringify({ ...raw, id: fresh }) });
    } else if (!live.has(id)) final.set(id, { archivedAt });
  }

  const unreadableIds: string[] = [];
  for (const id of unreadable) {
    if (copies.has(id)) continue;
    const text = stored(id);
    if (!live.has(id) && !final.has(id)) unreadableIds.push(id);
    else if (text !== null) {
      const fresh = freshId();
      changes.setItem(archiveKey(fresh), text);
      unreadableIds.push(fresh);
    }
  }

  for (const [id, { text }] of final) {
    if (text !== undefined) changes.setItem(archiveKey(id), text);
  }
  const newestFirst = [...final].sort(
    ([, a], [, b]) => Date.parse(b.archivedAt) - Date.parse(a.archivedAt),
  );
  const ids = [...newestFirst.map(([id]) => id), ...unreadableIds];
  changes.setItem(ARCHIVE_KEY, JSON.stringify(ids));
  const kept = new Set(ids);
  for (const id of [...past.keys(), ...unreadable]) {
    if (!kept.has(id) && stored(id) !== null) changes.remove.push(archiveKey(id));
  }

  const shownHere = (id: string, entry: ArchivedPlan) => {
    const own = listed.has(id) ? past.get(id) : undefined;
    return [own, moved?.id === id ? moved : undefined].some((e) => e && sameContent(e, entry));
  };
  const holder = moved && live.get(moved.id);
  const staysLive = moved && holder && sameContent(holder, moved);
  return {
    ...(moved && !staysLive && { toPastPlans: planLine(moved.plan) }),
    pastPlansAdded: [...copies].filter(([id, entry]) => !shownHere(id, entry)).length,
  };
}

// The copy here wins; the file fills its empty fields, and its track when none is stored here. The
// planned details come from the file when a plan restored from it logs the run or a copy of it
function mergeRun(
  own: RunSummary,
  other: RunSummary,
  addTrack: boolean,
  plannedByFile: boolean,
): RunSummary {
  const { effort, steps, planned, ascentM, descentM, hasTrack, bests } = other;
  return {
    ...(effort !== undefined && { effort }),
    ...(steps !== undefined && { steps }),
    ...(planned !== undefined && { planned }),
    ...(ascentM !== undefined && { ascentM }),
    ...(descentM !== undefined && { descentM }),
    ...own,
    ...(plannedByFile && planned !== undefined && { planned }),
    ...(addTrack && { hasTrack, bests }),
  };
}

function mergeRuns(
  file: RestoreFile,
  runsHere: readonly RunSummary[],
  trackIds: readonly string[],
  linked: ReadonlySet<string>, // by the plans restored from the file
  changes: Changes,
): Pick<RestoreSummary, 'runsAdded' | 'runsHere'> & Pick<Merged, 'tracks'> & { ids: Set<string> } {
  const stored = new Set(trackIds);
  const plannedByFile = withCopies(file.snapshot.runs, linked);
  const merged = new Map(runsHere.map((run) => [run.id, run]));
  const tracks = new Map<string, readonly TrackPoint[]>();
  let inBoth = 0;
  for (const run of file.snapshot.runs) {
    const own = merged.get(run.id);
    const track = file.tracks.get(run.id);
    const addTrack = track !== undefined && !(own?.hasTrack && stored.has(run.id));
    if (addTrack) tracks.set(run.id, track);
    if (own) inBoth++;
    merged.set(run.id, own ? mergeRun(own, run, addTrack, plannedByFile.has(run.id)) : run);
  }
  const runs = [...merged.values()].sort((a, b) => Date.parse(b.end) - Date.parse(a.end));
  changes.setItem(RUN_SUMMARIES_KEY, JSON.stringify(runs));
  return {
    tracks,
    ids: new Set(merged.keys()),
    runsAdded: file.snapshot.runs.length - inBoth,
    runsHere: inBoth,
  };
}

// The copy here wins. An unreadable list here is replaced by the file's activities, and left alone
// when the file has none
function mergeActivities(
  file: RestoreFile,
  here: ExportSnapshot,
  changes: Changes,
): Pick<RestoreSummary, 'activitiesAdded' | 'activitiesUnreadableHere'> {
  const incoming = file.snapshot.activities;
  const activitiesUnreadableHere = here.missing.some((m) => m.kind === 'activities');
  if (incoming.length === 0) return { activitiesAdded: 0, activitiesUnreadableHere };
  const merged = new Map<string, ActivityRecord>(incoming.map((a) => [a.id, a]));
  for (const activity of here.activities) merged.set(activity.id, activity);
  changes.setItem(ACTIVITIES_KEY, JSON.stringify(sortNewest([...merged.values()])));
  const ids = new Set(here.activities.map((a) => a.id));
  return {
    activitiesAdded: incoming.filter((a) => !ids.has(a.id)).length,
    activitiesUnreadableHere,
  };
}

// The settings, start times and fitness log the file does not really hold. When stored files could
// not be read for the export, a default may stand for a value that was not read
function notInFile({ snapshot, lost }: RestoreFile): ReadonlySet<Missing['kind']> {
  if (!lost.has('storedFiles')) return lost;
  const { unit, theme, language, heartRate } = snapshot.settings;
  const absent = new Set(lost);
  if (unit === null) absent.add('unit');
  if (theme === 'system') absent.add('theme');
  if (language === null) absent.add('language');
  if (Object.keys(heartRate).length === 0) absent.add('heartRate');
  if (snapshot.fitness.length === 0) absent.add('fitness');
  if (snapshot.startTimes === undefined) absent.add('startTimes');
  return absent;
}

function replaceTraining(file: RestoreFile, chain: ChainState, changes: Changes) {
  const { snapshot } = file;
  const absent = notInFile(file);
  const { unit, theme, language, heartRate } = snapshot.settings;
  saveChain(changes, chain);
  if (absent.has('fitness')) changes.remove.push(FITNESS_KEY);
  else saveFitnessLog(changes, snapshot.fitness);
  if (!absent.has('unit')) {
    if (unit === null) changes.remove.push(UNIT_KEY);
    else saveUnit(changes, unit);
  }
  if (!absent.has('theme')) {
    if (theme === 'system') changes.remove.push(THEME_KEY);
    else changes.setItem(THEME_KEY, theme);
  }
  if (language !== undefined && !absent.has('language')) {
    if (language === null) changes.remove.push(LANGUAGE_KEY);
    else changes.setItem(LANGUAGE_KEY, language);
  }
  if (!absent.has('heartRate')) saveHrSetting(changes, heartRate);
  changes.remove.push(IMPORT_KEY, INDOOR_KEY, DRAFT_KEY);
}

// They come only with the plan of the file. From its first day on they replace those here, as the
// plan here can have the same ids; before it both are kept, and the copy here wins. Returns how many
// here from today on are gone or different, by the day each session is on now
function replaceStartTimes(
  inFile: StartTimes,
  firstDay: IsoDate,
  { startTimes: here = {}, training }: ExportSnapshot,
  today: IsoDate,
  changes: Changes,
): number {
  const merged: StartTimes = { ...inFile, ...startTimesBefore(here, firstDay) };
  if (Object.keys(merged).length > 0) saveStartTimes(changes, merged);
  else changes.remove.push(START_TIMES_KEY);
  const sessions = training?.plan.weeks.flatMap((w) => w.sessions) ?? [];
  const dates = new Map(sessions.map((s) => [plannedId(s), s.date]));
  return Object.entries(here).filter(
    ([id, time]) => (dates.get(id) ?? id.slice(0, 10)) >= today && merged[id] !== time,
  ).length;
}

// The lists here that are unreadable, or hold an unreadable run, copied aside before new ones
// replace them. A later copy replaces an earlier one
function keepUnreadableLists(
  storage: Read,
  missing: readonly Missing[],
  timesReplaced: boolean,
  changes: Changes,
): void {
  const lost = new Set(missing.map((m) => m.kind));
  const keep = (key: string, rejectedKey: string) => {
    const text = storage.getItem(key);
    if (text !== null) changes.setItem(rejectedKey, text);
  };
  if (lost.has('runs') || lost.has('run')) keep(RUN_SUMMARIES_KEY, RUNS_REJECTED_KEY);
  if (lost.has('pastPlans')) keep(ARCHIVE_KEY, ARCHIVE_REJECTED_KEY);
  if (timesReplaced && lost.has('startTimes')) keep(START_TIMES_KEY, START_TIMES_REJECTED_KEY);
}

function countUnlogged(
  here: ChainState,
  linked: ReadonlySet<string>,
  runIds: ReadonlySet<string>,
): number {
  const linkedHere = linkedRunIds({ chain: here, pastPlans: [] });
  return [...linkedHere].filter((id) => runIds.has(id) && !linked.has(id)).length;
}

// The unit the app will have after the restore
const unitAfter = (file: RestoreFile, here: ExportSnapshot): DistanceUnit =>
  (notInFile(file).has('unit') ? here : file.snapshot).settings.unit ?? 'km';

export function mergeRestore(
  file: RestoreFile,
  here: { readonly storage: Read & { loaded(): boolean }; readonly trackIds: readonly string[] },
  now: Date,
): Merged {
  const { storage } = here;
  const today = localToday(now);
  const device = collectExport(storage, today);
  const chainHere = device.training ? chainOf(device.training) : undefined;
  const filePlans = bringUpToDate(file, unitAfter(file, device), today, now);
  const { chain, past } = filePlans;
  const restored = chain !== undefined;
  const live = livePlans(chain ?? chainHere, now);
  // The ids the restore writes
  const takenIds = new Set(past.keys());
  if (restored) for (const id of live.keys()) takenIds.add(id);
  if (restored && chainHere) takenIds.add(chainHere.currentId);

  // A file that lost its start times leaves those here alone, unless they are of another plan
  const samePlan = chainHere !== undefined && chainHere.currentId === chain?.currentId;
  const timesReplaced = restored && !(samePlan && notInFile(file).has('startTimes'));

  const changes = new Changes();
  keepUnreadableLists(storage, device.missing, timesReplaced, changes);
  const plans = plansHere(storage, chainHere, restored, [...takenIds], now);
  const archive = mergePastPlans(storage, filePlans, live, plans, now, changes);
  const linked = restored
    ? linkedRunIds({ chain, pastPlans: [...past.values(), ...filePlans.displaced] })
    : new Set<string>();
  const { tracks, ids, ...runs } = mergeRuns(file, device.runs, here.trackIds, linked, changes);
  const activities = mergeActivities(file, device, changes);
  if (restored) replaceTraining(file, chain, changes);
  const { training } = file.snapshot;
  const startTimesChanged =
    timesReplaced && training
      ? replaceStartTimes(
          filePlans.startTimes,
          training.plan.request.startDate,
          device,
          today,
          changes,
        )
      : 0;

  return {
    changes,
    tracks,
    summary: {
      ...(file.exportedAt !== undefined && { savedAt: file.exportedAt }),
      plan: restored
        ? { kind: 'restored', ...planLine(chain.current.plan) }
        : {
            kind: file.planState === 'none' ? 'none' : 'unreadable',
            planHere: chainHere !== undefined,
          },
      ...archive,
      ...runs,
      ...activities,
      startTimesChanged,
      unlogged: restored && chainHere ? countUnlogged(chainHere, linked, ids) : 0,
      unreadable: file.unreadable,
      incomplete: file.incomplete,
    },
  };
}
