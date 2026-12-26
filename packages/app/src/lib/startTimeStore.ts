import { InvalidDocumentError, checkStartTimes, describeError } from '@plansays/training';
import type { StartTimes } from '@plansays/training';
import type { PlanStorage } from './planStore';

export const START_TIMES_KEY = 'plansays.startTimes';
// A copy of unreadable start times, written before others replace them
export const START_TIMES_REJECTED_KEY = 'plansays.startTimes.rejected';

// undefined: there are none
export function loadStartTimes(
  storage: Pick<PlanStorage, 'getItem'>,
): StartTimes | undefined | 'unreadable' {
  const stored = storage.getItem(START_TIMES_KEY);
  if (stored === null) return undefined;
  try {
    return checkStartTimes(JSON.parse(stored));
  } catch (e) {
    if (e instanceof InvalidDocumentError || e instanceof SyntaxError) {
      console.warn(`Ignoring the saved start times: ${describeError(e)}`);
      return 'unreadable';
    }
    throw e;
  }
}

// False when they are not stored. Stored ones that are unreadable stay when they can't be copied aside
export function replaceStartTimes(storage: PlanStorage, times: StartTimes | undefined): boolean {
  const stored = storage.getItem(START_TIMES_KEY);
  if (
    stored !== null &&
    loadStartTimes(storage) === 'unreadable' &&
    !storage.setItem(START_TIMES_REJECTED_KEY, stored)
  ) {
    console.warn('The unreadable start times could not be kept');
    return false;
  }
  if (times !== undefined) return saveStartTimes(storage, times);
  storage.removeItem(START_TIMES_KEY);
  return true;
}

export function saveStartTimes(storage: Pick<PlanStorage, 'setItem'>, times: StartTimes): boolean {
  return storage.setItem(START_TIMES_KEY, JSON.stringify(times));
}
