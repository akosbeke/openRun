import type { TrainingDocument } from '@plansays/training';
import { ACTIVITIES_KEY, saveActivities } from '../activityStore';
import { ARCHIVE_KEY, ARCHIVE_REJECTED_KEY, archiveKey, archivePlan } from '../archiveStore';
import { FITNESS_KEY, FITNESS_REJECTED_KEY, saveFitnessLog } from '../fitnessLog';
import { HR_KEY, saveHrSetting } from '../hrSetting';
import { PLAN_KEY, REJECTED_KEY, saveChain } from '../planStore';
import { RUNS_REJECTED_KEY, RUN_SUMMARIES_KEY } from '../runStore';
import { START_TIMES_KEY, START_TIMES_REJECTED_KEY, saveStartTimes } from '../startTimeStore';
import { UNIT_KEY, saveUnit } from '../unit';

const TRAINING_KEYS = new Set([
  PLAN_KEY,
  REJECTED_KEY,
  ARCHIVE_KEY,
  ARCHIVE_REJECTED_KEY,
  FITNESS_KEY,
  FITNESS_REJECTED_KEY,
  RUN_SUMMARIES_KEY,
  RUNS_REJECTED_KEY,
  ACTIVITIES_KEY,
  UNIT_KEY,
  HR_KEY,
  START_TIMES_KEY,
  START_TIMES_REJECTED_KEY,
]);
const PAST_PLAN = archiveKey('');

// Every fixed key, stored or not: a file whose delete is still queued is no longer listed. Past
// plans only as listed
export const trainingKeys = (storageKeys: readonly string[]): string[] => [
  ...TRAINING_KEYS,
  ...storageKeys.filter((key) => key.startsWith(PAST_PLAN)),
];

// The keys the app's own saves write for the document
export function documentKeys(doc: TrainingDocument): Map<string, string> {
  const keys = new Map<string, string>();
  const storage = {
    getItem: (key: string) => keys.get(key) ?? null,
    setItem(key: string, value: string) {
      keys.set(key, value);
      return true;
    },
    removeItem: (key: string) => void keys.delete(key),
  };
  if (doc.chain !== undefined) saveChain(storage, doc.chain);
  // Each goes first in the list, so the oldest is written first
  for (const entry of [...doc.pastPlans].reverse()) archivePlan(storage, entry);
  saveFitnessLog(storage, doc.fitness);
  storage.setItem(RUN_SUMMARIES_KEY, JSON.stringify(doc.runs));
  saveActivities(storage, doc.activities);
  if (doc.unit !== undefined) saveUnit(storage, doc.unit);
  saveHrSetting(storage, doc.hr);
  if (doc.startTimes !== undefined) saveStartTimes(storage, doc.startTimes);
  return keys;
}
