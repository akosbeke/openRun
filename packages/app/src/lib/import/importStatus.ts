import type { PlanStorage } from '../planStore';

export const IMPORT_FAILED_KEY = 'plansays.import.failed';

// The phone was locked: HealthKit cannot be read until it is unlocked, which is not a failure
export const isLockedError = (e: unknown): boolean =>
  typeof e === 'object' && e !== null && 'code' in e && e.code === 'locked';

export function loadImportFailure(storage: Pick<PlanStorage, 'getItem'>): string | undefined {
  const stored = storage.getItem(IMPORT_FAILED_KEY);
  if (stored === null) return undefined;
  try {
    const parsed: unknown = JSON.parse(stored);
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      'at' in parsed &&
      typeof parsed.at === 'string' &&
      !Number.isNaN(Date.parse(parsed.at))
    ) {
      return parsed.at;
    }
  } catch (e) {
    if (!(e instanceof SyntaxError)) throw e;
  }
  console.warn('Ignoring the saved import failure: it is unreadable');
  return undefined;
}

// activitiesOnly: the runs were imported and only the activities were not
export function saveImportFailure(
  storage: Pick<PlanStorage, 'setItem'>,
  at: Date,
  activitiesOnly = false,
): void {
  storage.setItem(
    IMPORT_FAILED_KEY,
    JSON.stringify({ at: at.toISOString(), ...(activitiesOnly && { activitiesOnly }) }),
  );
}

export function loadActivitiesOnlyFailure(storage: Pick<PlanStorage, 'getItem'>): boolean {
  if (loadImportFailure(storage) === undefined) return false;
  const parsed = JSON.parse(storage.getItem(IMPORT_FAILED_KEY) ?? 'null') as {
    activitiesOnly?: unknown;
  };
  return parsed.activitiesOnly === true;
}

export function clearImportFailure(storage: Pick<PlanStorage, 'removeItem'>): void {
  storage.removeItem(IMPORT_FAILED_KEY);
}
