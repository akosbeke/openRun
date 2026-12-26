import type { RunSession } from '@plansays/engine';
import { textFor } from '@plansays/text';
import { newChainState, intervalsRuns } from '@plansays/training';
import type { IntervalsWorkout } from '@plansays/training';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fixturePlans } from '../../test/plans';
import { IntervalsError } from './client';
import type { Access, FoundEvent, IntervalsClient, IntervalsFailure } from './client';
import { CONNECTION_KEY, REMOVE_KEY, createIntervalsSync, wantedWorkouts } from './sync';
import type { Wanted } from './sync';

const TODAY = '2026-12-09';
const workout = (n: number, over: Partial<IntervalsWorkout> = {}): IntervalsWorkout => ({
  externalId: `plansays:c/${n}`,
  date: `2026-12-1${n}`,
  name: 'Easy run',
  description: 'Easy.\n\n- Run 8km',
  done: false,
  ...over,
});
const eventOf = (id: number, w: IntervalsWorkout, over: Partial<FoundEvent> = {}): FoundEvent => ({
  id,
  externalId: w.externalId,
  date: w.date,
  name: w.name,
  description: w.description,
  type: 'Run',
  refused: false,
  ...over,
});
const own: FoundEvent = { id: 99, date: '2026-12-11', name: 'Yoga', refused: false };
const ALL_ON = { garmin: true, coros: true, suunto: true };

type Call = keyof IntervalsClient;

function setUp({
  stored = { [CONNECTION_KEY]: JSON.stringify({ name: 'Akos', settings: true }) },
  held = { kind: 'token', value: 'secret' } as Access | undefined,
  wanted = { workouts: [workout(1), workout(2)], unsendable: 0, thresholdMps: 3.7 } as
    Wanted | undefined,
  found = [own],
  threshold = 3.5,
  uploads = ALL_ON,
  connected = { garmin: true, coros: false, suunto: false },
  setItem = true,
  removeItem = () => true,
}: {
  stored?: Record<string, string>;
  held?: Access | undefined;
  wanted?: Wanted | undefined;
  found?: FoundEvent[];
  threshold?: number | null;
  uploads?: typeof ALL_ON;
  connected?: typeof ALL_ON;
  setItem?: boolean;
  removeItem?: () => boolean;
} = {}) {
  const values = new Map(Object.entries(stored));
  const calls: string[] = [];
  const failing = new Map<string, IntervalsFailure>(); // a call, or a call on one workout
  let during: ((call: string) => void) | undefined;
  const did = async (call: Call, ...what: (string | number)[]) => {
    const said = [call, ...what].join(' ');
    if (!['events', 'athlete', 'connections'].includes(call)) calls.push(said);
    during?.(said);
    // One that is refused fails the whole request
    const reason = [call, said, ...what.map((w) => `${call} ${w}`)]
      .map((c) => failing.get(c))
      .find(Boolean);
    if (reason !== undefined) throw new IntervalsError(reason);
  };
  const client: IntervalsClient = {
    async events() {
      await did('events');
      return [...state.found];
    },
    save: (workouts) => did('save', ...workouts.map((w) => w.externalId)),
    remove: (ids) => did('remove', ...ids),
    async athlete() {
      await did('athlete');
      return { thresholdMps: threshold ?? 'none', uploads };
    },
    async connections() {
      await did('connections');
      return connected;
    },
    setThreshold: (mps) => did('setThreshold', mps),
    disconnect: () => did('disconnect'),
  };
  const state = { held, wanted, found, now: 0 };
  const sync = createIntervalsSync({
    client: () => client,
    access: {
      read: async () => state.held,
      async save(a) {
        state.held = a;
      },
      async delete() {
        calls.push('delete access');
        state.held = undefined;
      },
    },
    storage: {
      getItem: (key) => values.get(key) ?? null,
      setItem(key, value) {
        if (setItem) values.set(key, value);
        return setItem;
      },
      removeItem: (key) => removeItem() && (values.delete(key), true),
    },
    wanted: () => state.wanted,
    today: () => TODAY,
    now: () => state.now,
  });
  return {
    sync,
    calls,
    values,
    state,
    fail: (call: string, reason: IntervalsFailure) => failing.set(call, reason),
    works: () => failing.clear(),
    onCall: (listener: typeof during) => void (during = listener),
  };
}
const fine = {
  kind: 'on',
  sent: 2,
  refused: 0,
  unsent: 0,
  wrote: true,
  watch: 'on',
  noThreshold: false,
};

let error: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  expect(JSON.stringify(error.mock.calls)).not.toContain('secret');
  vi.restoreAllMocks();
});

describe('updating intervals.icu', () => {
  it('removes, changes and adds what differs, and leaves the rest', async () => {
    const { sync, calls } = setUp({
      found: [own, eventOf(1, workout(1), { name: 'Old' }), eventOf(3, workout(3))],
    });
    expect(await sync.update()).toEqual(fine);
    // In one request: Garmin can miss the last of several sent one by one
    expect(calls).toEqual(['remove 3', 'save plansays:c/1 plansays:c/2']);
  });

  it('writes nothing when all is there', async () => {
    const { sync, calls } = setUp({
      found: [own, eventOf(1, workout(1)), eventOf(2, workout(2))],
    });
    expect(await sync.update()).toEqual({ ...fine, wrote: false });
    expect(calls).toEqual([]);
  });

  it('does nothing without a connection', async () => {
    const { sync, calls } = setUp({ stored: {} });
    expect(await sync.update()).toBeUndefined();
    expect(calls).toEqual([]);
  });

  it('sends nothing when the training can’t be read', async () => {
    const s = setUp({ found: [eventOf(1, workout(1))] });
    s.state.wanted = undefined;
    expect(await s.sync.update()).toEqual({ kind: 'unreadable' });
    expect(s.calls).toEqual([]);
  });

  it('counts no finished run', async () => {
    const { sync } = setUp({
      wanted: { workouts: [workout(1, { done: true }), workout(2)], unsendable: 1 },
    });
    expect(await sync.update()).toMatchObject({ sent: 1, refused: 0, unsent: 1 });
  });

  describe('sets the threshold pace', () => {
    it('when there is none, before the workouts', async () => {
      const s = setUp();
      const none = setUp({ threshold: null });
      await s.sync.update();
      expect(s.calls.join()).not.toContain('setThreshold');
      expect(await none.sync.update()).toEqual(fine);
      expect(none.calls[0]).toBe('setThreshold 3.7');
    });

    it('not without the permission or when refused, and says so', async () => {
      const not = setUp({
        threshold: null,
        stored: { [CONNECTION_KEY]: JSON.stringify({ name: 'Akos', settings: false }) },
      });
      expect(await not.sync.update()).toEqual({ ...fine, noThreshold: true });
      expect(not.calls.join()).not.toContain('setThreshold');
      const refused = setUp({ threshold: null });
      refused.fail('setThreshold', 'forbidden');
      expect(await refused.sync.update()).toEqual({ ...fine, noThreshold: true });
    });

    it('not when it can’t be read, or when the plan has no paces', async () => {
      const unknown = setUp({ threshold: null });
      unknown.fail('athlete', 'forbidden');
      expect(await unknown.sync.update()).toEqual({ ...fine, watch: 'unknown' });
      expect(unknown.calls.join()).not.toContain('setThreshold');
      const noPaces = setUp({ threshold: null, wanted: { workouts: [], unsendable: 0 } });
      expect(await noPaces.sync.update()).toMatchObject({ noThreshold: false });
      expect(noPaces.calls).toEqual([]);
    });
  });

  it.each([
    ['none', [], ['garmin', 'coros', 'suunto']],
    ['uploadOff', ['garmin'], ['coros', 'suunto']],
    ['uploadOff', ['suunto'], ['garmin', 'coros']],
    ['on', ['coros'], ['coros']],
    ['on', ['suunto'], ['suunto']],
  ])('says that the way to the watch is %s: %j, passed on to %j', async (watch, linked, on) => {
    const only = (names: string[]) => ({
      garmin: names.includes('garmin'),
      coros: names.includes('coros'),
      suunto: names.includes('suunto'),
    });
    expect(await setUp({ connected: only(linked), uploads: only(on) }).sync.update()).toMatchObject(
      { watch },
    );
  });

  it('says that it can’t check the watch', async () => {
    const s = setUp();
    s.fail('connections', 'forbidden');
    expect(await s.sync.update()).toEqual({ ...fine, watch: 'unknown' });
  });

  it('sends a workout the watch refused once more, not at every check', async () => {
    const s = setUp({
      found: [eventOf(1, workout(1), { refused: true }), eventOf(2, workout(2))],
    });
    // Not known yet whether it is refused again
    expect(await s.sync.update()).toMatchObject({ sent: 2, refused: 0, wrote: true });
    expect(s.calls).toEqual(['save plansays:c/1']);
    expect(await s.sync.update()).toMatchObject({ sent: 1, refused: 1, wrote: false });
    expect(s.calls).toEqual(['save plansays:c/1']);
    s.state.found = [eventOf(1, workout(1)), eventOf(2, workout(2))];
    expect(await s.sync.update()).toMatchObject({ sent: 2, refused: 0 });
  });

  it('sends the others when intervals.icu refuses one', async () => {
    const s = setUp({ found: [eventOf(1, workout(1), { name: 'Old' }), eventOf(3, workout(3))] });
    s.fail('save plansays:c/1', 'failed');
    expect(await s.sync.update()).toMatchObject({ kind: 'on', sent: 1, unsent: 1, wrote: true });
    expect(s.calls).toEqual([
      'remove 3',
      'save plansays:c/1 plansays:c/2',
      'save plansays:c/1',
      'save plansays:c/2',
    ]);
  });

  it('has failed when an outdated workout stays, but sends the others', async () => {
    const s = setUp({ found: [eventOf(3, workout(3))] });
    s.fail('remove 3', 'failed');
    expect(await s.sync.update()).toEqual({ kind: 'failed' });
    expect(s.calls).toEqual(['remove 3', 'save plansays:c/1 plansays:c/2']);
    // What it sent is told by the next one that works
    s.works();
    s.state.found = [eventOf(1, workout(1)), eventOf(2, workout(2))];
    expect(await s.sync.update()).toMatchObject({ kind: 'on', wrote: true });
    expect(await s.sync.update()).toMatchObject({ kind: 'on', wrote: false });
  });

  it('stops at once when intervals.icu can’t be reached', async () => {
    const s = setUp({ found: [] });
    s.fail('save', 'offline');
    expect(await s.sync.update()).toEqual({ kind: 'offline' });
    expect(s.calls).toEqual(['save plansays:c/1 plansays:c/2']);
  });

  it('asks nothing for 15 minutes after too many requests, then goes on', async () => {
    const s = setUp();
    const asked: string[] = [];
    s.onCall((call) => void asked.push(call));
    s.fail('events', 'busy');
    expect(await s.sync.update()).toEqual({ kind: 'offline' });
    s.works();
    asked.length = 0;
    s.state.now = 15 * 60_000 - 1;
    expect(await s.sync.update()).toEqual({ kind: 'offline' });
    expect(asked).toEqual([]);
    s.state.now = 15 * 60_000;
    expect(await s.sync.update()).toEqual(fine);
  });

  it('keeps a removal for after the pause', async () => {
    const s = setUp();
    s.fail('events', 'busy');
    await s.sync.update();
    s.works();
    s.sync.disconnect();
    const asked: string[] = [];
    s.onCall((call) => void asked.push(call));
    expect(await s.sync.remove()).toBe('offline');
    expect(asked).toEqual([]);
    expect(s.sync.areRunsLeft()).toBe(true);
    s.state.now = 15 * 60_000;
    expect(await s.sync.remove()).toBe('removed');
  });

  it.each(['ended', 'offline', 'failed'] as const)('says when it %s', async (reason) => {
    const s = setUp();
    s.fail('events', reason);
    expect(await s.sync.update()).toEqual({ kind: reason });
    expect(s.calls).toEqual([]);
  });

  it('has ended when the access is not on this phone, as after a restore from a backup', async () => {
    const s = setUp();
    s.state.held = undefined;
    expect(await s.sync.update()).toEqual({ kind: 'ended' });
  });

  it('writes nothing more once disconnected, and then removes', async () => {
    const s = setUp({ wanted: { workouts: [workout(1), workout(2)], unsendable: 0 } });
    let removed: Promise<unknown> | undefined;
    s.fail('save plansays:c/1 plansays:c/2', 'failed');
    s.onCall((call) => {
      if (call !== 'save plansays:c/1') return;
      s.onCall(undefined);
      s.sync.disconnect();
      removed = s.sync.remove();
      s.state.found = [own, eventOf(1, workout(1))];
    });
    expect(await s.sync.update()).toBeUndefined();
    expect(await removed).toBe('removed');
    expect(s.calls).toEqual([
      'save plansays:c/1 plansays:c/2',
      'save plansays:c/1',
      'remove 1',
      'disconnect',
      'delete access',
    ]);
  });
});

describe('disconnecting intervals.icu', () => {
  const past = eventOf(4, workout(4), { date: '2026-12-08' });
  const found = [own, past, eventOf(1, workout(1))];

  it('removes only the app’s workouts from today on, then the access', async () => {
    const s = setUp({ found });
    expect(s.sync.disconnect()).toBe(true);
    expect([...s.values.keys()]).toEqual([REMOVE_KEY]);
    expect(await s.sync.remove()).toBe('removed');
    expect(s.calls).toEqual(['remove 1', 'disconnect', 'delete access']);
    expect([...s.values.keys()]).toEqual([]);
    expect(s.sync.isRemovalPending()).toBe(false);
  });

  it('keeps the access and tries again when it can’t remove them', async () => {
    const s = setUp({ found });
    s.fail('remove', 'offline');
    s.sync.disconnect();
    expect(await s.sync.remove()).toBe('offline');
    expect(s.state.held).toBeDefined();
    expect(s.sync.isRemovalPending()).toBe(true);
    s.works();
    expect(await s.sync.remove()).toBe('removed');
  });

  it('leaves them when the access has ended, and forgets it', async () => {
    const s = setUp({ found });
    s.fail('events', 'ended');
    s.sync.disconnect();
    expect(await s.sync.remove()).toBe('left');
    expect(s.calls).toEqual(['delete access']);
    expect(s.sync.isRemovalPending()).toBe(false);
  });

  it('removes the others when one can’t be, and tries it again', async () => {
    const s = setUp({ found: [eventOf(1, workout(1)), eventOf(2, workout(2))] });
    s.fail('remove 1', 'failed');
    s.sync.disconnect();
    expect(await s.sync.remove()).toBe('failed');
    expect(s.calls).toEqual(['remove 1 2', 'remove 1', 'remove 2']);
    expect(s.sync.areRunsLeft()).toBe(true);
  });

  it('counts them as removed when only ending the access waits', async () => {
    const s = setUp({ found });
    s.fail('disconnect', 'offline');
    s.sync.disconnect();
    expect(await s.sync.remove()).toBe('removed');
    expect(s.state.held).toBeDefined();
    expect([s.sync.areRunsLeft(), s.sync.isRemovalPending()]).toEqual([false, true]);
    // The answer was lost, but the access has ended
    s.works();
    s.fail('disconnect', 'ended');
    s.fail('events', 'ended');
    expect(await s.sync.remove()).toBe('removed');
    expect(s.state.held).toBeUndefined();
    expect(s.sync.isRemovalPending()).toBe(false);
  });

  it('gives up an access that can’t be ended, as the workouts are gone', async () => {
    const s = setUp({ found });
    s.fail('disconnect', 'failed');
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    s.sync.disconnect();
    expect(await s.sync.remove()).toBe('removed');
    expect(s.state.held).toBeUndefined();
  });

  it('says nothing is left when there may never have been a connection', async () => {
    const s = setUp({ stored: { [REMOVE_KEY]: 'unsure' } });
    s.state.held = undefined;
    expect(await s.sync.remove()).toBe('removed');
  });

  it('keeps a choice that could not be stored as soon as it can', async () => {
    let works = false;
    const s = setUp({ found, removeItem: () => works });
    expect(s.sync.disconnect()).toBe(false);
    expect(s.sync.keepOff()).toBe(false);
    works = true;
    expect(s.sync.keepOff()).toBe(true);
    expect(s.values.has(CONNECTION_KEY)).toBe(false);
  });

  it('goes on at the next launch', async () => {
    const s = setUp({ stored: { [REMOVE_KEY]: '1' }, found });
    expect(s.sync.connection()).toBeUndefined();
    expect(await s.sync.remove()).toBe('removed');
  });

  it('removes nothing while connected', async () => {
    const s = setUp({ found });
    expect(await s.sync.remove()).toBeUndefined();
    expect(s.calls).toEqual([]);
  });
});

describe('a new connection', () => {
  it('is kept', () => {
    const s = setUp({ stored: { [REMOVE_KEY]: '1' } });
    const connection = { name: 'Akos', settings: false };
    expect(s.sync.connected(connection)).toBe('runsLeft');
    expect(s.sync.connected(connection)).toBe('runsLeft'); // whose they are is not known
    expect(s.sync.connection()).toEqual(connection);
    expect(Object.fromEntries(s.values)).toEqual({ [CONNECTION_KEY]: JSON.stringify(connection) });
  });

  it('is none when it can’t be stored', () => {
    const s = setUp({ stored: {}, setItem: false });
    expect(s.sync.connected({ name: 'Akos', settings: true })).toBe('notKept');
    expect(s.sync.connection()).toBeUndefined();
  });

  it('is still one when its record is damaged', () => {
    const s = setUp({ stored: { [CONNECTION_KEY]: '{' } });
    expect(s.sync.connection()).toEqual({ name: '', settings: false });
  });
});

describe('the wanted workouts', () => {
  const plan = fixturePlans.benchmark;
  const text = textFor('en');
  const chain = newChainState(plan, 'c');
  const runs = intervalsRuns(chain, TODAY);
  const first = runs[0]?.run as RunSession;
  const wantedOf = (c = chain, today = first.date, waiting: string[] = [], indoor: string[] = []) =>
    wantedWorkouts(c, today, indoor, waiting, 'km', text);

  it('are the runs ahead with their words, and the plan’s threshold pace', () => {
    const { workouts, unsendable, thresholdMps } = wantedOf();
    expect(workouts.length).toBeGreaterThan(5);
    expect(workouts[0]).toMatchObject({ externalId: runs[0]?.externalId, date: first.date });
    expect(workouts.every((w) => w.description.includes('\n- '))).toBe(true);
    expect(unsendable).toBe(0);
    expect(thresholdMps).toBeCloseTo(1000 / (plan.profile.paces?.threshold ?? 0), 6);
  });

  it('are none without a plan', () => {
    expect(wantedWorkouts(undefined, TODAY, [], [], 'km', text)).toEqual({
      workouts: [],
      unsendable: 0,
    });
  });

  it('follow the treadmill choice', () => {
    const outdoor = wantedOf().workouts[0]?.description;
    const treadmill = wantedOf(chain, first.date, [], [first.id]).workouts[0]?.description;
    expect(treadmill).toContain('km/h');
    expect(outdoor).not.toContain('km/h');
  });

  it('take a run that waits for its speeds as done', () => {
    expect(wantedOf(chain, first.date, [first.id]).workouts[0]?.done).toBe(true);
    const second = runs[1]?.run as RunSession;
    const ids = wantedOf(chain, first.date, [second.id]).workouts.map((w) => w.externalId);
    expect(ids).not.toContain(runs[1]?.externalId);
  });

  it('take a logged run as done', () => {
    const log = [{ sessionId: first.id, date: first.date, status: 'done' as const }];
    const logged = { ...plan, log };
    expect(wantedOf(newChainState(logged, 'c')).workouts[0]?.done).toBe(true);
  });
});
