import { readWriteStorage } from '../storage';
import type { TrainingStore } from '../trainingStore';
import { createClient } from './client';
import { createSync } from './controller';
import type { Sync } from './controller';
import { replaceAll } from './replaceAll';
import { ServerConnect } from './serverConnect';
import type { SyncState } from './types';

// store: its replace reports the save as an operation's save is
export function createAppSync(
  state: SyncState,
  store: Pick<TrainingStore, 'doc' | 'replace'>,
): Sync {
  return createSync(state, {
    client: createClient({
      address: state.connection.address,
      key: async () => (await ServerConnect.getKey()).key,
    }),
    storage: readWriteStorage,
    store,
    keychain: { deleteKey: () => ServerConnect.deleteKey() },
    now: () => new Date().toISOString(),
    newId: () => crypto.randomUUID(),
    replaceAll: (doc, tracks, current) => replaceAll(doc, tracks, current),
    // The name only: a message can carry a document or the key
    onError: (e) => console.error('Sync stopped', e instanceof Error ? e.name : typeof e),
  });
}
