import { useCallback, useState, useSyncExternalStore } from 'react';
import { Capacitor } from '@capacitor/core';
import { localToday } from '../dates';
import { readStorage } from '../storage';
import type { TrainingStore } from '../trainingStore';
import { createAppSync } from './appSync';
import type { Sync, SyncStatus } from './controller';
import { loadSyncState } from './state';
import type { SyncState } from './types';

type Connected = {
  readonly sync: Sync;
  subscribe(listener: () => void): () => void;
  status(): SyncStatus;
};

// status() builds a new object each call, so the snapshot is kept until the controller notifies
function connected(sync: Sync): Connected {
  let status = sync.status();
  sync.subscribe(() => {
    status = sync.status();
  });
  return { sync, subscribe: sync.subscribe, status: () => status };
}

const none = () => () => undefined;
const nothing = () => undefined;

function stored(store: Pick<TrainingStore, 'doc' | 'replace'>): Connected | undefined {
  if (!Capacitor.isNativePlatform()) return undefined;
  const state = loadSyncState(readStorage, localToday(new Date()));
  if (state === 'unreadable') {
    console.warn('The sync state could not be read, so nothing is synced');
    return undefined;
  }
  return state && connected(createAppSync(state, store));
}

// One controller per app run: a replace from the server restarts the app. store: its replace
// reports the save as an operation's save is
export function useSync(store: Pick<TrainingStore, 'doc' | 'replace'>): {
  sync: Sync | undefined;
  status: SyncStatus | undefined;
  connect(state: SyncState): void;
  disconnect(): Promise<void>;
} {
  const [current, setCurrent] = useState(() => stored(store));
  const status = useSyncExternalStore(current?.subscribe ?? none, current?.status ?? nothing);
  const connect = useCallback(
    (state: SyncState) => {
      // A sync whose key was removed, or whose account was replaced, is replaced by the new one
      const kind = current?.status().kind;
      if (current !== undefined && kind !== 'disconnected' && kind !== 'choose')
        throw new Error('A server is already connected');
      setCurrent(connected(createAppSync(state, store)));
    },
    [current, store],
  );
  const disconnect = useCallback(async () => {
    if (current === undefined) return;
    await current.sync.disconnect();
    setCurrent(undefined);
  }, [current]);
  return { sync: current?.sync, status, connect, disconnect };
}
