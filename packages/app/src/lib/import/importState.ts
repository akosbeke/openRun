import { EFFORT_RANGE, logFor, runByPlannedId } from '@openrun/engine';
import type { IsoDate, Plan, SessionLog } from '@openrun/engine';
import { addDays, isValidIsoDate } from '../dates';
import type { PlanStorage } from '../planStore';
import { IMPORT_KEEP_DAYS } from '../watch/sync';

export const IMPORT_KEY = 'openrun.import';

// Items name their session by planned id: a move or an undo hands a session's id to another run
export type ImportState = {
  // Imported logs whose effort the Watch rating still sets, while the log equals `entry`,
  // the entry the import last wrote, apart from its session id and date
  fromWatch: { plannedId: string; workoutId: string; date: IsoDate; entry: SessionLog }[];
  // Treadmill runs waiting for the speeds the runner typed. planId is the archive id of the plan the
  // run is in, as the plan after it can have a session with the same planned id
  treadmill: {
    planId: string;
    plannedId: string;
    date: IsoDate;
    workoutId?: string;
    effort?: number;
  }[];
};

// A treadmill run waiting for its speeds, with the id its session has now
export type PendingTreadmill = ImportState['treadmill'][number] & { sessionId: string };

const empty = (): ImportState => ({ fromWatch: [], treadmill: [] });

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const isItem = (v: unknown): v is Record<string, unknown> & { plannedId: string; date: IsoDate } =>
  isRecord(v) &&
  typeof v.plannedId === 'string' &&
  typeof v.date === 'string' &&
  isValidIsoDate(v.date);

const isEffort = (v: unknown): v is number =>
  Number.isInteger(v) && (v as number) >= EFFORT_RANGE.min && (v as number) <= EFFORT_RANGE.max;

// A bad effort only loses the rating; the run still waits for its speeds
const treadmillItem = (v: unknown): ImportState['treadmill'][number] | undefined => {
  if (!isItem(v) || typeof v.planId !== 'string') return;
  if (v.workoutId !== undefined && typeof v.workoutId !== 'string') return;
  const { effort, ...rest } = v;
  return { ...(rest as ImportState['treadmill'][number]), ...(isEffort(effort) && { effort }) };
};

// The entry is only ever compared with the plan's log, so its shape needs no deeper check
const fromWatchItem = (v: unknown): ImportState['fromWatch'][number] | undefined =>
  isItem(v) && typeof v.workoutId === 'string' && isRecord(v.entry)
    ? (v as ImportState['fromWatch'][number])
    : undefined;

type Keyed = { planId?: string; plannedId: string };

// First item per planned session of a plan wins
const firstPerSession = <T extends Keyed>(list: T[]): T[] => {
  const seen = new Set<string>();
  return list.filter((i) => {
    const key = JSON.stringify([i.planId, i.plannedId]);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

const items = <T extends Keyed>(v: unknown, read: (x: unknown) => T | undefined) =>
  firstPerSession(Array.isArray(v) ? v.flatMap((x) => read(x) ?? []) : []);

export function loadImportState(storage: Pick<PlanStorage, 'getItem'>): ImportState {
  const stored = storage.getItem(IMPORT_KEY);
  if (stored === null) return empty();
  let parsed: unknown;
  try {
    parsed = JSON.parse(stored);
  } catch (e) {
    if (!(e instanceof SyntaxError)) throw e;
    console.warn(`Ignoring the saved run import state: ${e.message}`);
    return empty();
  }
  if (!isRecord(parsed)) return empty();
  return {
    fromWatch: items(parsed.fromWatch, fromWatchItem),
    treadmill: items(parsed.treadmill, treadmillItem),
  };
}

export function saveImportState(
  storage: Pick<PlanStorage, 'setItem'>,
  state: ImportState,
): boolean {
  return storage.setItem(IMPORT_KEY, JSON.stringify(state));
}

// planId: the archive id of `plan`
export function pruneImportState(
  state: ImportState,
  plan: Plan,
  planId: string,
  today: IsoDate,
): ImportState {
  const recent = (item: { date: IsoDate }) => addDays(item.date, IMPORT_KEEP_DAYS) >= today;
  return {
    fromWatch: state.fromWatch.filter(recent),
    // An item whose session is gone stays: an undo can bring the session back
    treadmill: state.treadmill.filter((t) => {
      if (!recent(t)) return false;
      const session = t.planId === planId ? runByPlannedId(plan, t.plannedId) : undefined;
      return !(session && logFor(plan, session.id));
    }),
  };
}

// planId: the archive id of `plan`
export function pendingTreadmill(
  plan: Plan,
  planId: string,
  treadmill: ImportState['treadmill'],
): PendingTreadmill[] {
  return treadmill.flatMap((t) => {
    if (t.planId !== planId) return [];
    const session = runByPlannedId(plan, t.plannedId);
    return session === undefined || logFor(plan, session.id)
      ? []
      : [{ ...t, sessionId: session.id }];
  });
}
