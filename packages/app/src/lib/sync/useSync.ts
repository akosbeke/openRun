import { useCallback, useRef, useState, useSyncExternalStore } from 'react';
import type { Operation, TrainingDocument } from '@plansays/training';
import { Capacitor } from '@capacitor/core';
import { createServedSync } from '../../served/sync';
import { localToday } from '../dates';
import { readStorage } from '../storage';
import type { TrainingStore } from '../trainingStore';
import { createAppSync } from './appSync';
import type { ConnectFlow } from './appSync';
import type { ConnectResult } from './connect';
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

const noWaiting = (): readonly string[] => [];
const none = () => () => undefined;
const nothing = () => undefined;

function stored(
  store: Pick<TrainingStore, 'doc' | 'replace' | 'forgetTreadmill'>,
  waiting: () => readonly string[],
  language: () => string,
): Connected | undefined {
  if (!__SERVED__ && !Capacitor.isNativePlatform()) return undefined;
  const state = loadSyncState(readStorage, localToday(new Date()));
  if (state === 'unreadable') {
    console.warn('The sync state could not be read, so nothing is synced');
    return undefined;
  }
  if (state === undefined) return undefined;
  return connected(
    __SERVED__
      ? createServedSync(state, store, language)
      : createAppSync(state, store, waiting, language),
  );
}

// One controller per app run: a replace from the server restarts the app, or is shown in place in the
// web view of a server. store: its replace reports the save as an operation's save is
export function useSync(
  store: Pick<TrainingStore, 'doc' | 'replace' | 'forgetTreadmill'>,
  // The language in use with the region, sent with every sync request
  language: () => string,
  // The ids of the treadmill runs waiting for their speeds, sent with it
  waiting: () => readonly string[] = noWaiting,
): {
  sync: Sync | undefined;
  status: SyncStatus | undefined;
  // After the store applied the operation
  changed(op: Operation): void;
  // The flow, keeping the changes made while it connects with no live sync
  connecting(flow: ConnectFlow): ConnectFlow;
  connect(state: SyncState): void;
  disconnect(): Promise<void>;
} {
  const [current, setCurrent] = useState(() => stored(store, waiting, language));
  const status = useSyncExternalStore(current?.subscribe ?? none, current?.status ?? nothing);
  // As a retired sync keeps them, for the sync the flow connects
  const pending = useRef<{ list: Retired[]; shown: TrainingDocument }>(undefined);
  const shownNow = store.doc;
  const changed = useCallback(
    (op: Operation) => {
      // A retired sync keeps the change itself
      if (current !== undefined && current.status().kind !== 'disconnected') {
        current.sync.changed(op);
        return;
      }
      const p = pending.current;
      if (p === undefined) return;
      const seen = shownNow();
      p.list.push({ op, before: p.shown, after: seen });
      p.shown = seen;
    },
    [current, shownNow],
  );
  const connecting = useCallback(
    (flow: ConnectFlow): ConnectFlow => ({
      ...flow,
      async connect(address) {
        pending.current ??= { list: [], shown: shownNow() };
        let result: ConnectResult;
        try {
          result = await flow.connect(address);
        } catch (e) {
          pending.current = undefined;
          throw e;
        }
        if (result.kind === 'failed' || result.kind === 'cancelled') pending.current = undefined;
        return result;
      },
      async abandonChoice() {
        pending.current = undefined;
        await flow.abandonChoice();
      },
    }),
    [shownNow],
  );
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
      const sync = createAppSync(state, store, waiting, language);
      const kept = retired ?? pending.current?.list ?? [];
      pending.current = undefined;
      for (const r of after(kept, state)) sync.changed(r.op, r.after);
      setCurrent(connected(sync));
    },
    [current, store, waiting, language],
  );
  const disconnect = useCallback(async () => {
    if (current === undefined) return;
    await current.sync.disconnect();
    setCurrent(undefined);
  }, [current]);
  return { sync: current?.sync, status, changed, connecting, connect, disconnect };
}
