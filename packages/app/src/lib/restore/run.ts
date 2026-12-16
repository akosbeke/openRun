import { ReadOnlyStorageError, UnsavedFilesError } from '../fileStorage';
import { flushStorage, holdStorage, readStorage, trackStore } from '../storage';
import type { StorageHold } from '../storage';
import { mergeRestore } from './merge';
import type { Merged, RestoreSummary } from './merge';
import type { RestoreFile } from './read';

async function mergeHere(file: RestoreFile, now: Date): Promise<Merged> {
  const trackIds = await trackStore().list();
  return mergeRestore(file, { storage: readStorage, trackIds }, now);
}

export async function previewRestore(file: RestoreFile, now: Date): Promise<RestoreSummary> {
  return (await mergeHere(file, now)).summary;
}

// Other messages may quote the file; those of storage name keys only
function logFailure(text: string, e: unknown): void {
  const isStorageError = e instanceof UnsavedFilesError || e instanceof ReadOnlyStorageError;
  console.error(text, isStorageError ? e.message : e instanceof Error ? e.name : typeof e);
}

// earlier: the text each track had before the restore, undefined when there was none
async function putTracksBack(
  { tracks }: StorageHold,
  earlier: ReadonlyMap<string, string | undefined>,
): Promise<void> {
  const attempt = async (id: string, change: Promise<void>) => {
    try {
      await change;
    } catch (e) {
      logFailure(`Could not put the track of run ${id} back after a failed restore.`, e);
    }
  };
  // Removing first makes room for the earlier texts
  for (const id of earlier.keys()) await attempt(id, tracks.remove(id));
  for (const [id, text] of earlier) {
    if (text !== undefined) await attempt(id, tracks.write(id, text));
  }
}

// False: nothing was changed. True: every other save stays on hold, so the app must restart.
export async function runRestore(file: RestoreFile, now: Date): Promise<boolean> {
  let hold: StorageHold;
  try {
    hold = holdStorage();
  } catch (e) {
    logFailure('Could not start the restore.', e);
    return false;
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
    return true;
  } catch (e) {
    logFailure('The restore failed.', e);
    await putTracksBack(hold, earlier);
    hold.release();
    return false;
  }
}
