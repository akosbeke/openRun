import { InvalidRequestError, checkRunRecord } from '@openrun/engine';
import type { RunRecord } from '@openrun/engine';
import type { PlanStorage } from './planStore';

export const RUNS_KEY = 'openrun.runs'; // JSON array of run ids
export const runKey = (id: string) => `openrun.run.${id}`;

// An unreadable index loses the list, not the app; the runs are imported again from Health
function loadIds(storage: Pick<PlanStorage, 'getItem'>): string[] {
  const stored = storage.getItem(RUNS_KEY);
  if (stored === null) return [];
  try {
    const parsed: unknown = JSON.parse(stored);
    if (Array.isArray(parsed) && parsed.every((id) => typeof id === 'string')) return parsed;
    console.warn('Ignoring the saved run list: not a list of ids');
  } catch (e) {
    if (!(e instanceof SyntaxError)) throw e;
    console.warn(`Ignoring the saved run list: ${e.message}`);
  }
  return [];
}

function readRun(storage: Pick<PlanStorage, 'getItem'>, id: string): RunRecord | undefined {
  const stored = storage.getItem(runKey(id));
  if (stored === null) {
    console.warn(`Dropping the run ${id}: it is missing`);
    return undefined;
  }
  try {
    return checkRunRecord(JSON.parse(stored));
  } catch (e) {
    if (e instanceof InvalidRequestError || e instanceof SyntaxError) {
      console.warn(`Dropping the saved run ${id}: ${e.message}`);
      return undefined;
    }
    throw e;
  }
}

// Newest end first
export function loadRuns(storage: Pick<PlanStorage, 'getItem'>): {
  runs: RunRecord[];
  dropped: number;
} {
  const ids = loadIds(storage);
  const runs = ids.flatMap((id) => readRun(storage, id) ?? []);
  const dropped = ids.length - runs.length;
  runs.sort((a, b) => Date.parse(b.end) - Date.parse(a.end));
  return { runs, dropped };
}

// Records first, so an index entry never points at a run that was not written
export function saveRuns(storage: PlanStorage, records: readonly RunRecord[]): boolean {
  for (const record of records) {
    if (!storage.setItem(runKey(record.id), JSON.stringify(record))) return false;
  }
  const ids = new Set([...loadIds(storage), ...records.map((r) => r.id)]);
  return storage.setItem(RUNS_KEY, JSON.stringify([...ids]));
}

// Index first, so an interrupted delete leaves an orphan record rather than a dangling entry
export function deleteRuns(storage: PlanStorage, ids: readonly string[]): boolean {
  const gone = new Set(ids);
  const kept = loadIds(storage).filter((id) => !gone.has(id));
  if (!storage.setItem(RUNS_KEY, JSON.stringify(kept))) return false;
  for (const id of gone) storage.removeItem(runKey(id));
  return true;
}
