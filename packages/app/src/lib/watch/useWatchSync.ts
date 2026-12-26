import { useCallback, useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { RunImport, WatchScheduler } from '@plansays/capacitor-watch';
import type { WatchStatus } from '@plansays/capacitor-watch';
import type { DistanceUnit, Plan } from '@plansays/engine';
import type { WatchErrorCode } from '@plansays/text';
import { localToday } from '../dates';
import { readWriteStorage } from '../storage';
import { useText } from '../text';
import { CLEAR_KEY, createWatchSync, saveSyncResult, watchErrorCode } from './sync';
import type { SyncResult, WatchState } from './sync';

export const OFF_KEY = 'plansays.watch.off';

// Not now and the off switch turn off the whole loop: sending workouts and logging runs in the
// plan; runs are still recorded when Progress has Health access; the off switch in Settings
// clears the watch
export const isWatchOff = () => readWriteStorage.getItem(OFF_KEY) === '1';

// The watch status, plus whether reading back finished runs is still to be asked
type Status = WatchStatus & { askReadBack: boolean };

const isUnavailable = (e: unknown) =>
  typeof e === 'object' && e !== null && 'code' in e && e.code === 'unavailable';

// Reading back runs is optional: a device without health data skips it, and a failure never
// holds back the watch sync
const readBack = (call: () => Promise<unknown>) =>
  call().catch((e: unknown) => {
    if (!isUnavailable(e)) console.error('Run read-back failed', e);
  });

const setReadBack = (enabled: boolean) => void readBack(() => RunImport.setEnabled({ enabled }));

const askReadBack = () =>
  RunImport.status().then(
    ({ available, asked }) => available && !asked,
    (e: unknown) => {
      console.error('Could not read the run read-back permission', e);
      return false;
    },
  );

// plans: the chain in order, the current plan first
// keepReading: the Health history access for Progress was asked, so runs are still read with the
// loop off; undefined while that is not known yet
export function useWatchSync(
  plans: readonly Plan[] | undefined,
  indoor: readonly string[],
  skip: readonly string[],
  keepReading: boolean | undefined,
  unit: DistanceUnit,
): {
  state: WatchState;
  clearFailed: boolean;
  askPermission(): Promise<void>;
  notNow(): void;
  turnOff(): void;
  turnOn(): void;
} {
  const native = Capacitor.isNativePlatform();
  const [state, setState] = useState<WatchState>(() =>
    native && isWatchOff() ? { kind: 'off' } : { kind: 'idle' },
  );
  const [clearFailed, setClearFailed] = useState(false);
  // A sync started by an older trigger still sends the newest plan
  const text = useText();
  const latest = useRef({ plans, indoor, skip, unit, text });
  latest.current = { plans, indoor, skip, unit, text };
  const [watch] = useState(() =>
    createWatchSync({
      plugin: WatchScheduler,
      storage: readWriteStorage,
      now: () => new Date(),
      text: () => latest.current.text,
    }),
  );

  // As the last status said; without a watch there is nothing to turn off or on
  const unpaired = useRef(false);
  const showOff = useCallback(
    () => setState(unpaired.current ? { kind: 'noWatch' } : { kind: 'off' }),
    [],
  );

  // Not now wins over a sync or status call that was already in flight
  const show = useCallback((next: WatchState) => {
    if (!isWatchOff()) setState(next);
  }, []);

  // The last result stored, so an unchanged failure is not written again on every check
  const saved = useRef<SyncResult | undefined>(undefined);

  const fail = useCallback(
    (error: WatchErrorCode) => {
      if (isWatchOff()) return;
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
    async ({ supported, paired, authorization, askReadBack }: Status) => {
      unpaired.current = paired === false;
      // Turning off while the status call was in flight must not fill the watch again
      if (isWatchOff()) return showOff();
      if (unpaired.current) {
        return show(askReadBack ? { kind: 'needsPermission', noWatch: true } : { kind: 'noWatch' });
      }
      if (!supported) return fail('unsupported');
      const watchDenied = authorization === 'denied' || authorization === 'restricted';
      // Asked also with the watch denied: runs are read back without it
      if (authorization === 'notDetermined' || askReadBack) {
        return show({ kind: 'needsPermission', ...(watchDenied && { watchDenied }) });
      }
      if (watchDenied) return show({ kind: 'denied' });
      const { plans, indoor, skip, unit } = latest.current;
      if (plans === undefined) return;
      const result = await watch.sync(plans, localToday(new Date()), indoor, skip, unit);
      if (result) {
        saved.current = result;
        show({ kind: 'synced', result });
      }
    },
    [watch, show, showOff, fail],
  );

  // A rejected status or permission call is shown with its code; a sync that throws is a bug,
  // logged and shown as failed rather than left as an unhandled rejection
  const settle = useCallback(
    (ask: () => Promise<Status>) =>
      ask()
        .then(apply, (e: unknown) => fail(watchErrorCode(e)))
        .catch((e: unknown) => {
          console.error('Watch sync failed', e);
          fail('failed');
        }),
    [apply, fail],
  );

  // The stored mark keeps a failed clear to be tried again on the next launch or return
  const clearWatch = useCallback(
    () =>
      watch.clear().then((cleared) => {
        if (cleared === undefined) return;
        if (cleared) {
          readWriteStorage.removeItem(CLEAR_KEY);
          setClearFailed(false);
        } else if (isWatchOff()) setClearFailed(true);
      }),
    [watch],
  );

  const check = useCallback(() => {
    // Without a plan the watch is not filled, so a mark left by a delete is acted on too
    const noPlan = latest.current.plans === undefined;
    if (native && (isWatchOff() || noPlan) && readWriteStorage.getItem(CLEAR_KEY) !== null) {
      void clearWatch();
    }
    // With the loop off the status only says whether a watch is paired
    if (native) {
      void settle(async () => ({
        ...(await WatchScheduler.status()),
        askReadBack: !isWatchOff() && (await askReadBack()),
      }));
    }
  }, [native, settle, clearWatch]);

  // The native side imports runs unless told the loop is off and Progress does not need them
  useEffect(() => {
    if (native && isWatchOff() && keepReading !== undefined) setReadBack(keepReading);
  }, [native, keepReading]);

  // Sync whenever the plans, the treadmill choice, the skipped sessions, the unit or the language
  // of the names change
  useEffect(() => check(), [check, plans, indoor, skip, unit, text.language]);

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') check();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [check]);

  return {
    state,
    clearFailed,
    askPermission: () =>
      settle(async () => {
        const status = unpaired.current
          ? await WatchScheduler.status()
          : await WatchScheduler.requestAuthorization();
        await readBack(async () => {
          await RunImport.requestAuthorization();
          await RunImport.setEnabled({ enabled: true });
        });
        return { ...status, askReadBack: false };
      }),
    notNow: () => {
      readWriteStorage.setItem(OFF_KEY, '1');
      setReadBack(keepReading === true);
      showOff();
    },
    turnOff: () => {
      readWriteStorage.setItem(OFF_KEY, '1');
      readWriteStorage.setItem(CLEAR_KEY, '1');
      setReadBack(keepReading === true);
      showOff();
      void clearWatch();
    },
    turnOn: () => {
      readWriteStorage.removeItem(OFF_KEY);
      readWriteStorage.removeItem(CLEAR_KEY);
      setClearFailed(false);
      setReadBack(true);
      setState({ kind: 'idle' });
      check();
    },
  };
}
