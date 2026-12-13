import type { PlanStorage } from '../planStore';

export const IMPORT_FAILED_KEY = 'openrun.import.failed';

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

export function saveImportFailure(storage: Pick<PlanStorage, 'setItem'>, at: Date): void {
  storage.setItem(IMPORT_FAILED_KEY, JSON.stringify({ at: at.toISOString() }));
}

export function clearImportFailure(storage: Pick<PlanStorage, 'removeItem'>): void {
  storage.removeItem(IMPORT_FAILED_KEY);
}
