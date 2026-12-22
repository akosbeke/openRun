import { isRecord } from '@openrun/training';
import { ACTIVITIES_KEY } from './activityStore';
import { ARCHIVE_KEY, archiveKey } from './archiveStore';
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
import { isAtLeast } from './version';
import { SENT_KEY } from './watch/sync';
import { errorName } from './wipe/launch';

// The format of everything stored on this device
export const FORMAT_KEY = 'openrun.format';
export const STORED_FORMAT = 5;
const FIRST_ENGINE = '0.3.0'; // the first engine whose plans have this format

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

type Reader = Pick<PlanStorage, 'getItem'> & { loaded(): boolean };

function parsed(storage: Reader, key: string): unknown {
  try {
    return JSON.parse(storage.getItem(key) ?? 'null');
  } catch (e) {
    if (e instanceof SyntaxError) return undefined;
    throw e;
  }
}

const field = (v: unknown, name: string): unknown => (isRecord(v) ? v[name] : undefined);

const isNewPlan = (plan: unknown) => isAtLeast(field(plan, 'engineVersion'), FIRST_ENGINE);

// No test version wrote these, so the data is not old when only the format is lost
function hasNewPlan(storage: Reader): boolean {
  if (field(parsed(storage, PLAN_KEY), 'version') === PLAN_VERSION) return true;
  const ids = parsed(storage, ARCHIVE_KEY);
  if (
    Array.isArray(ids) &&
    ids.some((id) => isNewPlan(field(parsed(storage, archiveKey(String(id))), 'plan')))
  ) {
    return true;
  }
  const path = ['confirmed', 'doc', 'chain', 'current', 'plan'];
  return isNewPlan(path.reduce(field, parsed(storage, SYNC_KEY)));
}

// Only looks: checkStoredFormat also writes a missing format
export function readStoredFormat(storage: Reader): StoredFormat | 'unmarked' {
  const stored = storage.getItem(FORMAT_KEY);
  const format = stored !== null && /^\d+$/.test(stored) ? Number(stored) : undefined;
  if (format !== undefined && format > STORED_FORMAT) return 'newer';
  if (!storage.loaded()) return 'unreadable';
  if (format === STORED_FORMAT) return 'ok';
  const hasTraining = TRAINING_KEYS.some((key) => storage.getItem(key) !== null);
  return hasTraining && (format !== undefined || !hasNewPlan(storage)) ? 'old' : 'unmarked';
}

export function checkStoredFormat(storage: Reader & Pick<PlanStorage, 'setItem'>): StoredFormat {
  const format = readStoredFormat(storage);
  if (format !== 'unmarked') return format;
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
