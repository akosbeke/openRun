import { isRecord } from '@openrun/training';
import { ACTIVITIES_KEY } from './activityStore';
import { ARCHIVE_KEY } from './archiveStore';
import { FITNESS_KEY } from './fitnessLog';
import { HR_KEY } from './hrSetting';
import { BACKFILL_KEY } from './import/backfill';
import { IMPORT_KEY } from './import/importState';
import { PLAN_KEY, PLAN_VERSION } from './planStore';
import type { PlanStorage } from './planStore';
import { RUN_SUMMARIES_KEY } from './runStore';
import { DRAFT_KEY } from './setup/storage';
import { flushStorage, holdStorage, readStorage } from './storage';
import { SYNC_KEY } from './sync/state';
import { SENT_KEY } from './watch/sync';
import { errorName } from './wipe/launch';

// The format of everything stored on this device
export const FORMAT_KEY = 'openrun.format';
export const STORED_FORMAT = 5;

const TRAINING_KEYS = [
  PLAN_KEY,
  'openrun.request', // the plan of the first test versions
  ARCHIVE_KEY,
  FITNESS_KEY,
  RUN_SUMMARIES_KEY,
  ACTIVITIES_KEY,
  SYNC_KEY,
  IMPORT_KEY,
  BACKFILL_KEY,
  DRAFT_KEY,
  HR_KEY,
  SENT_KEY,
];

// old: from a test version, which wrote no format. newer: from a later version of the app.
// unreadable: stored files could not be read, so the next launch decides
export type StoredFormat = 'ok' | 'old' | 'newer' | 'unreadable';

type Storage = Pick<PlanStorage, 'getItem' | 'setItem'> & { loaded(): boolean };

// No test version wrote this plan version, so the data is not old when only the format is lost
function hasCurrentPlan(storage: Storage): boolean {
  try {
    const plan: unknown = JSON.parse(storage.getItem(PLAN_KEY) ?? 'null');
    return isRecord(plan) && plan.version === PLAN_VERSION;
  } catch (e) {
    if (e instanceof SyntaxError) return false;
    throw e;
  }
}

export function checkStoredFormat(storage: Storage): StoredFormat {
  const stored = storage.getItem(FORMAT_KEY);
  const format = stored !== null && /^\d+$/.test(stored) ? Number(stored) : undefined;
  if (format !== undefined && format > STORED_FORMAT) return 'newer';
  if (!storage.loaded()) return 'unreadable';
  if (format === STORED_FORMAT) return 'ok';
  const hasTraining = TRAINING_KEYS.some((key) => storage.getItem(key) !== null);
  if (hasTraining && (format !== undefined || !hasCurrentPlan(storage))) return 'old';
  storage.setItem(FORMAT_KEY, String(STORED_FORMAT));
  return 'ok';
}

// Training saved without the format would look old at the next launch, so nothing is saved until
// the format is on disk
export async function secureStoredFormat(): Promise<void> {
  try {
    await flushStorage([FORMAT_KEY]);
    if (readStorage.getItem(FORMAT_KEY) !== null) return;
    console.error('Could not save the format; changes will not be saved.');
  } catch (e) {
    console.error(`Could not save the format; changes will not be saved. ${errorName(e)}`);
  }
  holdStorage();
}
