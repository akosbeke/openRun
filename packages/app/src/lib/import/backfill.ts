import type { RunRecord } from '@plansays/engine';
import type { RunImportPlugin } from '@plansays/capacitor-watch';
import { localToday } from '../dates';
import type { PlanStorage } from '../planStore';
import { recordOf } from '@plansays/training';

export const BACKFILL_KEY = 'plansays.backfill';
export const BACKFILL_PAGE = 10;

export type BackfillState = {
  // Cursor: the next page ends before or in the second of this
  readonly before: string;
  // Ids already read that end exactly at `before`
  readonly excluding: readonly string[];
  readonly total: number;
  readonly read: number;
  // End of the oldest run read so far
  readonly at?: string;
  readonly done: boolean;
};

const isDate = (v: unknown): v is string => typeof v === 'string' && !Number.isNaN(Date.parse(v));
const isCount = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0;

function isState(v: unknown): v is BackfillState {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false;
  const s = v as Record<string, unknown>;
  return (
    isDate(s.before) &&
    Array.isArray(s.excluding) &&
    s.excluding.every((id) => typeof id === 'string') &&
    isCount(s.total) &&
    isCount(s.read) &&
    (s.at === undefined || isDate(s.at)) &&
    typeof s.done === 'boolean'
  );
}

// An unreadable state starts the backfill over: stored runs are skipped, so nothing is doubled
export function loadBackfill(storage: Pick<PlanStorage, 'getItem'>): BackfillState | undefined {
  const stored = storage.getItem(BACKFILL_KEY);
  if (stored === null) return undefined;
  try {
    const parsed: unknown = JSON.parse(stored);
    if (isState(parsed)) return parsed;
  } catch (e) {
    if (!(e instanceof SyntaxError)) throw e;
  }
  console.warn('Ignoring the saved backfill state: it is unreadable');
  return undefined;
}

export function saveBackfill(storage: Pick<PlanStorage, 'setItem'>, state: BackfillState): boolean {
  return storage.setItem(BACKFILL_KEY, JSON.stringify(state));
}

// One page of past runs, newest first. Every run read counts and moves the cursor, also one
// that is stored already or dropped, so paging cannot stall. Never notifies or acknowledges.
export async function backfillPage(
  plugin: Pick<RunImportPlugin, 'historyCount' | 'historyRuns'>,
  state: BackfillState | undefined,
  storedIds: ReadonlySet<string>,
): Promise<{ records: RunRecord[]; state: BackfillState }> {
  let current = state;
  if (current === undefined) {
    const { total, before } = await plugin.historyCount();
    current = { before, excluding: [], total, read: 0, done: total === 0 };
    if (current.done) return { records: [], state: current };
  }
  const { runs } = await plugin.historyRuns({
    before: current.before,
    excluding: [...current.excluding],
    limit: BACKFILL_PAGE,
  });
  if (runs.length === 0) return { records: [], state: { ...current, done: true } };

  const records: RunRecord[] = [];
  // Excluded so a run without a date is not read again while the cursor stays put
  const undated: string[] = [];
  let oldest: { end: string; ms: number } | undefined;
  for (const run of runs) {
    const ms = Date.parse(run.end);
    if (Number.isNaN(ms)) {
      console.warn(`Dropping the past run ${run.workoutId}: its end is not a date`);
      undated.push(run.workoutId);
      continue;
    }
    if (oldest === undefined || ms < oldest.ms) oldest = { end: run.end, ms };
    if (storedIds.has(run.workoutId)) continue;
    const record = recordOf(run, localToday(new Date(ms)), console.warn);
    if (record !== undefined) records.push(record);
  }

  const before =
    oldest !== undefined && oldest.ms !== Date.parse(current.before) ? oldest.end : current.before;
  const moved = before !== current.before;
  const atBefore = runs
    .filter((r) => Date.parse(r.end) === Date.parse(before))
    .map((r) => r.workoutId);
  const at =
    oldest !== undefined && (current.at === undefined || oldest.ms < Date.parse(current.at))
      ? oldest.end
      : current.at;
  return {
    records,
    state: {
      before,
      excluding: [...(moved ? [] : current.excluding), ...atBefore, ...undated],
      total: current.total,
      read: current.read + runs.length,
      ...(at !== undefined && { at }),
      done: false,
    },
  };
}
