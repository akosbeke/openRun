import { ReadOnlyStorageError, UnsavedFilesError } from '../fileStorage';
import {
  flushStorage,
  holdStorage,
  isStorageDenied,
  readStorage,
  savingBlocked,
  trackStore,
} from '../storage';
import type { StorageHold } from '../storage';
import { retryStoredFormat } from '../storedFormat';
import { TrackRefusedError } from '../trackStore';
import { mergeRestore } from './merge';
import type { Merged, RestoreSummary } from './merge';
import type { RestoreFile } from './read';

// noSpace: the browser's storage refused a write. Nothing was changed unless restored.
export type RestoreResult = 'restored' | 'noSpace' | 'failed';

async function mergeHere(file: RestoreFile, now: Date): Promise<Merged> {
  const trackIds = await trackStore().list();
  return mergeRestore(file, { storage: readStorage, trackIds }, now);
}

export async function previewRestore(file: RestoreFile, now: Date): Promise<RestoreSummary> {
  return (await mergeHere(file, now)).summary;
}

// Other messages may quote the file; those of storage name keys only
export function logFailure(text: string, e: unknown): void {
  const isStorageError = e instanceof UnsavedFilesError || e instanceof ReadOnlyStorageError;
  console.error(text, isStorageError ? e.message : e instanceof Error ? e.name : typeof e);
}

// earlier: the text each track had before the change, undefined when there was none
export async function putTracksBack(
  { tracks }: StorageHold,
  earlier: ReadonlyMap<string, string | undefined>,
): Promise<void> {
  const attempt = async (id: string, change: Promise<void>) => {
    try {
      await change;
    } catch (e) {
      logFailure(`Could not put the track of run ${id} back after a failed change.`, e);
    }
  };
  // Removing first makes room for the earlier texts
  for (const id of earlier.keys()) await attempt(id, tracks.remove(id));
  for (const [id, text] of earlier) {
    if (text !== undefined) await attempt(id, tracks.write(id, text));
  }
}

// Once restored, every other save stays on hold, so the app must restart
export async function runRestore(file: RestoreFile, now: Date): Promise<RestoreResult> {
  // Else its failed write would fail the flush below, also when there is room by now
  if (savingBlocked() && (await retryStoredFormat()) === 'changed') {
    console.error('Could not start the restore: another tab saved its training.');
    return 'failed';
  }
  let hold: StorageHold;
  try {
    hold = holdStorage();
  } catch (e) {
    logFailure('Could not start the restore.', e);
    return 'failed';
  }
  const earlier = new Map<string, string | undefined>();
  try {
    await flushStorage();
    // Merged again: a run may have been imported since the preview
    const { changes, tracks } = await mergeHere(file, now);
    for (const [id, track] of tracks) {
      // Before the write, which can fail halfway. A track can be here without its run.
      earlier.set(id, await hold.tracks.read(id));
      await hold.tracks.write(id, JSON.stringify(track));
    }
    await hold.commit(changes);
    return 'restored';
  } catch (e) {
    logFailure('The restore failed.', e);
    await putTracksBack(hold, earlier);
    hold.release();
    return e instanceof TrackRefusedError || isStorageDenied(e) ? 'noSpace' : 'failed';
  }
}
