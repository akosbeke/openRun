import { InvalidDocumentError, checkStartTimes, describeError } from '@plansays/training';
import type { StartTimes } from '@plansays/training';
import type { PlanStorage } from './planStore';

export const START_TIMES_KEY = 'openrun.startTimes';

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

export function saveStartTimes(storage: Pick<PlanStorage, 'setItem'>, times: StartTimes): boolean {
  return storage.setItem(START_TIMES_KEY, JSON.stringify(times));
}
