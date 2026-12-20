import { useCallback, useState, useSyncExternalStore } from 'react';
import { Capacitor } from '@capacitor/core';
import { localToday } from '../dates';
import { readStorage } from '../storage';
import type { TrainingStore } from '../trainingStore';
import { createAppSync } from './appSync';
import type { Retired, Sync, SyncStatus } from './controller';
import { loadSyncState } from './state';
import type { SyncState } from './types';

// The changes made after what the new sync confirmed: the upload sent the phone's training as it was
// then. None when the server's training replaced the phone's, as after a restore
function after(retired: readonly Retired[], state: SyncState): readonly Retired[] {
  const from = retired.findIndex((r) => r.before === state.confirmed.doc);
  return from === -1 ? [] : retired.slice(from);
}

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
      // A sync whose key was removed, or retired for a choice, is replaced by the new one
      const retired = current?.sync.retired();
      if (
        current !== undefined &&
        retired === undefined &&
        current.status().kind !== 'disconnected'
      )
        throw new Error('A server is already connected');
      const sync = createAppSync(state, store);
      for (const r of after(retired ?? [], state)) sync.changed(r.op, r.after);
      setCurrent(connected(sync));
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
