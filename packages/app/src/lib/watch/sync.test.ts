import { textFor } from '@plansays/text';
import { moveSession, watchSchedule } from '@plansays/engine';
import type { IsoDate, Plan, RunSession, WatchWorkout } from '@plansays/engine';
import type { ScheduledWorkout, WatchSchedulerPlugin } from '@plansays/capacitor-watch';
import { IMPORT_KEEP_DAYS } from '@plansays/training';
import { vi } from 'vitest';
import { addDays } from '../dates';
import { fixturePlans, milesPlan, raceChain } from '../../test/plans';
import { SENT_KEY, SYNC_KEY, createWatchSync, forgetSent, loadSent, nativeWorkout } from './sync';

const text = textFor('en');

const plan = fixturePlans.benchmark;
const runs = plan.weeks.flatMap((w) => w.sessions).filter((s): s is RunSession => s.kind === 'run');
const TODAY = runs[4]?.date ?? '';
const NOW = new Date('2026-12-12T08:00:00Z');

function memoryStorage() {
  const items = new Map<string, string>();
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => {
      items.set(key, value);
      return true;
    },
  };
}

type ReplaceAll = WatchSchedulerPlugin['replaceAll'];

function fakePlugin(replaceAll?: ReplaceAll) {
  let n = 0;
  const schedule: ReplaceAll = async ({ workouts }) => ({
    scheduled: workouts.map((w): ScheduledWorkout => ({
      sessionId: w.sessionId,
      planId: `p${n++}`,
    })),
    missing: [],
  });
  return {
    status: vi.fn<WatchSchedulerPlugin['status']>(),
    requestAuthorization: vi.fn<WatchSchedulerPlugin['requestAuthorization']>(),
    replaceAll: vi.fn<ReplaceAll>(replaceAll ?? schedule),
  };
}

function setup(replaceAll?: ReplaceAll, words = text) {
  const plugin = fakePlugin(replaceAll);
  const storage = memoryStorage();
  const watch = createWatchSync({ plugin, storage, now: () => NOW, text: () => words });
  const stored = (key: string): unknown => JSON.parse(storage.getItem(key) ?? 'null');
  return { plugin, watch, stored, storage };
}

// What the plugin gets: the names as text, not as codes
const named = (workouts: readonly WatchWorkout[]) => workouts.map((w) => nativeWorkout(w, text));

const sentWorkouts = (plugin: ReturnType<typeof fakePlugin>, call: number) =>
  plugin.replaceAll.mock.calls[call]?.[0].workouts ?? [];

// One step of each kind, with a pace, a ceiling and neither
const everyStep: RunSession = {
  ...(runs[4] as RunSession),
  id: 'every-step',
  date: TODAY,
  nameId: 'tempo-continuous',
  warmup: {
    kind: 'run',
    goal: { type: 'time', seconds: 600 },
    target: { effort: 2, paceCeiling: 370 },
  },
  blocks: [
    {
      repeat: 3,
      steps: [
        {
          kind: 'run',
          goal: { type: 'distance', metres: 1609.344 },
          target: { effort: 4, pace: { fast: 300, slow: 317 } },
        },
        { kind: 'walk', goal: { type: 'time', seconds: 60 }, target: { effort: 1 } },
        { kind: 'recover', goal: { type: 'time', seconds: 90 }, target: { effort: 1 } },
      ],
    },
  ],
  cooldown: { kind: 'run', goal: { type: 'time', seconds: 300 }, target: { effort: 1 } },
};
const everyStepPlan: Plan = {
  ...plan,
  weeks: [{ ...(plan.weeks[0] as Plan['weeks'][number]), sessions: [everyStep] }],
  log: [],
};

// What Swift reads, step by step
function payload(
  location: 'outdoor' | 'indoor',
  [warmup, run, walk, recover, cooldown]: readonly string[],
  extra: { goalUnit?: 'mi'; speedAlert?: { minKph: number; maxKph: number } },
) {
  const step = (name: string | undefined, seconds: number, purpose: 'work' | 'recovery') => ({
    goal: { type: 'time', seconds },
    purpose,
    name,
  });
  return {
    sessionId: 'every-step',
    date: TODAY,
    name: 'Continuous tempo',
    location,
    warmup: step(warmup, 600, 'work'),
    blocks: [
      {
        repeat: 3,
        steps: [
          { goal: { type: 'distance', metres: 1609.344 }, purpose: 'work', name: run, ...extra },
          step(walk, 60, 'recovery'),
          step(recover, 90, 'recovery'),
        ],
      },
    ],
    cooldown: step(cooldown, 300, 'work'),
  };
}

describe('the workout the plugin receives', () => {
  it.each([
    [
      'outdoor',
      'km',
      [],
      payload('outdoor', ['Warm-up', 'Run', 'Walk', 'Recover', 'Cool-down'], {
        speedAlert: { minKph: 3600 / 317, maxKph: 3600 / 300 },
      }),
    ],
    [
      'treadmill km',
      'km',
      ['every-step'],
      payload(
        'indoor',
        ['Warm-up, up to 9.7 km/h', 'Run 11.7 km/h', 'Walk', 'Walk', 'Cool-down'],
        {},
      ),
    ],
    [
      'treadmill mph',
      'mi',
      ['every-step'],
      payload('indoor', ['Warm-up, up to 6.0 mph', 'Run 7.3 mph', 'Walk', 'Walk', 'Cool-down'], {
        goalUnit: 'mi',
      }),
    ],
  ] as const)('is named and shaped for %s', async (_, unit, indoor, expected) => {
    const { plugin, watch } = setup();
    await watch.sync([everyStepPlan], TODAY, indoor, [], unit);
    expect(sentWorkouts(plugin, 0)).toStrictEqual([expected]);
  });
});

describe('a region with another decimal sign', () => {
  it('changes the names on the watch, not the workouts recorded as sent', async () => {
    const ie = setup();
    const de = setup(undefined, textFor('en', 'DE'));
    for (const { watch } of [ie, de])
      await watch.sync([everyStepPlan], TODAY, ['every-step'], [], 'km');
    const [sent] = sentWorkouts(de.plugin, 0);
    expect(sent?.warmup?.name).toBe('Warm-up, up to 9,7 km/h');
    expect(sent?.blocks[0]?.steps[0]?.name).toBe('Run 11,7 km/h');
    expect(de.stored(SENT_KEY)).toEqual(ie.stored(SENT_KEY));
  });
});

describe('createWatchSync', () => {
  it('schedules the week from watchSchedule and stores the session ids sent', async () => {
    const { plugin, watch, stored } = setup();
    const indoor = [runs[5]?.id ?? ''];
    const expected = watchSchedule([plan], TODAY, indoor, 'km');
    expect(expected.length).toBeGreaterThan(0);

    const result = await watch.sync([plan], TODAY, indoor, [], 'km');

    expect(sentWorkouts(plugin, 0)).toEqual(named(expected));
    const ids = expected.map((w) => w.sessionId);
    expect(result).toEqual({ at: NOW.toISOString(), sessionIds: ids });
    expect(stored(SYNC_KEY)).toEqual(result);
  });

  it('keeps the workouts the phone dropped apart, and still records them', async () => {
    const { watch, stored } = setup(async ({ workouts }) => {
      const all = workouts.map((w) => ({ sessionId: w.sessionId, planId: `plan ${w.sessionId}` }));
      return { scheduled: all.slice(1), missing: all.slice(0, 1) };
    });
    const [dropped, ...others] = watchSchedule([plan], TODAY, [], 'km').map((w) => w.sessionId);

    const result = await watch.sync([plan], TODAY, [], [], 'km');

    expect(others.length).toBeGreaterThan(0);
    expect(result).toEqual({ at: NOW.toISOString(), sessionIds: others, missing: [dropped] });
    expect(stored(SYNC_KEY)).toEqual(result);
    // It may be on the watch after all, and its run must still find its session
    expect(stored(SENT_KEY)).toHaveProperty([`plan ${dropped}`, 'plannedId'], dropped);
  });

  it('records each scheduled plan id with the workout sent', async () => {
    const { watch, stored } = setup();
    await watch.sync([plan], TODAY, [], [], 'km');
    const sent = watchSchedule([plan], TODAY, [], 'km');
    const record = stored(SENT_KEY) as Record<string, { plannedId: string; workout: WatchWorkout }>;
    expect(Object.keys(record)).toHaveLength(sent.length);
    sent.forEach((workout, i) => {
      expect(record[`p${i}`]).toEqual({
        plannedId: workout.sessionId,
        workout,
        language: 'en',
      });
    });
  });

  it('sends and records mile goals when the unit is miles', async () => {
    const miles = milesPlan();
    const { plugin, watch, stored } = setup();
    await watch.sync([miles], TODAY, [], [], 'mi');
    const expected = watchSchedule([miles], TODAY, [], 'mi');
    expect(expected.some((w) => w.warmup?.goalUnit === 'mi')).toBe(true);
    expect(sentWorkouts(plugin, 0)).toEqual(named(expected));
    const record = stored(SENT_KEY) as Record<string, { workout: WatchWorkout }>;
    expect(Object.values(record).map((e) => e.workout)).toEqual(expected);
  });

  it('keeps a sent entry for a future date after the next sync', async () => {
    const { watch, stored } = setup();
    await watch.sync([plan], TODAY, [], [], 'km');
    await watch.sync([plan], TODAY, [], [], 'km');
    const sent = watchSchedule([plan], TODAY, [], 'km');
    expect(sent.some((w) => w.date > TODAY)).toBe(true);

    const record = stored(SENT_KEY) as Record<string, unknown>;
    expect(Object.keys(record)).toHaveLength(sent.length * 2);
    expect(record['p0']).toBeDefined();
    expect(record[`p${sent.length}`]).toBeDefined();
  });

  it('drops a sent entry 15 days after its date', async () => {
    const { watch, stored } = setup();
    await watch.sync([plan], TODAY, [], [], 'km');
    const sent = watchSchedule([plan], TODAY, [], 'km');
    const first = sent[0];
    if (!first) throw new Error('expected a sent workout');

    await watch.sync([plan], addDays(first.date, IMPORT_KEEP_DAYS), [], [], 'km');
    expect(Object.keys(stored(SENT_KEY) as object)).toContain('p0');

    await watch.sync([plan], addDays(first.date, IMPORT_KEEP_DAYS + 1), [], [], 'km');
    expect(Object.keys(stored(SENT_KEY) as object)).not.toContain('p0');
  });

  it('forgetSent removes only the named plan ids', async () => {
    const { watch, storage } = setup();
    await watch.sync([plan], TODAY, [], [], 'km');
    forgetSent(storage, ['p0', 'p2']);
    const keys = Object.keys(loadSent(storage));
    expect(keys).not.toContain('p0');
    expect(keys).not.toContain('p2');
    expect(keys).toContain('p1');
  });

  it.each([undefined, 'tempo-9000', 'Easy run'])(
    'drops a stored entry whose workout has the name code %s and keeps the others',
    async (nameId) => {
      const { watch, storage } = setup();
      await watch.sync([plan], TODAY, [], [], 'km');
      const { p0, ...others } = loadSent(storage);
      if (!p0) throw new Error('expected a sent workout');
      expect(Object.keys(others).length).toBeGreaterThan(0);
      const bad = { ...p0, workout: { ...p0.workout, nameId } };
      storage.setItem(
        SENT_KEY,
        JSON.stringify({ p0: bad, noWorkout: { plannedId: 'x' }, ...others }),
      );
      expect(loadSent(storage)).toEqual(others);
    },
  );

  it('notes the language the workouts were named in', async () => {
    const { watch, storage } = setup();
    await watch.sync([plan], TODAY, [], [], 'km');
    const entries = Object.values(loadSent(storage));
    expect(entries.length).toBeGreaterThan(0);
    expect(entries.every((e) => e.language === 'en')).toBe(true);
  });

  it('notes the language of the names sent, also when it changes while they are sent', async () => {
    const { plugin, storage } = setup();
    let words = textFor('hu');
    const watch = createWatchSync({ plugin, storage, now: () => new Date(), text: () => words });
    const sending = watch.sync([plan], TODAY, [], [], 'km');
    words = textFor('en');
    await sending;
    const languages = Object.values(loadSent(storage)).map((e) => e.language);
    expect(languages.length).toBeGreaterThan(0);
    expect(new Set(languages)).toEqual(new Set(['hu']));
  });

  it.each([
    ['no language', { language: undefined }, {}],
    ['a step named in words', {}, { warmup: { name: 'Warm-up' } }],
    ['an unknown step', {}, { warmup: { label: { step: 'sprint' } } }],
    ['a speed without a unit', {}, { warmup: { label: { step: 'run', kph: 11 } } }],
    ['no blocks', {}, { blocks: undefined }],
    ['a block without steps', {}, { blocks: [{ repeat: 1 }] }],
    ['an unusable step in a block', {}, { blocks: [{ repeat: 1, steps: [null] }] }],
    ['an unusable cool-down', {}, { cooldown: {} }],
  ])('drops a stored entry with %s and keeps the others', async (_what, entry, workout) => {
    const { watch, storage } = setup();
    await watch.sync([plan], TODAY, [], [], 'km');
    const { p0, ...others } = loadSent(storage);
    if (!p0) throw new Error('expected a sent workout');
    expect(Object.keys(others).length).toBeGreaterThan(0);
    const bad = { ...p0, ...entry, workout: { ...p0.workout, ...workout } };
    storage.setItem(SENT_KEY, JSON.stringify({ p0: bad, ...others }));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(loadSent(storage)).toEqual(others);
    expect(warn.mock.calls).toEqual([['Dropped 1 unusable records of workouts sent']]);
  });

  it('does not send a session listed in skip', async () => {
    const { plugin, watch } = setup();
    const [skipped] = watchSchedule([plan], TODAY, [], 'km');
    if (!skipped) throw new Error('expected a workout');

    await watch.sync([plan], TODAY, [], [skipped.sessionId], 'km');

    const ids = sentWorkouts(plugin, 0).map((w) => w.sessionId);
    expect(ids).not.toContain(skipped.sessionId);
    expect(ids.length).toBe(watchSchedule([plan], TODAY, [], 'km').length - 1);
  });

  it('a moved session is sent once, on its new date', async () => {
    // A run with an empty next day in its own week
    const [run] = plan.weeks.flatMap((w) =>
      w.sessions.filter(
        (s): s is RunSession =>
          s.kind === 'run' &&
          s.date >= TODAY &&
          addDays(s.date, 1) <= addDays(w.startDate, 6) &&
          !w.sessions.some((o) => o.date === addDays(s.date, 1)),
      ),
    );
    if (!run) throw new Error('expected a run that can move a day');
    const toDate: IsoDate = addDays(run.date, 1);
    const moved: Plan = moveSession(plan, run.id, toDate).proposed;
    const today = run.date;
    const { plugin, watch } = setup();

    await watch.sync([plan], today, [], [], 'km');
    await watch.sync([moved], today, [], [], 'km');

    const after = sentWorkouts(plugin, 1);
    expect(after.filter((w) => w.date === run.date && w.name === text.runName(run.nameId))).toEqual(
      [],
    );
    expect(
      after.filter((w) => w.date === toDate && w.name === text.runName(run.nameId)),
    ).toHaveLength(1);
    expect(new Set(after.map((w) => w.sessionId)).size).toBe(after.length);
  });

  it('records a moved session under its planned id', async () => {
    const [run] = plan.weeks.flatMap((w) =>
      w.sessions.filter(
        (s): s is RunSession =>
          s.kind === 'run' &&
          s.date >= TODAY &&
          addDays(s.date, 1) <= addDays(w.startDate, 6) &&
          !w.sessions.some((o) => o.date === addDays(s.date, 1)),
      ),
    );
    if (!run) throw new Error('expected a run that can move a day');
    const toDate: IsoDate = addDays(run.date, 1);
    const moved: Plan = moveSession(plan, run.id, toDate).proposed;
    const { watch, stored } = setup();

    await watch.sync([moved], run.date, [], [], 'km');

    const record = Object.values(
      stored(SENT_KEY) as Record<string, { plannedId: string; workout: WatchWorkout }>,
    );
    const entry = record.find((e) => e.plannedId === run.id);
    expect(entry).toBeDefined();
    expect(entry?.workout.sessionId).not.toBe(run.id);
    expect(entry?.workout.date).toBe(toDate);
    expect(record.every((e) => e.plannedId.length > 0)).toBe(true);
  });

  it('a follower workout is recorded as sent with its planned id', async () => {
    const { race, recovery } = raceChain();
    const first = recovery.weeks.flatMap((w) => w.sessions).find((s) => s.kind === 'run');
    if (first === undefined) throw new Error('recovery has no run');
    const { plugin, watch, stored } = setup();
    await watch.sync([race, recovery], addDays(first.date, -2), [], [], 'km');
    const sentIds = sentWorkouts(plugin, 0).map((w) => w.sessionId);
    expect(sentIds).toContain(first.id);
    const record = stored(SENT_KEY) as Record<string, { plannedId: string; workout: WatchWorkout }>;
    const entry = Object.values(record).find((e) => e.workout.sessionId === first.id);
    expect(entry?.plannedId).toBe(first.id);
  });

  it('runs only the newest request when several arrive during a sync', async () => {
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => (release = resolve));
    const { plugin, watch } = setup(async ({ workouts }) => {
      if (plugin.replaceAll.mock.calls.length === 1) await held;
      return {
        scheduled: workouts.map((w) => ({ sessionId: w.sessionId, planId: w.sessionId })),
        missing: [],
      };
    });
    const days = [runs[4], runs[5], runs[6]].map((r) => r?.date ?? '');

    const first = watch.sync([plan], days[0] ?? '', [], [], 'km');
    const second = watch.sync([plan], days[1] ?? '', [], [], 'km');
    const third = watch.sync([plan], days[2] ?? '', [], [], 'km');
    expect(plugin.replaceAll).toHaveBeenCalledTimes(1);
    release();

    expect(await first).toMatchObject({ sessionIds: expect.any(Array) });
    expect(await second).toBeUndefined();
    expect(await third).toMatchObject({ sessionIds: expect.any(Array) });
    expect(plugin.replaceAll).toHaveBeenCalledTimes(2);
    expect(sentWorkouts(plugin, 1)).toEqual(named(watchSchedule([plan], days[2] ?? '', [], 'km')));
  });

  describe('clear', () => {
    function held() {
      let release: () => void = () => undefined;
      const gate = new Promise<void>((resolve) => (release = resolve));
      return { gate, release };
    }

    it('waits for a running sync and then empties the watch without recording anything', async () => {
      const { gate, release } = held();
      const { plugin, watch, stored } = setup(async ({ workouts }) => {
        if (plugin.replaceAll.mock.calls.length === 1) await gate;
        return {
          scheduled: workouts.map((w) => ({ sessionId: w.sessionId, planId: w.sessionId })),
          missing: [],
        };
      });
      const sync = watch.sync([plan], TODAY, [], [], 'km');
      const clear = watch.clear();
      expect(plugin.replaceAll).toHaveBeenCalledTimes(1);
      release();
      await sync;
      const sentBefore = stored(SENT_KEY);
      const resultBefore = stored(SYNC_KEY);
      expect(await clear).toBe(true);
      expect(plugin.replaceAll).toHaveBeenCalledTimes(2);
      expect(sentWorkouts(plugin, 1)).toEqual([]);
      expect(stored(SENT_KEY)).toEqual(sentBefore);
      expect(stored(SYNC_KEY)).toEqual(resultBefore);
    });

    it('supersedes a waiting sync, and a waiting sync supersedes a clear', async () => {
      const { gate, release } = held();
      const { plugin, watch } = setup(async ({ workouts }) => {
        if (plugin.replaceAll.mock.calls.length === 1) await gate;
        return {
          scheduled: workouts.map((w) => ({ sessionId: w.sessionId, planId: w.sessionId })),
          missing: [],
        };
      });
      const running = watch.sync([plan], TODAY, [], [], 'km');
      const waitingSync = watch.sync([plan], TODAY, [], [], 'km');
      const clear = watch.clear();
      const laterSync = watch.sync([plan], TODAY, [], [], 'km');
      const laterClear = watch.clear();
      release();
      await running;
      expect(await waitingSync).toBeUndefined();
      expect(await clear).toBeUndefined();
      expect(await laterSync).toBeUndefined();
      expect(await laterClear).toBe(true);
      expect(plugin.replaceAll).toHaveBeenCalledTimes(2);
      expect(sentWorkouts(plugin, 1)).toEqual([]);
    });

    it('resolves false and logs when the watch cannot be emptied', async () => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const { watch } = setup(async () => {
        throw new Error('unreachable');
      });
      expect(await watch.clear()).toBe(false);
      expect(error).toHaveBeenCalled();
      error.mockRestore();
    });
  });

  it.each([
    ['notAuthorized', 'notAuthorized'],
    ['unsupported', 'unsupported'],
    ['invalidWorkout', 'invalidWorkout'],
    ['somethingNew', 'failed'],
    [undefined, 'failed'],
  ])('stores the error code when the plugin rejects with %s', async (code, expected) => {
    const { watch, stored } = setup(async () => {
      throw Object.assign(new Error('no'), code === undefined ? {} : { code });
    });
    const result = await watch.sync([plan], TODAY, [], [], 'km');
    expect(result).toEqual({ at: NOW.toISOString(), error: expected });
    expect(stored(SYNC_KEY)).toEqual(result);
    expect(stored(SENT_KEY)).toBeNull();
  });
});
