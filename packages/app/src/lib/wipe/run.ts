import { Capacitor } from '@capacitor/core';
import { isCalendarOn, isRemovalPending } from '../calendar/sync';
import { flushStorage, holdStorage, readStorage } from '../storage';
import type { StorageHold } from '../storage';
import { FORMAT_KEY } from '../storedFormat';
import { ServerConnect } from '../sync/serverConnect';
import { DELETED_FLAG, capacitorWipeDevice } from './device';
import { errorName, type WipeDevice } from './launch';

export const OPENRUN_KEY = /^openrun\./;

function logFailure(step: string, e: unknown): void {
  console.error(`Could not delete the data (${step}): ${errorName(e)}`);
}

// One synchronous run after the keys are listed, so no other code sees or saves anything halfway.
// The format stays: what another open tab still saves would look old without it
function wipeWeb(): void {
  const keys = Object.keys(localStorage).filter(
    (key) => OPENRUN_KEY.test(key) && key !== FORMAT_KEY,
  );
  for (const key of keys) localStorage.removeItem(key);
  try {
    // Only so the next launch can say it is done
    sessionStorage.setItem(DELETED_FLAG, '1');
  } catch (e) {
    logFailure('note', e);
  }
}

// A missing marker reads as false, so one that cannot be read is there
async function mayBeMarked(device: WipeDevice): Promise<boolean> {
  try {
    return await device.marked();
  } catch (e) {
    logFailure('marked', e);
    return true;
  }
}

// The runner asked to delete everything, so a key that stays does not stop it: with no sync state
// it does nothing, and the next connect overwrites it
async function deleteDeviceKey(): Promise<void> {
  try {
    await ServerConnect.deleteKey();
  } catch (e) {
    logFailure('key', e);
  }
}

// Also when that can't be read
const mayHaveCalendar = (): boolean =>
  !readStorage.loaded() || isCalendarOn(readStorage) || isRemovalPending(readStorage);

async function markDevice(): Promise<void> {
  const device = capacitorWipeDevice();
  try {
    await flushStorage();
  } catch (e) {
    // The files are deleted anyway
    logFailure('flush', e);
  }
  try {
    await device.mark(mayHaveCalendar());
  } catch (e) {
    // The write is not atomic: the whole marker may be there despite the error
    try {
      await device.unmark();
    } catch (unmarkError) {
      logFailure('unmark', unmarkError);
      // Then the next launch decides, so this is not a failure that changed nothing
      if (await mayBeMarked(device)) return logFailure('mark', e);
    }
    throw e;
  }
}

// After 'deleted' and 'changed' the storage stays on hold, so the app must restart: iOS deletes at
// the next launch. isAsked: read just before the delete; false when the stored data is no longer
// what the runner was asked about, and then nothing is deleted
export async function runWipe(
  isAsked: () => boolean = () => true,
): Promise<'deleted' | 'changed' | 'failed'> {
  let hold: StorageHold;
  try {
    hold = holdStorage();
  } catch (e) {
    logFailure('hold', e);
    return 'failed';
  }
  try {
    if (!isAsked()) return 'changed';
    if (Capacitor.isNativePlatform()) {
      await deleteDeviceKey();
      await markDevice();
    } else wipeWeb();
    return 'deleted';
  } catch (e) {
    logFailure('delete', e);
    hold.release();
    return 'failed';
  }
}
