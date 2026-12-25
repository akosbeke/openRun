import { addDays } from '../dates';
import type { DistanceUnit, IsoDate } from '@plansays/engine';
import { intervalsWords } from '@plansays/text';
import type { Text } from '@plansays/text';
import { intervalsChanges, intervalsRuns } from '@plansays/training';
import type { ChainState, IntervalsWorkout } from '@plansays/training';
import { createNewestQueue } from '../newestQueue';
import type { PlanStorage } from '../planStore';
import { errorName } from '../wipe/launch';
import type { AccessStore } from './access';
import { IntervalsError } from './client';
import type { Access, IntervalsClient } from './client';

export const CONNECTION_KEY = 'openrun.intervals';
// Set while the app's workouts still have to be removed after disconnecting or a delete
export const REMOVE_KEY = 'openrun.intervals.removePending';

// Well past the last day that is sent, as a runner can have moved a workout there
const LOOK_AHEAD_DAYS = 365;

// name: the athlete's. settings: whether the app may set the threshold pace
export type Connection = { readonly name: string; readonly settings: boolean };

// watch: whether intervals.icu passes the workouts on to Garmin or COROS. none: neither is connected
// there. unknown: it doesn't say
export type WatchLink = 'on' | 'uploadOff' | 'none' | 'unknown';
export type SyncResult =
  | {
      readonly kind: 'on';
      readonly sent: number;
      readonly refused: number; // by the watch service, or not to be sent at all
      readonly watch: WatchLink;
      readonly noThreshold: boolean; // the paces may not reach the watch
    }
  // unreadable: nothing was sent, as the training can't be read
  | { readonly kind: 'ended' | 'offline' | 'failed' | 'unreadable' };
// left: the access had ended, so the workouts are still there
export type RemoveResult = 'removed' | 'left' | 'offline' | 'failed';

export type Wanted = {
  readonly workouts: readonly IntervalsWorkout[];
  readonly unsendable: number;
  readonly thresholdMps?: number;
};

// indoor: the sessions to run on a treadmill. waiting: those done on one that wait for their speeds
export function wantedWorkouts(
  chain: ChainState | undefined,
  today: IsoDate,
  indoor: readonly string[],
  waiting: readonly string[],
  unit: DistanceUnit,
  text: Text,
): Wanted {
  if (chain === undefined) return { workouts: [], unsendable: 0 };
  let unsendable = 0;
  const workouts = intervalsRuns(chain, today).flatMap(({ externalId, run, done: logged }) => {
    const done = logged || waiting.includes(run.id);
    if (done && run.date > today) return [];
    const words = intervalsWords(
      run,
      indoor.includes(run.id) ? 'treadmill' : 'outdoor',
      unit,
      text,
    );
    if (words === undefined) {
      unsendable++;
      return [];
    }
    return [{ externalId, date: run.date, done, ...words }];
  });
  const threshold = chain.current.plan.profile.paces?.threshold;
  return {
    workouts,
    unsendable,
    ...(threshold !== undefined && { thresholdMps: 1000 / threshold }),
  };
}

const reasonOf = (e: unknown): 'ended' | 'offline' | 'failed' => {
  if (e instanceof IntervalsError && e.reason !== 'forbidden') return e.reason;
  return 'failed';
};

// Undefined when the access does not reach that far
async function ifAllowed<T>(task: Promise<T>): Promise<T | undefined> {
  try {
    return await task;
  } catch (e) {
    if (e instanceof IntervalsError && (e.reason === 'forbidden' || e.reason === 'failed')) {
      return undefined;
    }
    throw e;
  }
}

type Known<K extends 'athlete' | 'connections'> =
  Awaited<ReturnType<IntervalsClient[K]>> | undefined;

function watchLink(connected: Known<'connections'>, athlete: Known<'athlete'>): WatchLink {
  if (connected === undefined) return 'unknown';
  const services = (['garmin', 'coros'] as const).filter((s) => connected[s]);
  if (services.length === 0) return 'none';
  if (athlete === undefined) return 'unknown';
  return services.some((s) => athlete.uploads[s]) ? 'on' : 'uploadOff';
}

// Removes the app's workouts from today on, and ends the access
export async function removeWorkouts(client: IntervalsClient, today: IsoDate): Promise<void> {
  const found = await client.events(today, addDays(today, LOOK_AHEAD_DAYS));
  for (const id of intervalsChanges([], found, today).remove) await client.remove(id);
  await client.disconnect();
}

function readConnection(storage: Pick<PlanStorage, 'getItem'>): Connection | undefined {
  const stored = storage.getItem(CONNECTION_KEY);
  if (stored === null) return undefined;
  type Read = Partial<Record<keyof Connection, unknown>> | null;
  let read: Read | undefined;
  try {
    read = JSON.parse(stored) as Read;
  } catch (e) {
    // Damaged, it still says that the runner connected
    if (!(e instanceof SyntaxError)) throw e;
  }
  return {
    name: typeof read?.name === 'string' ? read.name : '',
    settings: read?.settings === true,
  };
}

type Deps = {
  client: (access: Access) => IntervalsClient;
  access: AccessStore;
  storage: Pick<PlanStorage, 'getItem' | 'setItem'> & { removeItem(key: string): boolean };
  // Read when an update starts, so it sends the newest; undefined: the training can't be read, and a
  // list without it would remove the runner's workouts
  wanted: () => Wanted | undefined;
  today: () => IsoDate;
};

export function createIntervalsSync({ client, access, storage, wanted, today }: Deps) {
  const enqueue = createNewestQueue();
  let connection = readConnection(storage);
  let removalPending = storage.getItem(REMOVE_KEY) !== null;
  // The workouts a watch service refused that were sent again since the launch
  const retried = new Set<number>();

  async function send(c: Connection): Promise<SyncResult | undefined> {
    const isCurrent = () => connection === c;
    const plan = wanted();
    if (plan === undefined) return { kind: 'unreadable' };
    const held = await access.read();
    if (held === undefined) return { kind: 'ended' };
    const api = client(held);
    const day = today();
    const [athlete, connected, found] = await Promise.all([
      ifAllowed(api.athlete()),
      ifAllowed(api.connections()),
      api.events(day, addDays(day, LOOK_AHEAD_DAYS)),
    ]);

    // First, as the paces of a workout sent without it may not reach the watch
    let noThreshold =
      athlete !== undefined &&
      athlete.thresholdMps === undefined &&
      plan.thresholdMps !== undefined;
    if (noThreshold && c.settings && plan.thresholdMps !== undefined) {
      if (!isCurrent()) return undefined;
      const set = await ifAllowed(api.setThreshold(plan.thresholdMps).then(() => true));
      noThreshold = set !== true;
    }

    const { add, change, remove } = intervalsChanges(plan.workouts, found, day);
    const stale = new Set([...change.map(({ id }) => id), ...remove]);
    const refused = found.filter(
      (e) => e.refused && !stale.has(e.id) && plan.workouts.some((w) => isSent(w, e.externalId)),
    );
    const again = refused.flatMap((e) => {
      const workout = plan.workouts.find((w) => isSent(w, e.externalId));
      return workout === undefined || retried.has(e.id) ? [] : [{ id: e.id, workout }];
    });
    const writes = [
      ...remove.map((id) => () => api.remove(id)),
      ...change.map(
        ({ id, workout }) =>
          () =>
            api.change(id, workout),
      ),
      ...add.map((workout) => () => api.add(workout)),
      ...again.map(({ id, workout }) => () => {
        retried.add(id);
        return api.change(id, workout);
      }),
    ];
    for (const write of writes) {
      // Disconnected meanwhile
      if (!isCurrent()) return undefined;
      await write();
    }
    const count = plan.workouts.filter((w) => !w.done).length;
    return {
      kind: 'on',
      sent: count - refused.length,
      refused: refused.length + plan.unsendable,
      watch: watchLink(connected, athlete),
      noThreshold,
    };
  }

  async function runUpdate(): Promise<SyncResult | undefined> {
    const c = connection;
    if (c === undefined) return undefined;
    let result: SyncResult | undefined;
    try {
      result = await send(c);
    } catch (e) {
      const kind = reasonOf(e);
      if (kind === 'failed') console.error(`Could not update intervals.icu: ${errorName(e)}`);
      result = { kind };
    }
    return connection === c ? result : undefined;
  }

  async function runRemove(): Promise<RemoveResult | undefined> {
    if (connection !== undefined || !removalPending) return undefined;
    let result: RemoveResult = 'removed';
    try {
      const held = await access.read();
      if (held === undefined) result = 'left';
      else {
        try {
          await removeWorkouts(client(held), today());
        } catch (e) {
          if (reasonOf(e) !== 'ended') throw e;
          result = 'left';
        }
      }
      // Connected again meanwhile: the access is the new one's
      if (connection !== undefined) return undefined;
      // Also one that is damaged
      await access.delete();
    } catch (e) {
      const reason = reasonOf(e);
      if (reason !== 'offline') {
        console.error(`Could not remove the workouts from intervals.icu: ${errorName(e)}`);
      }
      return reason === 'offline' ? 'offline' : 'failed';
    }
    removalPending = false;
    storage.removeItem(REMOVE_KEY);
    return result;
  }

  return {
    connection: () => connection,
    isRemovalPending: () => removalPending,
    // Resolves to undefined when not connected, or when a newer request or choice took its place
    update: () => enqueue(runUpdate),
    remove: () => enqueue(runRemove),
    // After the access is saved. Returns whether it was kept: when not, nothing is connected
    connected(c: Connection): boolean {
      if (!storage.setItem(CONNECTION_KEY, JSON.stringify(c))) {
        storage.removeItem(CONNECTION_KEY);
        return false;
      }
      storage.removeItem(REMOVE_KEY);
      removalPending = false;
      retried.clear();
      connection = c;
      return true;
    },
    // The workouts are still to be removed. The mark first: a stop between the two must not forget
    // them. Returns whether it was kept: when not, it is connected again at the next launch
    disconnect(): boolean {
      connection = undefined;
      removalPending = true;
      const marked = storage.setItem(REMOVE_KEY, '1');
      return storage.removeItem(CONNECTION_KEY) && marked;
    },
  };
}

const isSent = (w: IntervalsWorkout, externalId: string | undefined): boolean =>
  !w.done && w.externalId === externalId;
