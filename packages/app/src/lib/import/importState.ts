import { EFFORT_RANGE, logFor } from '@openrun/engine';
import type { IsoDate, Plan, SessionLog } from '@openrun/engine';
import { addDays, isValidIsoDate } from '../dates';
import type { PlanStorage } from '../planStore';
import { IMPORT_KEEP_DAYS } from '../watch/sync';

export const IMPORT_KEY = 'openrun.import';

export type ImportState = {
  // Imported logs whose effort the Watch rating still sets, while the log equals `entry`,
  // the entry the import last wrote
  fromWatch: { sessionId: string; workoutId: string; date: IsoDate; entry: SessionLog }[];
  // Treadmill runs waiting for the speeds the runner typed
  treadmill: { sessionId: string; date: IsoDate; workoutId?: string; effort?: number }[];
};

const empty = (): ImportState => ({ fromWatch: [], treadmill: [] });

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const isItem = (v: unknown): v is Record<string, unknown> & { sessionId: string; date: IsoDate } =>
  isRecord(v) &&
  typeof v.sessionId === 'string' &&
  typeof v.date === 'string' &&
  isValidIsoDate(v.date);

const isEffort = (v: unknown): v is number =>
  Number.isInteger(v) && (v as number) >= EFFORT_RANGE.min && (v as number) <= EFFORT_RANGE.max;

// A bad effort only loses the rating; the run still waits for its speeds
const treadmillItem = (v: unknown): ImportState['treadmill'][number] | undefined => {
  if (!isItem(v) || (v.workoutId !== undefined && typeof v.workoutId !== 'string')) return;
  const { effort, ...rest } = v;
  return { ...(rest as ImportState['treadmill'][number]), ...(isEffort(effort) && { effort }) };
};

// The entry is only ever compared with the plan's log, so its shape needs no deeper check
const fromWatchItem = (v: unknown): ImportState['fromWatch'][number] | undefined =>
  isItem(v) && typeof v.workoutId === 'string' && isRecord(v.entry)
    ? (v as ImportState['fromWatch'][number])
    : undefined;

// First item per session wins
const firstPerSession = <T extends { sessionId: string }>(list: T[]): T[] => {
  const seen = new Set<string>();
  return list.filter((i) => {
    if (seen.has(i.sessionId)) return false;
    seen.add(i.sessionId);
    return true;
  });
};

const items = <T extends { sessionId: string }>(v: unknown, read: (x: unknown) => T | undefined) =>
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

export function pruneImportState(state: ImportState, plan: Plan, today: IsoDate): ImportState {
  const recent = (item: { date: IsoDate }) => addDays(item.date, IMPORT_KEEP_DAYS) >= today;
  return {
    fromWatch: state.fromWatch.filter(recent),
    treadmill: state.treadmill.filter((t) => recent(t) && !logFor(plan, t.sessionId)),
  };
}
