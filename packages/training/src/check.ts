import {
  InvalidRequestError,
  checkActivityRecord,
  checkFitnessLog,
  checkHrShape,
  checkRunSummary,
  checkTrack,
  isOpenEndedBase,
  isoDate,
  readProblem,
} from '@plansays/engine';
import type { ActivityRecord, DistanceUnit, Plan, RunSummary, TrackPoint } from '@plansays/engine';
import type { ArchivedPlan } from './archive.js';
import type { TrainingDocument } from './document.js';
import { MAX_HISTORY } from './plan.js';
import type { ChainState, HistoryEntry } from './plan.js';
import {
  isPlan,
  isRaceResult,
  isRecord,
  readArchived,
  readChecked,
  readHistory,
  readLined,
  readNext,
} from './read.js';
import { isStartTime } from './startTimes.js';
import type { StartTimes } from './startTimes.js';

// A document, or a part of one, that the app's readers would not take whole. The message names
// where and why; one from an engine check can quote a key or value, so callers log path and name
export class InvalidDocumentError extends Error {
  override readonly name = 'InvalidDocumentError';
  constructor(
    readonly path: string,
    reason: string,
  ) {
    super(`${path}: ${reason}`);
  }
}

function fail(path: string, reason: string): never {
  throw new InvalidDocumentError(path, reason);
}

// An engine check names fields under its own root, such as `summary`; the error puts `path` there
function engineChecked<T>(check: () => T, root: string, path: string): T {
  try {
    return check();
  } catch (e) {
    if (!(e instanceof InvalidRequestError)) throw e;
    const field = e.field.startsWith(root) ? `${path}${e.field.slice(root.length)}` : path;
    throw new InvalidDocumentError(field, e.message);
  }
}

const DISMISSALS = [
  'paceDismissed',
  'skipDismissed',
  'missedDismissed',
  'activityDismissed',
] as const satisfies (keyof Plan)[];

// The plan readers drop an unreadable log entry or dismissal and keep the rest
function keptWhole(raw: Plan, read: Plan, path: string): void {
  const log: unknown = raw.log;
  if (log !== undefined && (!Array.isArray(log) || log.length !== (read.log?.length ?? 0))) {
    fail(`${path}.log`, 'has an entry that is not readable');
  }
  for (const key of DISMISSALS) {
    if (raw[key] !== undefined && read[key] === undefined)
      fail(`${path}.${key}`, 'is not readable');
  }
}

function checkedPlan(v: unknown, path: string): Plan {
  if (!isPlan(v)) fail(path, 'is not a plan');
  const read = readChecked(v);
  if (!read.ok) fail(path, read.where);
  keptWhole(v, read.plan, path);
  return read.plan;
}

function checkedHistory(v: unknown, path: string): HistoryEntry[] {
  if (!Array.isArray(v)) fail(path, 'is not a list');
  if (v.length > MAX_HISTORY) fail(path, `has more than ${MAX_HISTORY} entries`);
  const entries = v.map((raw: unknown, i) => {
    const p = `${path}[${i}]`;
    const [entry] = readHistory([raw]).kept;
    if (entry === undefined) {
      // Names the plan's fault when it is the plan
      checkedPlan(isRecord(raw) ? raw.before : undefined, `${p}.before`);
      fail(p, 'is not an undo entry');
    }
    keptWhole((raw as HistoryEntry).before, entry.before, `${p}.before`);
    return entry;
  });
  uniqueIds(entries, path);
  return entries;
}

function checkedChain(v: unknown): ChainState {
  if (
    !isRecord(v) ||
    !isRecord(v.current) ||
    typeof v.currentId !== 'string' ||
    typeof v.fallback !== 'boolean' ||
    typeof v.goalDismissed !== 'boolean'
  ) {
    fail('chain', 'is not a plan state');
  }
  const plan = checkedPlan(v.current.plan, 'chain.current.plan');
  const history = checkedHistory(v.current.history, 'chain.current.history');
  const { kind } = plan.request;
  if (v.fallback && !isOpenEndedBase(plan)) {
    fail('chain.fallback', 'is only for an open-ended base');
  }
  const read = readNext(v.next, plan);
  if (read.dropped !== undefined) fail('chain.next', read.dropped);
  const { next } = read;
  if (next !== undefined) {
    keptWhole((v.next as { plan: Plan }).plan, next.plan, 'chain.next.plan');
    if (next.id === v.currentId) fail('chain.next.id', 'is the current plan id');
  }
  const lined = readLined(v.lined);
  if (lined !== undefined && 'dropped' in lined) fail('chain.lined', lined.dropped);
  const { raceResult, raceId } = v;
  if (raceResult !== undefined) {
    if (!isRaceResult(raceResult)) fail('chain.raceResult', 'is not a race result');
    if (kind !== 'race' && kind !== 'recovery') {
      fail('chain.raceResult', 'is only for a race plan or its recovery');
    }
  }
  if (raceId !== undefined) {
    if (typeof raceId !== 'string') fail('chain.raceId', 'is not a string');
    if (kind !== 'recovery') fail('chain.raceId', 'is only for a recovery plan');
  }
  return {
    current: { plan, history },
    currentId: v.currentId,
    fallback: v.fallback,
    goalDismissed: v.goalDismissed,
    ...(next !== undefined && { next }),
    ...(v.nextError !== undefined && { nextError: readProblem(v.nextError) }),
    ...(v.extendError !== undefined && { extendError: readProblem(v.extendError) }),
    ...(lined !== undefined && { lined }),
    ...(raceResult !== undefined && { raceResult }),
    ...(raceId !== undefined && { raceId }),
  };
}

function uniqueIds(items: readonly { id: string }[], path: string): void {
  const seen = new Set<string>();
  items.forEach(({ id }, i) => {
    if (seen.has(id)) fail(`${path}[${i}].id`, 'repeats an id');
    seen.add(id);
  });
}

function list(v: unknown, path: string): unknown[] {
  if (!Array.isArray(v)) fail(path, 'is not a list');
  return v;
}

function checkedArchive(v: unknown, path: string): ArchivedPlan {
  const read = readArchived(v);
  if (typeof read === 'string') fail(path, read);
  const raw = v as ArchivedPlan;
  if (read.resultDropped) fail(`${path}.raceResult`, 'is only for a race plan');
  keptWhole(raw.plan, read.entry.plan, `${path}.plan`);
  const { history } = read.entry;
  // Names what readArchived dropped from the history
  if (history.length !== raw.history.length || read.logDropped > 0) {
    checkedHistory(raw.history, `${path}.history`);
  }
  history.forEach((entry, i) => {
    const before = (raw.history[i] as HistoryEntry).before;
    keptWhole(before, entry.before, `${path}.history[${i}].before`);
  });
  uniqueIds(history, `${path}.history`);
  return read.entry;
}

// Each item's instant must not be after the one before it
function newestFirst<K extends string>(
  items: readonly Record<K, string>[],
  path: string,
  field: K,
): void {
  items.forEach((item, i) => {
    const previous = items[i - 1];
    if (previous !== undefined && Date.parse(item[field]) > Date.parse(previous[field])) {
      fail(`${path}[${i}].${field}`, 'must not be after the one before it');
    }
  });
}

// Deeper than any document the operations make; the walkers after the check recurse
export const MAX_DEPTH = 64;

function checkDepth(v: unknown): void {
  const open: [unknown, number][] = [[v, 1]];
  for (let item = open.pop(); item !== undefined; item = open.pop()) {
    const [value, depth] = item;
    if (typeof value !== 'object' || value === null) continue;
    if (depth > MAX_DEPTH) fail('document', `is nested deeper than ${MAX_DEPTH}`);
    for (const child of Object.values(value)) open.push([child, depth + 1]);
  }
}

const PLANNED_ID = /^(\d{4}-\d{2}-\d{2})-(?:run|race|tuneUp|strength|activity)-\d+$/;

// undefined when there are none
export function checkStartTimes(v: unknown): StartTimes | undefined {
  if (!isRecord(v)) fail('startTimes', 'is not an object of times');
  const times = Object.fromEntries(
    Object.entries(v).map(([id, time]) => {
      const date = PLANNED_ID.exec(id)?.[1];
      if (date === undefined) fail('startTimes', 'has a key that is not a planned id');
      engineChecked(() => isoDate(date, 'startTimes'), 'startTimes', 'startTimes');
      if (!isStartTime(time)) fail(`startTimes.${id}`, 'is not a time from 00:00 to 23:59');
      return [id, time];
    }),
  );
  return Object.keys(times).length > 0 ? times : undefined;
}

const UNITS: readonly unknown[] = ['km', 'mi'] satisfies DistanceUnit[];

// Strict where the app's readers are forgiving: anything they would drop is an error. A stored
// document is read on any later day, so the HR birth date's age is not checked
export function checkDocument(v: unknown): TrainingDocument {
  checkDepth(v);
  if (!isRecord(v)) fail('document', 'is not an object');
  const chain = v.chain === undefined ? undefined : checkedChain(v.chain);
  const { unit } = v;
  if (unit !== undefined && !UNITS.includes(unit)) fail('unit', 'is not km or mi');
  if (chain !== undefined && unit === undefined) fail('unit', 'is required with a plan');
  const pastPlans = list(v.pastPlans, 'pastPlans').map((x, i) =>
    checkedArchive(x, `pastPlans[${i}]`),
  );
  newestFirst(pastPlans, 'pastPlans', 'archivedAt');
  uniqueIds(pastPlans, 'pastPlans');
  const fitness = engineChecked(() => checkFitnessLog(v.fitness), 'fitness', 'fitness');
  const runs = list(v.runs, 'runs').map((x, i): RunSummary =>
    engineChecked(() => checkRunSummary(x), 'summary', `runs[${i}]`),
  );
  newestFirst(runs, 'runs', 'end');
  uniqueIds(runs, 'runs');
  const activities = list(v.activities, 'activities').map((x, i): ActivityRecord =>
    engineChecked(() => checkActivityRecord(x), 'activity', `activities[${i}]`),
  );
  newestFirst(activities, 'activities', 'end');
  uniqueIds(activities, 'activities');
  const hr = engineChecked(() => checkHrShape(v.hr), 'hr', 'hr');
  const startTimes = v.startTimes === undefined ? undefined : checkStartTimes(v.startTimes);
  return {
    ...(chain !== undefined && { chain }),
    pastPlans,
    fitness,
    runs,
    activities,
    ...(unit !== undefined && { unit: unit as DistanceUnit }),
    hr,
    ...(startTimes !== undefined && { startTimes }),
  };
}

// Tracks sent beside a document: `{ [runId]: TrackPoint[] }`, each for a run in it
export function checkTracks(
  v: unknown,
  runIds: ReadonlySet<string>,
): ReadonlyMap<string, readonly TrackPoint[]> {
  if (!isRecord(v)) fail('tracks', 'is not an object of tracks');
  return new Map(
    Object.entries(v).map(([id, track]) => {
      if (!runIds.has(id)) fail('tracks', 'has a track for a run not in the document');
      const path = `tracks.${id}`;
      return [id, engineChecked(() => checkTrack(track, path), path, path)];
    }),
  );
}
