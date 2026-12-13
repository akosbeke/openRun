import { logFor } from '@openrun/engine';
import type { IsoDate, Plan } from '@openrun/engine';
import { addDays, isValidIsoDate } from '../dates';
import type { PlanStorage } from '../planStore';
import { IMPORT_KEEP_DAYS } from '../watch/sync';

export const IMPORT_KEY = 'openrun.import';

export type ImportState = {
  // Imported logs whose effort the Watch rating still sets; effort is the last rating written
  fromWatch: { sessionId: string; workoutId: string; date: IsoDate; effort?: number }[];
  // Treadmill runs waiting for the speeds the runner typed
  treadmill: { sessionId: string; date: IsoDate; effort?: number }[];
};

const empty = (): ImportState => ({ fromWatch: [], treadmill: [] });

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const isItem = (v: unknown): v is { sessionId: string; date: IsoDate; effort?: number } =>
  isRecord(v) &&
  typeof v.sessionId === 'string' &&
  typeof v.date === 'string' &&
  isValidIsoDate(v.date) &&
  (v.effort === undefined || typeof v.effort === 'number');

const isFromWatch = (v: unknown): v is ImportState['fromWatch'][number] =>
  isItem(v) && typeof (v as Record<string, unknown>).workoutId === 'string';

const items = <T>(v: unknown, is: (x: unknown) => x is T): T[] =>
  Array.isArray(v) ? v.filter(is) : [];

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
    fromWatch: items(parsed.fromWatch, isFromWatch),
    treadmill: items(parsed.treadmill, isItem),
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
