import type { TrackPoint } from '@plansays/engine';
import type { TrainingDocument } from '@plansays/training';
import { restartApp } from '../restart';
import { logFailure, putTracksBack } from '../restore/run';
import { holdStorage, storedKeys } from '../storage';
import type { StorageHold } from '../storage';
import { documentKeys, trainingKeys } from './documentKeys';
import { SYNC_KEY, saveSyncState } from './state';
import type { SyncState } from './types';

type Options = { readonly hold?: () => StorageHold; readonly restart?: () => void };

// Replaces the training and the sync state as a whole, as a restore does, then restarts the app.
// state is read for the commit, so a change queued meanwhile is in it; undefined: disconnected, so
// no sync state is kept. On failure nothing is changed and the storage hold is released.
export async function replaceAll(
  doc: TrainingDocument,
  tracks: ReadonlyMap<string, TrackPoint[]>,
  state: () => SyncState | undefined,
  { hold: holdIt = holdStorage, restart = restartApp }: Options = {},
): Promise<void> {
  const hold = holdIt();
  const earlier = new Map<string, string | undefined>();
  try {
    for (const [id, track] of tracks) {
      // Before the write, which can fail halfway
      earlier.set(id, await hold.tracks.read(id));
      await hold.tracks.write(id, JSON.stringify(track));
    }
    const set = documentKeys(doc);
    const sync = state();
    if (sync !== undefined) saveSyncState({ setItem: (key, value) => !!set.set(key, value) }, sync);
    // The import state, indoor runs and setup draft are kept on purpose: inert against another
    // document
    const remove = trainingKeys(storedKeys()).filter((key) => !set.has(key));
    if (sync === undefined) remove.push(SYNC_KEY);
    await hold.commit({ set, remove });
  } catch (e) {
    logFailure('Could not replace the training.', e);
    await putTracksBack(hold, earlier);
    hold.release();
    throw e;
  }
  // Only after the commit: a kill before it leaves the earlier training, which may need them. A
  // track left behind is an orphan the launch sweeps away
  const runs = new Set(doc.runs.map((r) => r.id));
  try {
    for (const id of await hold.tracks.list()) {
      if (runs.has(id) || tracks.has(id)) continue;
      try {
        await hold.tracks.remove(id);
      } catch (e) {
        logFailure(`Could not remove the track of run ${id} after replacing the training.`, e);
      }
    }
  } catch (e) {
    logFailure('Could not remove the tracks left behind after replacing the training.', e);
  }
  restart();
}
