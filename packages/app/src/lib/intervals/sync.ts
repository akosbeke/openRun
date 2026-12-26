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

export const CONNECTION_KEY = 'plansays.intervals';
// Set while the app's workouts or its access still have to be removed after disconnecting or a delete
export const REMOVE_KEY = 'plansays.intervals.removePending';
// What it says. runs: the workouts, then the access. unsure: the same, but there may never have been a
// connection. access: only the access is left. The athlete's id follows, when it is known
type Removal = 'runs' | 'unsure' | 'access';

// Well past the last day that is sent, as a runner can have moved a workout there
const LOOK_AHEAD_DAYS = 365;
// After too many requests. One of the limits counts the last 15 minutes
const PAUSE_MS = 15 * 60_000;

// name and id: the athlete's. settings: whether the app may set the threshold pace
export type Connection = {
  readonly name: string;
  readonly settings: boolean;
  readonly id?: string;
};

// watch: whether intervals.icu passes the workouts on to a watch service. none: none is connected
// there. unknown: it doesn't say
export type WatchLink = 'on' | 'uploadOff' | 'none' | 'unknown';
export type SyncResult =
  | {
      readonly kind: 'on';
      readonly sent: number;
      readonly refused: number; // by the watch service
      readonly unsent: number; // not taken by intervals.icu, or not possible to send
      readonly wrote: boolean; // so the watch service has yet to take or refuse them
      readonly watch: WatchLink;
      readonly noThreshold: boolean; // the paces may not reach the watch
    }
  // unreadable: nothing was sent, as the training can't be read. failed: also when an outdated workout
  // could not be removed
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

// Undefined when the access does not reach that far, or the answer makes no sense
async function ifAllowed<T>(what: string, task: Promise<T>): Promise<T | undefined> {
  try {
    return await task;
  } catch (e) {
    if (!(e instanceof IntervalsError)) throw e;
    if (e.reason === 'failed') console.warn(`intervals.icu gave no usable answer: ${what}`);
    else if (e.reason !== 'forbidden') throw e;
    return undefined;
  }
}

// Returns whether intervals.icu took it
async function attempt(write: () => Promise<void>): Promise<boolean> {
  try {
    await write();
    return true;
  } catch (e) {
    if (!(e instanceof IntervalsError) || e.reason !== 'failed') throw e;
    console.error('intervals.icu refused a change to its workouts');
    return false;
  }
}

// All at once. When that is refused one by one, so that one workout doesn't hold up the others.
// Returns how many were refused; it stops when goOn says so
async function writeAll<T>(
  items: readonly T[],
  write: (items: readonly T[]) => Promise<void>,
  goOn: () => boolean = () => true,
): Promise<number> {
  if (items.length === 0 || (await attempt(() => write(items)))) return 0;
  if (items.length === 1) return 1;
  let refused = 0;
  for (const item of items) {
    if (goOn() && !(await attempt(() => write([item])))) refused++;
  }
  return refused;
}

type Known<K extends 'athlete' | 'connections'> =
  Awaited<ReturnType<IntervalsClient[K]>> | undefined;

const SERVICES = ['garmin', 'coros', 'suunto'] as const;

function watchLink(connected: Known<'connections'>, athlete: Known<'athlete'>): WatchLink {
  if (connected === undefined) return 'unknown';
  const services = SERVICES.filter((s) => connected[s]);
  if (services.length === 0) {
    return SERVICES.every((s) => connected[s] === false) ? 'none' : 'unknown';
  }
  if (athlete === undefined) return 'unknown';
  if (services.some((s) => athlete.uploads[s])) return 'on';
  return services.every((s) => athlete.uploads[s] === false) ? 'uploadOff' : 'unknown';
}

// Removes the app's workouts from today on
async function removeWorkouts(client: IntervalsClient, today: IsoDate): Promise<void> {
  const found = await client.events(today, addDays(today, LOOK_AHEAD_DAYS));
  const refused = await writeAll(intervalsChanges([], found, today).remove, client.remove);
  if (refused > 0) throw new IntervalsError('failed');
}

type Account = { readonly id: string | undefined };

function readRemoval(
  storage: Pick<PlanStorage, 'getItem'>,
): ({ readonly stage: Removal } & Account) | undefined {
  const stored = storage.getItem(REMOVE_KEY);
  if (stored === null) return undefined;
  const [stage, id] = stored.split(' ');
  return { stage: stage === 'unsure' || stage === 'access' ? stage : 'runs', id };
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
    ...(typeof read?.id === 'string' && { id: read.id }),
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
  now: () => number;
};

export function createIntervalsSync({ client, access, storage, wanted, today, now }: Deps) {
  const enqueue = createNewestQueue();
  let connection = readConnection(storage);
  const noted = readRemoval(storage);
  let removal = noted?.stage;
  // The account that may still have workouts of a connection before
  let left: Account | undefined =
    noted === undefined || noted.stage === 'access' ? undefined : noted;
  // Whether workouts were sent since the last update that could tell
  let wrote = false;
  let kept = true; // whether the last choice could be stored
  // The workouts a watch service refused that were sent again since the launch
  const retried = new Set<number>();
  let pausedUntil = 0;
  const isPaused = () => now() < pausedUntil;

  function reasonOf(e: unknown): 'ended' | 'offline' | 'failed' {
    if (!(e instanceof IntervalsError) || e.reason === 'forbidden') return 'failed';
    if (e.reason !== 'busy') return e.reason;
    pausedUntil = now() + PAUSE_MS;
    return 'offline';
  }

  async function send(c: Connection): Promise<SyncResult | undefined> {
    const isCurrent = () => connection === c;
    const plan = wanted();
    if (plan === undefined) return { kind: 'unreadable' };
    const held = await access.read();
    if (held === undefined) return { kind: 'ended' };
    const api = client(held);
    const day = today();
    const [athlete, connected, found] = await Promise.all([
      ifAllowed('athlete', api.athlete()),
      ifAllowed('connections', api.connections()),
      api.events(day, addDays(day, LOOK_AHEAD_DAYS)),
    ]);

    // First, as the paces of a workout sent without it may not reach the watch
    const missing = athlete?.thresholdMps === 'none' ? plan.thresholdMps : undefined;
    let noThreshold = missing !== undefined;
    if (missing !== undefined && c.settings) {
      if (!isCurrent()) return undefined;
      const set = await ifAllowed(
        'threshold',
        api.setThreshold(missing).then(() => true),
      );
      noThreshold = set !== true;
    }

    const { add, change, remove } = intervalsChanges(plan.workouts, found, day);
    const stale = new Set([...change.map(({ id }) => id), ...remove]);
    const toRun = plan.workouts.filter((w) => !w.done);
    const refused = found.flatMap((e) => {
      if (!e.refused || stale.has(e.id)) return [];
      const workout = toRun.find((w) => w.externalId === e.externalId);
      return workout === undefined ? [] : [{ id: e.id, workout }];
    });
    const again = refused.filter(({ id }) => !retried.has(id));
    const toSave = [
      ...change.map(({ workout }) => workout),
      ...add,
      ...again.map((r) => r.workout),
    ];
    // Not current: disconnected meanwhile
    if (!isCurrent()) return undefined;
    const outdated = await writeAll(remove, api.remove, isCurrent);
    if (!isCurrent()) return undefined;
    for (const { id } of again) retried.add(id);
    const failed = await writeAll(toSave, api.save, isCurrent);
    if (toSave.length > failed) wrote = true;
    if (outdated > 0) return { kind: 'failed' };
    // The ones sent again count as sent until the next check
    const stillRefused = refused.length - again.length;
    const result: SyncResult = {
      kind: 'on',
      sent: toRun.length - stillRefused - failed,
      refused: stillRefused,
      unsent: plan.unsendable + failed,
      wrote,
      watch: watchLink(connected, athlete),
      noThreshold,
    };
    wrote = false;
    return result;
  }

  async function runUpdate(): Promise<SyncResult | undefined> {
    const c = connection;
    if (c === undefined) return undefined;
    if (isPaused()) return { kind: 'offline' };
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

  function note(next: Removal | undefined): boolean {
    removal = next;
    if (next === undefined) return storage.removeItem(REMOVE_KEY);
    return storage.setItem(REMOVE_KEY, left?.id === undefined ? next : `${next} ${left.id}`);
  }

  // Ends the access and forgets it. Tried again later without a word, as the workouts are gone
  async function endHeld(held: Access | undefined): Promise<void> {
    try {
      if (held !== undefined) await client(held).disconnect();
    } catch (e) {
      const reason = reasonOf(e);
      if (reason === 'offline') return;
      if (reason === 'failed') console.warn(`Could not end the access: ${errorName(e)}`);
    }
    // Connected again meanwhile: the access is the new one's
    if (connection !== undefined) return;
    try {
      // Also one that is damaged
      await access.delete();
      note(undefined);
    } catch (e) {
      console.error(`Could not delete the access to intervals.icu: ${errorName(e)}`);
    }
  }

  async function runRemove(): Promise<RemoveResult | undefined> {
    if (connection !== undefined || removal === undefined) return undefined;
    if (isPaused()) return 'offline';
    let result: RemoveResult = 'removed';
    let held: Access | undefined;
    try {
      held = await access.read();
      if (removal !== 'access') {
        if (held !== undefined) await removeWorkouts(client(held), today());
        else if (removal === 'runs') result = 'left';
      }
    } catch (e) {
      const reason = reasonOf(e);
      if (reason === 'failed') {
        console.error(`Could not remove the workouts from intervals.icu: ${errorName(e)}`);
      }
      if (reason !== 'ended') return reason;
      result = 'left';
      held = undefined;
    }
    if (connection !== undefined) return undefined;
    if (result === 'removed') left = undefined;
    // First, so that a stop or a lost answer from here on does not count the workouts as left
    note('access');
    await endHeld(held);
    return result;
  }

  return {
    connection: () => connection,
    isRemovalPending: () => removal !== undefined,
    // Whether workouts still have to be removed
    areRunsLeft: () => removal === 'runs' || removal === 'unsure',
    // Resolves to undefined when not connected, or when a newer request or choice took its place
    update: () => enqueue(runUpdate),
    remove: () => enqueue(runRemove),
    // After the access is saved. notKept: it could not be stored, and nothing is connected. runsLeft:
    // another account may still have workouts; those in this one the next update finds
    connected(c: Connection): 'kept' | 'notKept' | 'runsLeft' {
      const before = connection ?? left;
      if (!storage.setItem(CONNECTION_KEY, JSON.stringify(c))) {
        storage.removeItem(CONNECTION_KEY);
        connection = undefined;
        return 'notKept';
      }
      note(undefined);
      kept = true;
      wrote = false;
      left = undefined;
      retried.clear();
      connection = c;
      const isSame = before === undefined || (before.id !== undefined && before.id === c.id);
      return isSame ? 'kept' : 'runsLeft';
    },
    // The workouts are still to be removed. The mark first: a stop between the two must not forget
    // them. Returns whether it was kept: when not, it is connected again at the next launch
    disconnect(): boolean {
      if (connection !== undefined) left = { id: connection.id };
      connection = undefined;
      const marked = note('runs');
      return (kept = storage.removeItem(CONNECTION_KEY) && marked);
    },
    // Stores a disconnect again that could not be kept. Returns whether it is now
    keepOff(): boolean {
      if (!kept) {
        const marked = note(removal);
        kept = storage.removeItem(CONNECTION_KEY) && marked;
      }
      return kept;
    },
  };
}
