import { useCallback, useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import type { DistanceUnit } from '@plansays/engine';
import type { GarminConnectProblem } from '@plansays/text';
import type { TrainingDocument } from '@plansays/training';
import type { UnreadTraining } from '../calendar/useCalendarSync';
import { localToday } from '../dates';
import { readWriteStorage, storageHeld } from '../storage';
import { ServerConnect } from '../sync/serverConnect';
import { useText } from '../text';
import { errorName } from '../wipe/launch';
import { accessStore } from './access';
import { intervalsClient } from './client';
import { INTERVALS_CLIENT_ID, connectIntervals, endAccess } from './connect';
import type { IntervalsConnectResult } from './connect';
import { createIntervalsSync, wantedWorkouts } from './sync';
import type { RemoveResult, SyncResult } from './sync';

// Garmin takes or refuses a workout about 15 s after it was sent
const SETTLE_MS = 30_000;
// In a row, so that a workout that never looks as it was sent can't keep the app sending
const MOST_LOOKS = 2;
// All runners of the app share the requests intervals.icu allows it in a day
const FRESH_MS = 60 * 60_000;

// checking: sent just now, so the watch service can still refuse
export type GarminState =
  | { readonly kind: 'off' | 'updating' }
  | (Extract<SyncResult, { kind: 'on' }> & { readonly checking: boolean })
  | Exclude<SyncResult, { kind: 'on' }>;

export type GarminSync = {
  available: boolean; // only on the iPhone
  name: string | undefined; // the athlete's, while connected
  state: GarminState;
  // How removing the workouts after disconnecting stands; undefined when done. notKept: the disconnect
  // could not be stored. While connected: those of the connection before
  removal: 'pending' | 'notKept' | Exclude<RemoveResult, 'removed'> | undefined;
  connecting: boolean;
  problem: GarminConnectProblem | undefined; // of the last connect
  // Also when all was fine a moment ago
  check(): void;
  connect(): Promise<void>;
  // Only in a developer's build
  useKey(key: string): Promise<void>;
  disconnect(): void;
};

// Today says it in these. Not without a connection, which comes back by itself, or with nothing to send
export function isGarminStopped(state: GarminState): boolean {
  if (state.kind !== 'on') return state.kind === 'ended' || state.kind === 'failed';
  const { sent, refused, unsent, watch } = state;
  if (refused + unsent > 0) return true;
  return sent > 0 && (watch === 'uploadOff' || watch === 'none');
}

// Keeps the planned runs at intervals.icu in step with the plan while connected. indoor: the sessions to
// run on a treadmill; waiting: those done on one that wait for their speeds
export function useIntervalsSync(
  doc: Pick<TrainingDocument, 'chain'> | UnreadTraining,
  indoor: readonly string[],
  waiting: readonly string[],
  unit: DistanceUnit,
): GarminSync {
  const onIPhone = Capacitor.getPlatform() === 'ios';
  const text = useText();
  // unread: nothing is sent then
  const chain = typeof doc === 'string' ? ('unread' as const) : doc.chain;
  const latest = useRef({ chain, indoor, waiting, unit, text });
  latest.current = { chain, indoor, waiting, unit, text };
  const [access] = useState(() => accessStore());
  const [sync] = useState(() =>
    createIntervalsSync({
      client: intervalsClient,
      access,
      storage: readWriteStorage,
      today: () => localToday(new Date()),
      now: () => Date.now(),
      wanted: () => {
        const { chain, indoor, waiting, unit, text } = latest.current;
        if (chain === 'unread') return undefined;
        return wantedWorkouts(chain, localToday(new Date()), indoor, waiting, unit, text);
      },
    }),
  );
  const [connection, setConnection] = useState(() => (onIPhone ? sync.connection() : undefined));
  const [state, setState] = useState<GarminState>({ kind: connection ? 'updating' : 'off' });
  const [removal, setRemoval] = useState<GarminSync['removal']>(() =>
    onIPhone && sync.areRunsLeft() ? 'pending' : undefined,
  );
  const [connecting, setConnecting] = useState(false);
  const [problem, setProblem] = useState<GarminConnectProblem>();
  // While a new access is on its way, nothing may remove with the old one and then delete the new
  const busy = useRef(false);
  const wroteAt = useRef<number>(undefined);
  const newest = useRef(0); // the number of the last update
  const fineAt = useRef<Date>(undefined); // when the last update found nothing wrong

  const look = useRef<ReturnType<typeof setTimeout>>(undefined);

  const update = useCallback(
    async (looksLeft = MOST_LOOKS) => {
      clearTimeout(look.current);
      const mine = ++newest.current;
      fineAt.current = undefined;
      const result = await sync.update();
      if (result?.kind === 'on' && result.wrote) wroteAt.current = Date.now();
      // An older one says nothing of what the newer one sends
      if (result === undefined || mine !== newest.current) return;
      if (result.kind !== 'on') return setState(result);
      const sentAt = wroteAt.current;
      const isFresh = sentAt !== undefined && Date.now() - sentAt < SETTLE_MS;
      const checking = isFresh && looksLeft > 0;
      // Out of looks, so nobody has seen whether the last ones were taken
      const watch = isFresh && !checking && result.watch === 'on' ? 'unknown' : result.watch;
      const next = { ...result, watch, checking };
      setState(next);
      // What is wrong may be put right at intervals.icu, so that is looked at each time
      const isFine = !checking && watch === 'on' && !result.noThreshold && !isGarminStopped(next);
      if (isFine) fineAt.current = new Date();
      clearTimeout(look.current);
      if (checking) {
        look.current = setTimeout(() => {
          if (!busy.current && !storageHeld()) void update(looksLeft - 1);
        }, SETTLE_MS);
      }
    },
    [sync],
  );
  useEffect(() => () => clearTimeout(look.current), []);

  const remove = useCallback(async () => {
    const result = await sync.remove();
    if (result === undefined) return;
    // Not kept, it would connect again, which matters more
    if (!sync.keepOff()) setRemoval('notKept');
    else setRemoval(result === 'removed' ? undefined : result);
  }, [sync]);

  const check = useCallback(
    (changed: boolean) => {
      // A delete is under way: the next launch removes the workouts
      if (!onIPhone || busy.current || storageHeld()) return;
      if (sync.connection() !== undefined) {
        if (changed) setState({ kind: 'updating' });
        return void update();
      }
      if (sync.keepOff()) setRemoval((was) => (was === 'notKept' ? undefined : was));
      if (sync.isRemovalPending()) void remove();
    },
    [onIPhone, sync, update, remove],
  );

  // Also when nothing changed: the runner can have changed a workout there
  useEffect(() => check(true), [check, chain, indoor, waiting, unit, text]);

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      const now = new Date();
      const fine = fineAt.current;
      const age = fine === undefined ? Infinity : now.getTime() - fine.getTime();
      const isFresh = age >= 0 && age < FRESH_MS;
      // On a new day the runs of one more day are sent
      if (isFresh && fine && localToday(fine) === localToday(now)) return;
      check(false);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [check]);

  // One at a time. ask: gets an access and keeps it in the Keychain
  const connectWith = useCallback(
    async (ask: () => Promise<IntervalsConnectResult>) => {
      if (!onIPhone || busy.current) return;
      busy.current = true;
      setConnecting(true);
      setProblem(undefined);
      try {
        // With the access that made them, which the new one replaces
        if (sync.isRemovalPending()) await remove();
        const result = await ask();
        if (result.kind === 'failed') setProblem(result.problem);
        else if (result.kind === 'connected') {
          const next = result.connection;
          const held = await access.read();
          const connected = sync.connected(next);
          if (connected !== 'notKept') {
            setConnection(next);
            setRemoval(connected === 'runsLeft' ? 'left' : undefined);
            setState({ kind: 'updating' });
          } else {
            setConnection(undefined);
            setState({ kind: 'off' });
            setProblem('notSaved');
            if (held !== undefined) await endAccess(intervalsClient(held));
            await access.delete();
          }
        }
      } catch (e) {
        console.error('Could not connect intervals.icu', errorName(e));
        setProblem((was) => was ?? 'noSignIn');
      } finally {
        busy.current = false;
        setConnecting(false);
      }
      check(false);
    },
    [onIPhone, sync, access, check, remove],
  );

  return {
    available: onIPhone,
    name: connection?.name,
    state,
    removal,
    connecting,
    problem,
    check: useCallback(() => check(false), [check]),
    connect: async () => {
      await connectWith(() =>
        connectIntervals({
          clientId: INTERVALS_CLIENT_ID,
          plugin: ServerConnect,
          access,
          newId: () => crypto.randomUUID(),
        }),
      );
    },
    useKey: (key) =>
      connectWith(async () => {
        await access.save({ kind: 'key', value: key });
        return { kind: 'connected', connection: { name: '', settings: true, id: 'key' } };
      }),
    disconnect() {
      if (!onIPhone || busy.current) return;
      clearTimeout(look.current);
      wroteAt.current = undefined;
      fineAt.current = undefined;
      sync.disconnect();
      setConnection(undefined);
      setProblem(undefined);
      setState({ kind: 'off' });
      setRemoval('pending');
      void remove();
    },
  };
}
