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
import { INTERVALS_CLIENT_ID, connectIntervals } from './connect';
import type { IntervalsConnectResult } from './connect';
import { createIntervalsSync, wantedWorkouts } from './sync';
import type { Connection, RemoveResult, SyncResult } from './sync';

export type GarminState = { readonly kind: 'off' | 'updating' } | SyncResult;

export type GarminSync = {
  // Whether this build can connect, or is connected
  available: boolean;
  // Whether it can sign in; a developer's key works without
  canSignIn: boolean;
  name: string | undefined; // the athlete's, while connected
  state: GarminState;
  // How removing the workouts after disconnecting stands; undefined when done
  removal: 'pending' | Exclude<RemoveResult, 'removed'> | undefined;
  connecting: boolean;
  problem: GarminConnectProblem | undefined; // of the last connect
  connect(): Promise<void>;
  // Only in a developer's build
  useKey(key: string): Promise<void>;
  disconnect(): void;
};

// Today says it in these: only the runner can do something about them
export const isGarminStopped = (state: GarminState): boolean =>
  state.kind === 'ended' ||
  (state.kind === 'on' &&
    (state.watch === 'uploadOff' || state.watch === 'none' || state.refused > 0));

// Keeps the planned runs at intervals.icu in step with the plan while connected. indoor: the sessions to
// run on a treadmill; waiting: those done on one that wait for their speeds
export function useIntervalsSync(
  doc: Pick<TrainingDocument, 'chain'> | UnreadTraining,
  indoor: readonly string[],
  waiting: readonly string[],
  unit: DistanceUnit,
  clientId: string | undefined = INTERVALS_CLIENT_ID,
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
    onIPhone && sync.isRemovalPending() ? 'pending' : undefined,
  );
  const [connecting, setConnecting] = useState(false);
  const [problem, setProblem] = useState<GarminConnectProblem>();
  // While a new access is on its way, nothing may remove with the old one and then delete the new
  const busy = useRef(false);

  const update = useCallback(async () => {
    const result = await sync.update();
    if (result !== undefined) setState(result);
  }, [sync]);

  const remove = useCallback(async () => {
    const result = await sync.remove();
    if (result !== undefined) setRemoval(result === 'removed' ? undefined : result);
  }, [sync]);

  const check = useCallback(() => {
    // A delete is under way: the next launch removes the workouts
    if (!onIPhone || busy.current || storageHeld()) return;
    if (sync.connection() !== undefined) void update();
    else if (sync.isRemovalPending()) void remove();
  }, [onIPhone, sync, update, remove]);

  // Also when nothing changed: the runner can have changed a workout there
  useEffect(() => check(), [check, chain, indoor, waiting, unit, text]);

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') check();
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
      const connected = async (next: Connection): Promise<void> => {
        if (!sync.connected(next)) {
          await access.delete();
          return setProblem('notSaved');
        }
        setConnection(next);
        setRemoval(undefined);
        setState({ kind: 'updating' });
      };
      try {
        // With the access that made them; when that fails, a connect to the same account finds them
        if (sync.isRemovalPending()) await sync.remove();
        const result = await ask();
        if (result.kind === 'connected') await connected(result.connection);
        else if (result.kind === 'failed') setProblem(result.problem);
      } catch (e) {
        console.error('Could not connect intervals.icu', errorName(e));
        setProblem('noSignIn');
      } finally {
        busy.current = false;
        setConnecting(false);
      }
      check();
    },
    [onIPhone, sync, access, check],
  );

  return {
    available:
      onIPhone && (clientId !== undefined || connection !== undefined || __INTERVALS_KEY__),
    canSignIn: clientId !== undefined,
    name: connection?.name,
    state,
    removal,
    connecting,
    problem,
    connect: async () => {
      if (clientId === undefined) return;
      await connectWith(() =>
        connectIntervals({
          clientId,
          plugin: ServerConnect,
          access,
          newId: () => crypto.randomUUID(),
        }),
      );
    },
    useKey: (key) =>
      connectWith(async () => {
        await access.save({ kind: 'key', value: key });
        return { kind: 'connected', connection: { name: '', settings: true } };
      }),
    disconnect() {
      if (!onIPhone || busy.current) return;
      sync.disconnect();
      setConnection(undefined);
      setProblem(undefined);
      setState({ kind: 'off' });
      setRemoval('pending');
      void remove();
    },
  };
}
