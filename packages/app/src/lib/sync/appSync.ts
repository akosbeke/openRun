import { exportEverything } from '../export/useExport';
import { readWriteStorage, trackStore } from '../storage';
import type { TrainingStore } from '../trainingStore';
import { createClient } from './client';
import { abandonChoice, connect, finishChoice, resumeChoice } from './connect';
import type { ConnectDeps, ConnectResult } from './connect';
import { createSync } from './controller';
import type { Sync } from './controller';
import { replaceAll } from './replaceAll';
import { ServerConnect } from './serverConnect';
import { exportServerTraining } from './serverExport';
import type { Connection, SyncState } from './types';

// store: its replace reports the save as an operation's save is
export function createAppSync(
  state: SyncState,
  store: Pick<TrainingStore, 'doc' | 'replace' | 'forgetTreadmill'>,
  waiting: () => readonly string[],
  language: () => string,
): Sync {
  return createSync(state, {
    client: createClient({
      address: state.connection.address,
      key: async () => (await ServerConnect.getKey()).key,
      waiting,
      language,
    }),
    storage: readWriteStorage,
    store,
    keychain: { deleteKey: () => ServerConnect.deleteKey() },
    now: () => new Date().toISOString(),
    newId: () => crypto.randomUUID(),
    replaceAll,
    // The name only: a message can carry a document or the key
    onError: (e) => console.error('Sync stopped', e instanceof Error ? e.name : typeof e),
  });
}

export class ExportFailedError extends Error {
  override name = 'ExportFailedError';
}

// The connect flow's client carries the key the flow was given, never the Keychain's: another
// connect may have written that meanwhile
export function createConnectDeps(
  store: Pick<TrainingStore, 'doc'>,
  exports: Pick<ConnectDeps, 'exportPhone' | 'exportServer'>,
  language: () => string,
): ConnectDeps {
  return {
    client: (address, key) => createClient({ address, key: async () => key, language }),
    plugin: ServerConnect,
    store,
    storage: readWriteStorage,
    tracks: trackStore(),
    now: () => new Date().toISOString(),
    newId: () => crypto.randomUUID(),
    language,
    ...exports,
    replaceAll,
  };
}

export type ConnectFlow = {
  connect(address: string): Promise<ConnectResult>;
  finishChoice(keep: 'phone' | 'server'): Promise<ConnectResult>;
  abandonChoice(): Promise<void>;
  resumeChoice(connection: Connection): Promise<void>;
};

export const flowOf = (deps: ConnectDeps): ConnectFlow => ({
  connect: (address) => connect(address, deps),
  finishChoice: (keep) => finishChoice(keep, deps),
  abandonChoice: () => abandonChoice(deps),
  resumeChoice: (connection) => resumeChoice(connection, deps),
});

// Resolves false when the runner closes the share sheet without sharing. The export notes its own
// gaps under Your data, as every export does
export async function exportPhoneTraining(appVersion: string): Promise<boolean> {
  const { note, shared } = await exportEverything(appVersion);
  if (note === 'failed') {
    throw new ExportFailedError("The export of the phone's training failed");
  }
  return shared;
}

// onGaps: the export of the server's training misses a track
export const appConnectFlow =
  (store: Pick<TrainingStore, 'doc'>, appVersion: string, language: () => string) =>
  (onGaps: () => void): ConnectFlow =>
    flowOf(
      createConnectDeps(
        store,
        {
          exportPhone: () => exportPhoneTraining(appVersion),
          exportServer: (doc, tracks) => exportServerTraining(doc, tracks, new Date(), onGaps),
        },
        language,
      ),
    );
