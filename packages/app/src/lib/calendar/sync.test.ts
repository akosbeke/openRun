import { logSession } from '@plansays/engine';
import type { RunSummary } from '@plansays/engine';
import { calendarWords, textFor } from '@plansays/text';
import { calendarEntries, emptyDocument, newChainState } from '@plansays/training';
import type { TrainingDocument } from '@plansays/training';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fixturePlans } from '../../test/plans';
import { holdStorage, readWriteStorage } from '../storage';
import { ON_KEY, REMOVE_KEY, calendarEvents, createCalendarSync, nativeTime } from './sync';

const text = textFor('en');
const plan = fixturePlans.benchmark;
const doc: TrainingDocument = {
  ...emptyDocument,
  chain: newChainState(plan, 'c1'),
};
const run = plan.weeks.flatMap((w) => w.sessions).find((s) => s.kind === 'run');
if (run === undefined) throw new Error('no run');

const rejected = (code: string) => Object.assign(new Error('private details'), { code });

describe('calendarEvents', () => {
  it('has every entry of the training with its words', () => {
    const events = calendarEvents(doc, 'km', text);
    const entries = calendarEntries(doc);
    expect(entries.length).toBeGreaterThan(20);
    expect(events).toHaveLength(entries.length);
    entries.forEach((entry, i) => {
      const { title, description } = calendarWords(entry, 'km', text);
      expect(events[i]).toStrictEqual({
        id: entry.id,
        title,
        ...(description !== undefined && { notes: description }),
        when: entry.when,
      });
    });
  });

  it('gives the times of a finished run in the one form the phone reads', () => {
    const summary = {
      id: 'r1',
      date: run.date,
      start: `${run.date}T23:00:00+01:00`,
      end: `${run.date}T24:00:00Z`,
      distanceM: 5000,
    } as RunSummary;
    const logged = logSession(
      plan,
      { sessionId: run.id, date: run.date, status: 'done', runId: 'r1' },
      run.date,
    );
    const events = calendarEvents(
      { ...doc, chain: newChainState(logged, 'c1'), runs: [summary] },
      'km',
      text,
    );
    const next = new Date(Date.parse(run.date) + 86_400_000).toISOString();
    expect(events.filter((e) => e.when.kind === 'exact').map((e) => e.when)).toEqual([
      { kind: 'exact', start: `${run.date}T22:00:00.000Z`, end: next },
    ]);
  });
});

// One entry the phone refuses would stop the whole calendar
describe('nativeTime', () => {
  const start = '2026-12-20T07:00:00.000Z';
  it.each([
    [3000, 3000],
    [2999.6, 3000],
    [0.2, 1],
    [172_801, 172_800],
    [1e18, 172_800],
  ])('gives a planned entry of %s s as %s s', (durationS, given) => {
    const when = { kind: 'local', date: '2026-12-20', time: '18:00' } as const;
    expect(nativeTime({ ...when, durationS })).toEqual({ ...when, durationS: given });
  });

  it.each([
    ['2026-12-20T08:00:00.000Z', '2026-12-20T08:00:00.000Z'],
    ['2026-12-22T07:00:01.000Z', '2026-12-22T07:00:00.000Z'],
    ['9999-12-31T00:00:00.000Z', '2026-12-22T07:00:00.000Z'],
    ['2026-12-20T06:00:00.000Z', start],
  ])('ends a finished run of up to %s at %s', (end, given) => {
    expect(nativeTime({ kind: 'exact', start, end })).toEqual({ kind: 'exact', start, end: given });
  });
});

describe('createCalendarSync', () => {
  const plugin = {
    status: vi.fn(),
    requestAuthorization: vi.fn(),
    replaceAll: vi.fn(),
    remove: vi.fn(),
  };
  let error: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    localStorage.clear();
    plugin.replaceAll.mockResolvedValue(undefined);
    plugin.remove.mockResolvedValue(undefined);
    error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.resetAllMocks();
    vi.restoreAllMocks();
  });

  // events: what the training gives at the time it is asked
  const open = (events = vi.fn(() => calendarEvents(doc, 'km', text))) => ({
    events,
    sync: createCalendarSync({ plugin, storage: readWriteStorage, events }),
  });
  // Holds the next update until it is let go
  const holdUpdate = () => {
    let settle: { resolve: () => void; reject: (e: unknown) => void } | undefined;
    plugin.replaceAll.mockImplementationOnce(
      () => new Promise<void>((resolve, reject) => (settle = { resolve, reject })),
    );
    return {
      finish: () => settle?.resolve(),
      fail: (e: unknown) => settle?.reject(e),
    };
  };

  it('sends nothing while the switch is off', async () => {
    const { sync } = open();
    expect(await sync.update()).toBeUndefined();
    expect(plugin.replaceAll).not.toHaveBeenCalled();
  });

  it('sends nothing without a training that can be read, and says so', async () => {
    localStorage.setItem(ON_KEY, '1');
    const sync = createCalendarSync({ plugin, storage: readWriteStorage, events: () => undefined });
    expect(await sync.update()).toBe('unreadable');
    expect(plugin.replaceAll).not.toHaveBeenCalled();
  });

  it('sends what the training is when the request starts, and only the newest of those waiting', async () => {
    localStorage.setItem(ON_KEY, '1');
    const { sync, events } = open();
    const held = holdUpdate();
    const first = sync.update();
    const second = sync.update();
    const third = sync.update();
    events.mockReturnValue([]);
    held.finish();
    expect(await Promise.all([first, second, third])).toEqual(['on', undefined, 'on']);
    expect(plugin.replaceAll).toHaveBeenCalledTimes(2);
    expect(plugin.replaceAll).toHaveBeenLastCalledWith({ events: [] });
  });

  it.each([
    ['notAuthorized', 'denied', []],
    ['noAccount', 'noAccount', []],
    ['invalidEvent', 'failed', [['Could not update the calendar: invalidEvent']]],
    ['failed', 'failed', [['Could not update the calendar: failed']]],
  ])('keeps the switch on after %s and says %s', async (code, result, logged) => {
    localStorage.setItem(ON_KEY, '1');
    plugin.replaceAll.mockRejectedValue(rejected(code));
    expect(await open().sync.update()).toBe(result);
    expect(localStorage.getItem(ON_KEY)).toBe('1');
    expect(error.mock.calls).toEqual(logged);
  });

  describe('with a calendar that cannot be found', () => {
    // As the plugin: it keeps looking for the recorded one until that is removed
    let recorded: boolean;
    let there: boolean;
    beforeEach(() => {
      localStorage.setItem(ON_KEY, '1');
      recorded = true;
      there = false;
      plugin.replaceAll.mockImplementation(async () => {
        if (recorded && !there) throw rejected('calendarGone');
        recorded = there = true;
      });
      plugin.remove.mockImplementation(async () => void (recorded = there = false));
    });

    it('keeps the switch on, tries again at every update and goes on when it is back', async () => {
      const { sync } = open();
      expect([await sync.update(), await sync.update()]).toEqual(['gone', 'gone']);
      expect(sync.isOn()).toBe(true);
      expect(localStorage.getItem(ON_KEY)).toBe('1');
      expect(error).not.toHaveBeenCalled();
      there = true;
      expect(await sync.update()).toBe('on');
      expect(plugin.remove).not.toHaveBeenCalled();
    });

    it('makes a new one when turned off and on again, but no other by itself', async () => {
      const { sync } = open();
      await sync.update();
      sync.turnOff();
      expect(await sync.remove()).toBe(true);
      sync.turnOn();
      expect(await sync.update()).toBe('on');
      expect(plugin.remove).toHaveBeenCalledTimes(1);
      there = false;
      expect([await sync.update(), await sync.update()]).toEqual(['gone', 'gone']);
      expect(plugin.remove).toHaveBeenCalledTimes(1);
    });

    // The removal waits for the running update, and turning on takes its place
    it('makes a new one also when turned off and on during an update', async () => {
      const { sync } = open();
      const held = holdUpdate();
      const early = sync.update();
      sync.turnOff();
      const removed = sync.remove();
      sync.turnOn();
      const updated = sync.update();
      held.fail(rejected('calendarGone'));
      expect(await Promise.all([early, removed, updated])).toEqual([undefined, undefined, 'on']);
      expect(plugin.remove).toHaveBeenCalledTimes(1);
      expect(localStorage.getItem(ON_KEY)).toBe('1');
      there = false;
      expect(await sync.update()).toBe('gone');
    });

    it('makes a new one when turned on after a removal that failed', async () => {
      const { sync } = open();
      sync.turnOff();
      plugin.remove
        .mockRejectedValueOnce(rejected('failed'))
        .mockRejectedValueOnce(rejected('failed'));
      expect(await sync.remove()).toBe(false);
      sync.turnOn();
      expect(await sync.update()).toBe('gone');
      sync.turnOff();
      sync.turnOn();
      expect(await sync.update()).toBe('on');
    });

    it.each(['failed', 'notAuthorized', 'noAccount'])(
      'makes a new one also when the first update after that only says %s',
      async (code) => {
        const { sync } = open();
        sync.turnOff();
        plugin.remove.mockRejectedValueOnce(rejected('failed'));
        expect(await sync.remove()).toBe(false);
        sync.turnOn();
        plugin.replaceAll.mockRejectedValueOnce(rejected(code));
        expect(await sync.update()).not.toBe('gone');
        expect(await sync.update()).toBe('on');
      },
    );

    it('makes none when turned off while the missing one is let go', async () => {
      const { sync } = open();
      sync.turnOff();
      sync.turnOn();
      let finish: () => void = () => undefined;
      plugin.remove.mockReturnValueOnce(new Promise<void>((resolve) => (finish = resolve)));
      const updated = sync.update();
      await vi.waitFor(() => expect(plugin.remove).toHaveBeenCalledTimes(1));
      sync.turnOff();
      const removed = sync.remove();
      finish();
      expect(await Promise.all([updated, removed])).toEqual([undefined, true]);
      expect(plugin.replaceAll).toHaveBeenCalledTimes(1);
      expect(localStorage.getItem(ON_KEY)).toBeNull();
    });
  });

  it('removes the calendar after a running update when the switch is turned off', async () => {
    localStorage.setItem(ON_KEY, '1');
    const { sync } = open();
    const held = holdUpdate();
    const running = sync.update();
    const waiting = sync.update();
    expect(sync.turnOff()).toBe(true);
    const removed = sync.remove();
    expect(localStorage.getItem(ON_KEY)).toBeNull();
    expect(localStorage.getItem(REMOVE_KEY)).toBe('1');
    expect(plugin.remove).not.toHaveBeenCalled();
    held.finish();
    expect(await Promise.all([running, waiting, removed])).toEqual([undefined, undefined, true]);
    expect(plugin.replaceAll).toHaveBeenCalledTimes(1);
    expect(plugin.remove).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(REMOVE_KEY)).toBeNull();
  });

  // A stop between the two would forget the calendar
  it('marks the removal before it stores that the switch is off', () => {
    localStorage.setItem(ON_KEY, '1');
    const changes: string[] = [];
    const storage = {
      getItem: readWriteStorage.getItem,
      setItem: (key: string) => changes.push(`set ${key}`) > 0,
      removeItem: (key: string) => changes.push(`remove ${key}`) > 0,
    };
    createCalendarSync({ plugin, storage, events: () => [] }).turnOff();
    expect(changes).toEqual([`set ${REMOVE_KEY}`, `remove ${ON_KEY}`]);
  });

  it('keeps the mark when the calendar could not be removed, and logs the code only', async () => {
    localStorage.setItem(ON_KEY, '1');
    plugin.remove.mockRejectedValueOnce(rejected('notAuthorized'));
    const { sync } = open();
    sync.turnOff();
    expect(await sync.remove()).toBe(false);
    expect(localStorage.getItem(REMOVE_KEY)).toBe('1');
    expect(error.mock.calls).toEqual([['Could not remove the calendar: notAuthorized']]);
    expect(await sync.remove()).toBe(true);
    expect(localStorage.getItem(REMOVE_KEY)).toBeNull();
  });

  it('leaves the calendar when the switch is turned on again before a removal starts', async () => {
    localStorage.setItem(ON_KEY, '1');
    const { sync } = open();
    const held = holdUpdate();
    void sync.update();
    expect(sync.turnOff()).toBe(true);
    const removed = sync.remove();
    sync.turnOn();
    const updated = sync.update();
    held.finish();
    expect(await Promise.all([removed, updated])).toEqual([undefined, 'on']);
    expect(plugin.remove).not.toHaveBeenCalled();
    expect(localStorage.getItem(ON_KEY)).toBe('1');
    expect(localStorage.getItem(REMOVE_KEY)).toBeNull();
  });

  it('keeps the choice to turn off when storage refuses it, and stores it later', async () => {
    localStorage.setItem(ON_KEY, '1');
    const { sync } = open();
    const hold = holdStorage();
    try {
      expect(sync.turnOff()).toBe(false);
      expect(await sync.remove()).toBe(true);
      expect(await sync.update()).toBeUndefined();
      expect(plugin.replaceAll).not.toHaveBeenCalled();
      expect(localStorage.getItem(ON_KEY)).toBe('1');
      expect(sync.keepOff()).toBe(false);
    } finally {
      hold.release();
    }
    expect(sync.keepOff()).toBe(true);
    expect(localStorage.getItem(ON_KEY)).toBeNull();
  });

  it('stays off when storage refuses to keep it on', async () => {
    const { sync } = open();
    const hold = holdStorage();
    try {
      expect(sync.turnOn()).toBe(false);
      expect(sync.isOn()).toBe(false);
    } finally {
      hold.release();
    }
  });
});
