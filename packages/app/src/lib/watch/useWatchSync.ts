import { useCallback, useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { WatchScheduler } from '@openrun/capacitor-watch';
import type { WatchStatus } from '@openrun/capacitor-watch';
import type { Plan } from '@openrun/engine';
import { localToday } from '../dates';
import { readWriteStorage } from '../storage';
import { createWatchSync, saveSyncResult, watchErrorCode } from './sync';
import type { SyncResult, WatchErrorCode, WatchState } from './sync';

export const OFF_KEY = 'openrun.watch.off';

const isOff = () => readWriteStorage.getItem(OFF_KEY) === '1';

export function useWatchSync(
  plan: Plan | undefined,
  indoor: readonly string[],
  skip: readonly string[],
): { state: WatchState; askPermission(): Promise<void>; notNow(): void; turnOn(): void } {
  const native = Capacitor.isNativePlatform();
  const [state, setState] = useState<WatchState>(() =>
    native && isOff() ? { kind: 'off' } : { kind: 'idle' },
  );
  const [watch] = useState(() =>
    createWatchSync({ plugin: WatchScheduler, storage: readWriteStorage, now: () => new Date() }),
  );
  // A sync started by an older trigger still sends the newest plan
  const latest = useRef({ plan, indoor, skip });
  latest.current = { plan, indoor, skip };

  // Not now wins over a sync or status call that was already in flight
  const show = useCallback((next: WatchState) => {
    if (!isOff()) setState(next);
  }, []);

  // The last result stored, so an unchanged failure is not written again on every check
  const saved = useRef<SyncResult | undefined>(undefined);

  const fail = useCallback(
    (error: WatchErrorCode) => {
      const last = saved.current;
      if (last !== undefined && 'error' in last && last.error === error) {
        return show({ kind: 'synced', result: last });
      }
      const result: SyncResult = { at: new Date().toISOString(), error };
      saveSyncResult(readWriteStorage, result);
      saved.current = result;
      show({ kind: 'synced', result });
    },
    [show],
  );

  const apply = useCallback(
    async ({ supported, authorization }: WatchStatus) => {
      if (!supported) return fail('unsupported');
      if (authorization === 'notDetermined') return show({ kind: 'needsPermission' });
      if (authorization === 'denied' || authorization === 'restricted') {
        return show({ kind: 'denied' });
      }
      const { plan, indoor, skip } = latest.current;
      if (plan === undefined) return;
      const result = await watch.sync(plan, localToday(new Date()), indoor, skip);
      if (result) {
        saved.current = result;
        show({ kind: 'synced', result });
      }
    },
    [watch, show, fail],
  );

  // A rejected status or permission call is shown with its code; a sync that throws is a bug,
  // logged and shown as failed rather than left as an unhandled rejection
  const settle = useCallback(
    (ask: () => Promise<WatchStatus>) =>
      ask()
        .then(apply, (e: unknown) => fail(watchErrorCode(e)))
        .catch((e: unknown) => {
          console.error('Watch sync failed', e);
          fail('failed');
        }),
    [apply, fail],
  );

  const check = useCallback(() => {
    if (native && !isOff()) void settle(() => WatchScheduler.status());
  }, [native, settle]);

  // Sync whenever the plan, the treadmill choice or the skipped sessions change
  useEffect(() => check(), [check, plan, indoor, skip]);

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') check();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [check]);

  return {
    state,
    askPermission: () => settle(() => WatchScheduler.requestAuthorization()),
    notNow: () => {
      readWriteStorage.setItem(OFF_KEY, '1');
      setState({ kind: 'off' });
    },
    turnOn: () => {
      readWriteStorage.removeItem(OFF_KEY);
      setState({ kind: 'idle' });
      check();
    },
  };
}
