import { readWriteStorage } from '../lib/storage';
import { createClient } from '../lib/sync/client';
import { createSync } from '../lib/sync/controller';
import type { Sync, SyncDeps } from '../lib/sync/controller';
import type { SyncState } from '../lib/sync/types';

// The phone's sync in a page of the server, which has a session in place of a key
export function createServedSync(
  state: SyncState,
  store: SyncDeps['store'],
  language: () => string,
): Sync {
  return createSync(state, {
    client: createClient({ address: state.connection.address, session: true, language }),
    storage: readWriteStorage,
    store,
    keychain: { deleteKey: () => Promise.resolve() },
    now: () => new Date().toISOString(),
    newId: () => crypto.randomUUID(),
    replaceAll: 'inPlace',
    // The name only: a message can carry a document
    onError: (e) => console.error('Sync stopped', e instanceof Error ? e.name : typeof e),
  });
}
