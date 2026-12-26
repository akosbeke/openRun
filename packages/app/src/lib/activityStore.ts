import { InvalidRequestError, checkActivityRecord } from '@plansays/engine';
import type { ActivityRecord } from '@plansays/engine';
import { describeError } from '@plansays/training';
import type { PlanStorage } from './planStore';

export const ACTIVITIES_KEY = 'plansays.activities'; // JSON array of activity records

type Read = Pick<PlanStorage, 'getItem'>;

// undefined when the list exists but cannot be read; writes must then leave it alone
function readList(storage: Read): unknown[] | undefined {
  const stored = storage.getItem(ACTIVITIES_KEY);
  if (stored === null) return [];
  try {
    const parsed: unknown = JSON.parse(stored);
    if (Array.isArray(parsed)) return parsed;
    console.warn('Ignoring the saved activity list: not a list');
  } catch (e) {
    if (!(e instanceof SyntaxError)) throw e;
    console.warn(`Ignoring the saved activity list: ${describeError(e)}`);
  }
  return undefined;
}

// Newest end first
export const sortNewest = (records: ActivityRecord[]): ActivityRecord[] =>
  records.sort((a, b) => Date.parse(b.end) - Date.parse(a.end));

// Newest end first; readable false when the list cannot be read and nothing can be saved
export function loadActivities(storage: Read): {
  activities: ActivityRecord[];
  dropped: number;
  readable: boolean;
} {
  const list = readList(storage);
  if (list === undefined) return { activities: [], dropped: 0, readable: false };
  const activities = list.flatMap((item): ActivityRecord[] => {
    try {
      return [checkActivityRecord(item)];
    } catch (e) {
      if (!(e instanceof InvalidRequestError)) throw e;
      console.warn(`Dropping a saved activity: ${describeError(e)}`);
      return [];
    }
  });
  return {
    activities: sortNewest(activities),
    dropped: list.length - activities.length,
    readable: true,
  };
}

// Merges by id; false when the list is unreadable or not written
export function saveActivities(storage: PlanStorage, records: readonly ActivityRecord[]): boolean {
  const { activities, readable } = loadActivities(storage);
  if (!readable) return false;
  const merged = new Map(activities.map((a) => [a.id, a]));
  for (const record of records) merged.set(record.id, record);
  return storage.setItem(ACTIVITIES_KEY, JSON.stringify(sortNewest([...merged.values()])));
}

export function deleteActivities(storage: PlanStorage, ids: readonly string[]): boolean {
  const { activities, readable } = loadActivities(storage);
  if (!readable) return false;
  const gone = new Set(ids);
  return storage.setItem(ACTIVITIES_KEY, JSON.stringify(activities.filter((a) => !gone.has(a.id))));
}
