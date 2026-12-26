import { InvalidRequestError, checkFitnessLog } from '@plansays/engine';
import type { FitnessEntry } from '@plansays/engine';
import { describeError } from '@plansays/training';
import type { PlanStorage } from './planStore';

export const FITNESS_KEY = 'plansays.fitness';
// A copy of an unreadable log, written when the log is read, before a fresh log replaces it
export const FITNESS_REJECTED_KEY = 'plansays.fitness.rejected';

// rejected: the stored log was unreadable; kept says whether it was copied aside
export type LoadedFitnessLog =
  | { readonly kind: 'none' }
  | { readonly kind: 'ok'; readonly log: FitnessEntry[] }
  | { readonly kind: 'rejected'; readonly kept: boolean };

export function loadFitnessLog(storage: PlanStorage): LoadedFitnessLog {
  const stored = storage.getItem(FITNESS_KEY);
  if (stored === null) return { kind: 'none' };
  try {
    return { kind: 'ok', log: checkFitnessLog(JSON.parse(stored)) };
  } catch (e) {
    if (!(e instanceof InvalidRequestError || e instanceof SyntaxError)) throw e;
    console.warn(`Ignoring the saved fitness log: ${describeError(e)}`);
    const kept = storage.setItem(FITNESS_REJECTED_KEY, stored);
    if (!kept) console.warn('The unreadable fitness log could not be kept');
    return { kind: 'rejected', kept };
  }
}

export function saveFitnessLog(
  storage: Pick<PlanStorage, 'setItem'>,
  log: readonly FitnessEntry[],
): boolean {
  return storage.setItem(FITNESS_KEY, JSON.stringify(log));
}
