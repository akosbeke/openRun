import { EFFORT_RANGE, logFor, runByPlannedId } from '@plansays/engine';
import type { IsoDate, Plan } from '@plansays/engine';
import { followRenames } from '@plansays/training';
import type { ImportState, Renames } from '@plansays/training';
import { isValidIsoDate } from '../dates';
import type { PlanStorage } from '../planStore';

export const IMPORT_KEY = 'plansays.import';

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

// The notes with each still on its session; the same state when nothing changes. planId: the archive
// id of the renamed sessions' plan
export function withRenamed(state: ImportState, planId: string, renames: Renames): ImportState {
  const follow = <T extends Keyed>(items: readonly T[]) =>
    followRenames(
      items,
      renames,
      (item) => item.plannedId,
      (item, plannedId) => ({ ...item, plannedId }),
    );
  const waiting = state.treadmill.filter((t) => t.planId === planId);
  const [fromWatch, treadmill] = [follow(state.fromWatch), follow(waiting)];
  if (fromWatch === state.fromWatch && treadmill === waiting) return state;
  return {
    fromWatch,
    treadmill: [...treadmill, ...state.treadmill.filter((t) => t.planId !== planId)],
  };
}

// The same list when the run does not wait for its speeds
export function withoutTreadmillRun(
  treadmill: ImportState['treadmill'],
  runId: string,
): ImportState['treadmill'] {
  return treadmill.some((t) => t.workoutId === runId)
    ? treadmill.filter((t) => t.workoutId !== runId)
    : treadmill;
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
