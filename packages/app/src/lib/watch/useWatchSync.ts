import { useCallback, useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { WatchScheduler } from '@openrun/capacitor-watch';
import type { WatchStatus } from '@openrun/capacitor-watch';
import type { Plan } from '@openrun/engine';
import { localToday } from '../dates';
import { readWriteStorage } from '../storage';
import { createWatchSync, watchErrorCode } from './sync';
import type { WatchState } from './sync';

export const OFF_KEY = 'openrun.watch.off';

const isOff = () => readWriteStorage.getItem(OFF_KEY) === '1';

export function useWatchSync(
  plan: Plan | undefined,
  indoor: readonly string[],
): { state: WatchState; askPermission(): Promise<void>; notNow(): void; turnOn(): void } {
  const native = Capacitor.isNativePlatform();
  const [state, setState] = useState<WatchState>(() =>
    native && isOff() ? { kind: 'off' } : { kind: 'idle' },
  );
  const [watch] = useState(() =>
    createWatchSync({ plugin: WatchScheduler, storage: readWriteStorage, now: () => new Date() }),
  );
  // A sync started by an older trigger still sends the newest plan
  const latest = useRef({ plan, indoor });
  latest.current = { plan, indoor };

  const apply = useCallback(
    async ({ authorization }: WatchStatus) => {
      if (authorization === 'notDetermined') return setState({ kind: 'needsPermission' });
      if (authorization === 'denied' || authorization === 'restricted') {
        return setState({ kind: 'denied' });
      }
      const { plan, indoor } = latest.current;
      if (plan === undefined) return;
      const result = await watch.sync(plan, localToday(new Date()), indoor);
      if (result) setState({ kind: 'synced', result });
    },
    [watch],
  );

  // A rejected status or permission call is shown like a failed sync, never thrown
  const settle = useCallback(
    (ask: () => Promise<WatchStatus>) =>
      ask().then(apply, (e: unknown) =>
        setState({
          kind: 'synced',
          result: { at: new Date().toISOString(), error: watchErrorCode(e) },
        }),
      ),
    [apply],
  );

  const check = useCallback(() => {
    if (native && !isOff()) void settle(() => WatchScheduler.status());
  }, [native, settle]);

  // Sync whenever the plan or the treadmill choice changes
  useEffect(() => check(), [check, plan, indoor]);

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
