import { ARCHIVE_KEY, ARCHIVE_REJECTED_KEY } from '../archiveStore';
import { FITNESS_KEY, FITNESS_REJECTED_KEY } from '../fitnessLog';
import { LEGACY_KEY, PLAN_KEY, REJECTED_KEY } from '../planStore';
import { RUNS_REJECTED_KEY, RUN_SUMMARIES_KEY } from '../runStore';
import type { readStorage } from '../storage';

const TRAINING_KEYS = [
  PLAN_KEY,
  LEGACY_KEY,
  REJECTED_KEY,
  ARCHIVE_KEY,
  ARCHIVE_REJECTED_KEY,
  FITNESS_KEY,
  FITNESS_REJECTED_KEY,
  RUN_SUMMARIES_KEY,
  RUNS_REJECTED_KEY,
];

// Whether training data is stored, readable or not. A run list whose last run was deleted is
// stored as []
export function hasLeftovers(storage: Pick<typeof readStorage, 'getItem' | 'loaded'>): boolean {
  if (!storage.loaded()) return true;
  return TRAINING_KEYS.some((key) => {
    const value = storage.getItem(key);
    return value !== null && value !== '[]';
  });
}
