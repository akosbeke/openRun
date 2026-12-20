import type { TrackPoint } from '@openrun/engine';
import type { TrainingDocument } from '@openrun/training';
import { ReadOnlyStorageError, UnsavedFilesError } from '../fileStorage';
import { restartApp } from '../restart';
import { putTracksBack } from '../restore/run';
import { holdStorage, storedKeys } from '../storage';
import type { StorageHold } from '../storage';
import { documentKeys, trainingKeys } from './documentKeys';
import { SYNC_KEY, saveSyncState } from './state';
import type { SyncState } from './types';

type Options = { readonly hold?: () => StorageHold; readonly restart?: () => void };

// The document's text stays out of the log; storage errors name keys only
function logFailure(e: unknown): void {
  const isStorageError = e instanceof UnsavedFilesError || e instanceof ReadOnlyStorageError;
  console.error(
    'Could not replace the training.',
    isStorageError ? e.message : e instanceof Error ? e.name : typeof e,
  );
}

// Replaces the training and the sync state as a whole, as a restore does, then restarts the app.
// state is read for the commit, so a change queued meanwhile is in it; undefined: disconnected, so
// no sync state is kept. On failure nothing is changed and the hold is released.
export async function replaceAll(
  doc: TrainingDocument,
  tracks: ReadonlyMap<string, TrackPoint[]>,
  state: () => SyncState | undefined,
  { hold: holdIt = holdStorage, restart = restartApp }: Options = {},
): Promise<void> {
  const hold = holdIt();
  const earlier = new Map<string, string | undefined>();
  try {
    const runs = new Set(doc.runs.map((r) => r.id));
    for (const id of await hold.tracks.list()) {
      if (runs.has(id) || tracks.has(id)) continue;
      // Before the change, which can fail halfway
      earlier.set(id, await hold.tracks.read(id));
      await hold.tracks.remove(id);
    }
    for (const [id, track] of tracks) {
      earlier.set(id, await hold.tracks.read(id));
      await hold.tracks.write(id, JSON.stringify(track));
    }
    const set = documentKeys(doc);
    const sync = state();
    if (sync !== undefined) saveSyncState({ setItem: (key, value) => !!set.set(key, value) }, sync);
    const remove = trainingKeys(storedKeys()).filter((key) => !set.has(key));
    if (sync === undefined) remove.push(SYNC_KEY);
    await hold.commit({ set, remove });
  } catch (e) {
    logFailure(e);
    await putTracksBack(hold, earlier);
    hold.release();
    throw e;
  }
  restart();
}
