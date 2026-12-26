import {
  InvalidRequestError,
  checkActivityRecord,
  checkRunRecord,
  checkRunSummary,
  isInstant,
  summarize,
} from '@plansays/engine';
import type { ActivityRecord, IsoDate, RunSummary, TrackPoint } from '@plansays/engine';
import type { RestoreProblem } from '@plansays/text';
import { ACTIVITIES_KEY } from '../activityStore';
import { ARCHIVE_KEY, archiveKey } from '../archiveStore';
import { chainOf, collectExport, withoutLanguage } from '../export/collect';
import type { ExportSnapshot, ExportTraining, Missing } from '../export/collect';
import { EXPORT_FORMAT, EXPORT_VERSION, OLD_EXPORT_FORMAT } from '../export/json';
import { FITNESS_KEY } from '../fitnessLog';
import { HR_KEY } from '../hrSetting';
import { LANGUAGE_KEY } from '../language';
import { isRecord } from '@plansays/training';
import { saveChain } from '../planStore';
import { MAX_HISTORY } from '@plansays/training';
import { RUN_SUMMARIES_KEY } from '../runStore';
import { START_TIMES_KEY } from '../startTimeStore';
import { THEME_KEY } from '../theme';
import { UNIT_KEY } from '../unit';

export type RestoreFile = {
  readonly exportedAt?: string; // left out when it is not a date
  readonly snapshot: ExportSnapshot; // checked; training is null unless planState is 'ok'
  readonly tracks: ReadonlyMap<string, readonly TrackPoint[]>; // by run id, non-empty only
  readonly planState: 'ok' | 'unreadable' | 'none';
  readonly unreadable: readonly Missing[]; // what failed its checks now
  readonly incomplete: boolean; // the file itself lists gaps
  readonly lost: ReadonlySet<Missing['kind']>; // kinds in `unreadable` or the file's own `missing`
};

// older: written by a test version
export type Refusal = Extract<RestoreProblem, 'notExport' | 'older' | 'newer'>;

// Later versions still read files from this one on
const FIRST_VERSION = 5;

// Ids become storage keys and file names
const SAFE_ID = /^[A-Za-z0-9-]{1,100}$/;
const isSafeId = (v: unknown): v is string => typeof v === 'string' && SAFE_ID.test(v);

const MISSING_KINDS: Record<Missing['kind'], true> = {
  storedFiles: true,
  plan: true,
  nextPlan: true,
  linedUp: true,
  raceResult: true,
  racePlanId: true,
  history: true,
  log: true,
  pastPlans: true,
  pastPlan: true,
  fitness: true,
  startTimes: true,
  unit: true,
  theme: true,
  language: true,
  heartRate: true,
  runs: true,
  run: true,
  activities: true,
  activity: true,
  track: true,
};

const kindOf = (entry: unknown): Missing['kind'] | undefined =>
  isRecord(entry) && typeof entry.kind === 'string' && Object.hasOwn(MISSING_KINDS, entry.kind)
    ? (entry.kind as Missing['kind'])
    : undefined;

type Parts = { readonly data: Map<string, string>; readonly gaps: Missing[] };

function writeTraining(raw: unknown, { data, gaps }: Parts): void {
  if (raw === null) return;
  const t = isRecord(raw) ? raw : undefined;
  const next = t?.next;
  if (
    t === undefined ||
    !isSafeId(t.id) ||
    (isRecord(next) && typeof next.id === 'string' && !isSafeId(next.id))
  ) {
    gaps.push({ kind: 'plan' });
    return;
  }
  let racePlanId = t.racePlanId;
  if (racePlanId !== undefined && !isSafeId(racePlanId)) {
    gaps.push({ kind: 'racePlanId' });
    racePlanId = undefined;
  }
  let history = t.history;
  if (!Array.isArray(history)) {
    gaps.push({ kind: 'history', count: 1 });
    history = [];
  }
  // A follower that is not an object is written so that it cannot be read, and the loader says so
  const follower = next === undefined ? undefined : isRecord(next) ? next : {};
  const training = {
    id: t.id,
    plan: t.plan,
    history,
    fallback: t.fallback,
    goalDismissed: t.goalDismissed,
    next: follower && { id: follower.id, plan: follower.plan, linedUp: follower.linedUp },
    linedUp: t.linedUp,
    raceResult: t.raceResult,
    racePlanId,
  } as ExportTraining;
  const write = (key: string, value: string) => {
    data.set(key, value);
    return true;
  };
  saveChain({ setItem: write }, chainOf(training));
}

// Returns the entries written, by id
function writePastPlans(raw: unknown, { data, gaps }: Parts): Map<string, Record<string, unknown>> {
  const written = new Map<string, Record<string, unknown>>();
  if (!Array.isArray(raw)) {
    data.set(ARCHIVE_KEY, 'null');
    return written;
  }
  for (const item of raw) {
    if (!isRecord(item) || !isSafeId(item.id)) gaps.push({ kind: 'pastPlan' });
    else if (written.has(item.id)) gaps.push({ kind: 'pastPlan', id: item.id });
    else {
      written.set(item.id, item);
      data.set(archiveKey(item.id), JSON.stringify(item));
    }
  }
  data.set(ARCHIVE_KEY, JSON.stringify([...written.keys()]));
  return written;
}

function writeSettings(raw: unknown, { data, gaps }: Parts): void {
  const settings = isRecord(raw) ? raw : {};
  const { unit, theme, language, heartRate } = settings;
  // null is a unit never chosen, or the language of the device; the loaders check the rest
  if (typeof unit === 'string') data.set(UNIT_KEY, unit);
  else if (unit !== null) gaps.push({ kind: 'unit' });
  if (typeof theme === 'string') data.set(THEME_KEY, theme);
  else gaps.push({ kind: 'theme' });
  if (typeof language === 'string') data.set(LANGUAGE_KEY, language);
  else if (language !== undefined && language !== null) gaps.push({ kind: 'language' });
  if (heartRate === undefined) gaps.push({ kind: 'heartRate' });
  else data.set(HR_KEY, JSON.stringify(heartRate));
}

type ReadRun = { readonly summary: RunSummary; readonly track: readonly TrackPoint[] };

// undefined when the run fails its checks; trackLost when only its track did
function readRun(item: unknown): (ReadRun & { readonly trackLost: boolean }) | undefined {
  if (!isRecord(item) || !isSafeId(item.id)) return undefined;
  const { bests, track, ...fields } = item;
  const hasPoints = Array.isArray(track) && track.length > 0;
  try {
    if (hasPoints) {
      const record = checkRunRecord({ ...fields, track });
      return { summary: summarize(record), track: record.track, trackLost: false };
    }
  } catch (e) {
    if (!(e instanceof InvalidRequestError)) throw e;
  }
  try {
    // Without a track the file's bests are all there is
    const summary = checkRunSummary({ ...fields, hasTrack: false, bests });
    return { summary, track: [], trackLost: hasPoints || !Array.isArray(track) };
  } catch (e) {
    if (!(e instanceof InvalidRequestError)) throw e;
    return undefined;
  }
}

function writeRuns(raw: unknown, tracks: Map<string, readonly TrackPoint[]>, parts: Parts): void {
  if (!Array.isArray(raw)) {
    parts.gaps.push({ kind: 'runs' });
    return;
  }
  const summaries = new Map<string, RunSummary>();
  let dropped = 0;
  for (const item of raw) {
    const run = readRun(item);
    if (run === undefined || summaries.has(run.summary.id)) {
      dropped++;
      continue;
    }
    summaries.set(run.summary.id, run.summary);
    if (run.track.length > 0) tracks.set(run.summary.id, run.track);
    if (run.trackLost) parts.gaps.push({ kind: 'track', id: run.summary.id });
  }
  if (dropped > 0) parts.gaps.push({ kind: 'run', count: dropped });
  parts.data.set(RUN_SUMMARIES_KEY, JSON.stringify([...summaries.values()]));
}

function writeActivities(raw: unknown, { data, gaps }: Parts): void {
  if (!Array.isArray(raw)) {
    gaps.push({ kind: 'activities' });
    return;
  }
  const activities = new Map<string, ActivityRecord>();
  let dropped = 0;
  for (const item of raw) {
    try {
      const activity = checkActivityRecord(item);
      if (activities.has(activity.id)) dropped++;
      else activities.set(activity.id, activity);
    } catch (e) {
      if (!(e instanceof InvalidRequestError)) throw e;
      dropped++;
    }
  }
  if (dropped > 0) gaps.push({ kind: 'activity', count: dropped });
  data.set(ACTIVITIES_KEY, JSON.stringify([...activities.values()]));
}

// The changes of a plan in the file that are more than the app keeps
function beyondCap(raw: unknown, id?: string): Missing[] {
  if (!isRecord(raw) || !Array.isArray(raw.history)) return [];
  const count = raw.history.length - MAX_HISTORY;
  return count > 0 ? [{ kind: 'history', ...(id !== undefined && { id }), count }] : [];
}

export function readRestoreFile(text: string, today: IsoDate): RestoreFile | Refusal {
  let file: unknown;
  try {
    file = JSON.parse(text);
  } catch (e) {
    if (e instanceof SyntaxError) return 'notExport';
    throw e;
  }
  if (
    !isRecord(file) ||
    (file.format !== EXPORT_FORMAT && file.format !== OLD_EXPORT_FORMAT) ||
    typeof file.version !== 'number' ||
    !Number.isInteger(file.version) ||
    file.version < 1
  ) {
    return 'notExport';
  }
  if (file.version < FIRST_VERSION) return 'older';
  if (file.version > EXPORT_VERSION) return 'newer';

  const parts: Parts = { data: new Map(), gaps: [] };
  const tracks = new Map<string, readonly TrackPoint[]>();
  writeTraining(file.training, parts);
  const pastPlans = writePastPlans(file.pastPlans, parts);
  parts.data.set(FITNESS_KEY, JSON.stringify(file.fitness ?? null));
  if (file.startTimes !== undefined) {
    parts.data.set(START_TIMES_KEY, JSON.stringify(file.startTimes));
  }
  writeSettings(file.settings, parts);
  writeRuns(file.runs, tracks, parts);
  writeActivities(file.activities, parts);

  const { data } = parts;
  const collected = collectExport(
    { getItem: (key) => data.get(key) ?? null, loaded: () => true },
    today,
  );
  // Files from before there was a choice don't have it
  const hasLanguage = isRecord(file.settings) && file.settings.language !== undefined;
  const snapshot = hasLanguage ? collected : withoutLanguage(collected);
  const unreadable = [
    ...parts.gaps,
    ...snapshot.missing,
    // Only a plan that was kept has history to lose beyond the cap
    ...(snapshot.training ? beyondCap(file.training) : []),
    ...snapshot.pastPlans.flatMap((p) => beyondCap(pastPlans.get(p.id), p.id)),
  ];
  const listed = Array.isArray(file.missing) ? file.missing : [];
  const lost = new Set([...unreadable, ...listed].flatMap((entry) => kindOf(entry) ?? []));
  let planState: RestoreFile['planState'] = 'unreadable';
  if (snapshot.training !== null) planState = 'ok';
  else if (file.training === null && !lost.has('plan') && !lost.has('storedFiles')) {
    planState = 'none';
  }
  return {
    ...(typeof file.exportedAt === 'string' &&
      isInstant(file.exportedAt) && {
        exportedAt: file.exportedAt,
      }),
    snapshot: { ...snapshot, missing: unreadable },
    tracks,
    planState,
    unreadable,
    incomplete: listed.length > 0,
    lost,
  };
}
