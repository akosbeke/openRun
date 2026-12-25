import { textFor } from '@plansays/text';
import {
  carryLogByPlan,
  countsForPaceCheck,
  generatePlan,
  logFor,
  logSession,
  pacedReps,
  runByPlannedId,
  plannedId,
  paceCheck,
  plannedSnapshot,
  watchWorkout,
} from '@plansays/engine';
import type {
  DistanceUnit,
  IsoDate,
  Plan,
  RunSession,
  SessionLog,
  WatchWorkout,
  Weekday,
} from '@plansays/engine';
import type { NativeFoundRun, NativeHistoryRun, RunImportPlugin } from '@plansays/capacitor-watch';
import { shapeBars } from '@plansays/training';
import type { FoundRun, HistoryRun, ImportState } from '@plansays/training';
import { expectTypeOf, vi } from 'vitest';
import { addDays } from '../dates';
import { fixturePlans, milesPlan, raceChain } from '../../test/plans';
import { SENT_KEY, createWatchSync, loadSent } from '../watch/sync';
import { saveImportState } from './importState';
import { importPass } from '../../test/importPass';
import { gatherImport } from './runImport';

const text = textFor('en');

const plan = fixturePlans.benchmark;
const runs = plan.weeks.flatMap((w) => w.sessions).filter((s): s is RunSession => s.kind === 'run');
const counted = runs.filter(countsForPaceCheck);
const [first, second, third] = counted as [RunSession, RunSession, RunSession];
const TODAY = addDays(third.date, 1);
const easy = runs.find((s) => !countsForPaceCheck(s) && s.date < TODAY) as RunSession;
// An easy run that is not the first day of its week, so it can move a day early
const midweek = runs.find(
  (s) =>
    !countsForPaceCheck(s) && s.date < TODAY && new Date(`${s.date}T00:00:00Z`).getUTCDay() !== 1,
) as RunSession;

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

// Noon on the local date, as HealthKit reports the end of a workout
function endOn(date: IsoDate): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return new Date(y, m - 1, d, 12).toISOString();
}

// Steps as the watch records them: paced reps at the planned speed plus `offsetKph`,
// everything else at 6 km/h
function recorded(session: RunSession, workout: WatchWorkout, offsetKph = 0) {
  const reps = pacedReps(session, 'km');
  let rep = 0;
  const steps = [
    ...(workout.warmup ? [workout.warmup] : []),
    ...workout.blocks.flatMap((b) => Array.from({ length: b.repeat }, () => b.steps).flat()),
    ...(workout.cooldown ? [workout.cooldown] : []),
  ];
  return steps.map((step) => {
    const kph = step.speedAlert ? (reps[rep++]?.plannedKph ?? 0) + offsetKph : 6;
    const mps = kph / 3.6;
    if (step.goal.type === 'time') {
      return { durationS: step.goal.seconds, distanceM: mps * step.goal.seconds };
    }
    if (step.goal.type === 'distance') {
      return { durationS: step.goal.metres / mps, distanceM: step.goal.metres };
    }
    return { durationS: 300, distanceM: mps * 300 };
  });
}

type Run = { session: RunSession; workoutId: string; planIds?: string[] } & Partial<{
  // An entry without a planned id, as an older build stored it
  legacy: boolean;
  workout: WatchWorkout;
  date: IsoDate;
  end: string;
  effort: number;
  offsetKph: number;
  // Native fields that override the defaults
  native: Partial<NativeFoundRun>;
}>;

// Defaults for a found run with no track; a test overrides what it needs through `native`.
const trackless = {
  source: { bundleId: 'com.apple.health', name: 'Health' },
  start: '2026-01-01T00:00:00Z',
  indoor: false,
  distanceM: 0,
  movingS: 0,
  elapsedS: 0,
  track: [],
};

const IDS = { current: 'p1', next: 'p2' };

// next: the plan that follows `start`; today: the day the passes run
function setup(start: Plan = plan, opts: { next?: Plan; today?: IsoDate } = {}) {
  const today = opts.today ?? TODAY;
  let follower = opts.next;
  const storage = memoryStorage();
  let found: NativeFoundRun[] = [];
  let failed = 0;
  let unreadable: NativeHistoryRun[] = [];
  const ratings = new Map<string, number>();
  const plugin = {
    foundRuns: vi.fn<RunImportPlugin['foundRuns']>(async () => ({
      runs: found,
      failed,
      unreadable,
    })),
    efforts: vi.fn<RunImportPlugin['efforts']>(async ({ workoutIds }) => ({
      efforts: workoutIds.map((workoutId) => {
        const effort = ratings.get(workoutId);
        return effort === undefined ? { workoutId } : { workoutId, effort };
      }),
    })),
  };
  let current = start;
  let state: ImportState | undefined;
  return {
    storage,
    plugin,
    ratings,
    // Sends each run's workout under its plan ids and has the watch find it
    finds(...list: Run[]) {
      const sent: Record<string, unknown> = JSON.parse(storage.getItem(SENT_KEY) ?? '{}');
      found = list.map(({ session, workoutId, planIds, legacy, native, ...run }) => {
        const workout = run.workout ?? watchWorkout(session, 'outdoor', 'km');
        const ids = planIds ?? [`plan-${workoutId}`];
        for (const id of ids) {
          sent[id] = {
            ...(legacy !== true && { plannedId: plannedId(session) }),
            workout,
            language: 'en',
          };
        }
        if (run.effort !== undefined) ratings.set(workoutId, run.effort);
        return {
          ...trackless,
          workoutId,
          planId: ids[0] ?? '',
          end: run.end ?? endOn(run.date ?? session.date),
          steps: recorded(session, workout, run.offsetKph),
          ...(run.effort !== undefined && { effort: run.effort }),
          ...native,
        };
      });
      storage.setItem(SENT_KEY, JSON.stringify(sent));
    },
    // A run started in the Workout app: no plan id and no sent entry
    findsUnplanned(workoutId: string, end: string, native: Partial<NativeFoundRun> = {}) {
      found = [{ ...trackless, workoutId, end, steps: [], ...native }];
    },
    findNothing() {
      found = [];
    },
    // Workouts the watch skipped this pass because their plan could not be read
    failsToRead(count: number) {
      failed = count;
    },
    // Workouts the watch gave up on: their plan was still unreadable a day after they ended
    givesUpOn(...list: ({ workoutId: string; end: string } & Partial<NativeHistoryRun>)[]) {
      unreadable = list.map((run) => ({ ...trackless, ...run }));
    },
    // Runs a pass and keeps what the app would save
    async pass(options?: { recordOnly?: boolean; storedIds?: ReadonlySet<string> }) {
      const plans = { current, ...(follower && { next: follower }) };
      const result = await importPass({ plugin, storage }, plans, IDS, today, options);
      current = result.plan;
      if (result.next) follower = result.next;
      state = result.state;
      saveImportState(storage, result.state);
      return result;
    },
    get plan() {
      return current;
    },
    get next() {
      return follower;
    },
    set plan(p: Plan) {
      current = p;
    },
    get state() {
      return state;
    },
  };
}

const unlogged = (workoutId: string, date: IsoDate) => ({
  id: `unlogged-${workoutId}`,
  title: "Couldn't log your run",
  body: "Plan Says Run couldn't fit it into your plan. Log it by hand.",
  route: `#/plan?date=${date}`,
});

const fastLog = (s: RunSession): SessionLog => ({
  sessionId: s.id,
  date: s.date,
  status: 'done',
  where: 'outdoors',
  repKph: pacedReps(s, 'km').map((r) => Math.round((r.plannedKph + 1) * 10) / 10),
});
const handLogged = (p: Plan, ...logs: SessionLog[]) =>
  logs.reduce((acc, l) => logSession(acc, l, TODAY), p);

describe('importPass across a plan boundary', () => {
  const { race, recovery } = raceChain();
  const runsIn = (p: Plan) =>
    p.weeks.flatMap((w) => w.sessions).filter((s): s is RunSession => s.kind === 'run');
  const followerFirst = runsIn(recovery)[0] as RunSession;
  const raceDay = (race.request.kind === 'race' && race.request.race.date) || '';
  const lastBeforeRace = runsIn(race).at(-1) as RunSession;

  it("a run on the follower's first day is logged in the follower", async () => {
    const t = setup(race, { next: recovery, today: followerFirst.date });
    t.finds({ session: followerFirst, workoutId: 'w1' });
    const result = await t.pass();
    expect(result.plan).toBe(race);
    expect(result.moved).toEqual([]);
    expect(result.handledWorkoutIds).toEqual(['w1']);
    expect(logFor(result.next as Plan, followerFirst.id)).toMatchObject({
      status: 'done',
      runId: 'w1',
    });
    expect(result.records.map((r) => r.id)).toEqual(['w1']);
    expect(result.notices.filter((n) => n.id.startsWith('unlogged'))).toEqual([]);
  });

  it('a run on race day is logged in the race plan', async () => {
    expect(lastBeforeRace.date < raceDay).toBe(true);
    const t = setup(race, { next: recovery, today: raceDay });
    t.finds({ session: lastBeforeRace, workoutId: 'w1', date: raceDay });
    const result = await t.pass();
    expect(result.next).toBeUndefined();
    expect(logFor(result.plan, lastBeforeRace.id)).toMatchObject({ status: 'done', runId: 'w1' });
    expect(result.notices.filter((n) => n.id.startsWith('unlogged'))).toEqual([]);
  });

  it('fills a later watch rating into a run logged in the follower', async () => {
    const t = setup(race, { next: recovery, today: followerFirst.date });
    t.finds({ session: followerFirst, workoutId: 'w1' });
    await t.pass();
    t.findNothing();
    t.ratings.set('w1', 6);
    const rated = await t.pass();
    expect(logFor(rated.next as Plan, followerFirst.id)).toMatchObject({ effort: 6 });
    expect(rated.state.fromWatch.map((f) => f.plannedId)).toEqual([followerFirst.id]);
  });

  it('keeps a follower treadmill run pending until its speeds are logged', async () => {
    const t = setup(race, { next: recovery, today: followerFirst.date });
    t.finds({
      session: followerFirst,
      workoutId: 'w1',
      workout: watchWorkout(followerFirst, 'treadmill', 'km'),
    });
    const result = await t.pass();
    expect(result.state.treadmill.map((x) => [x.planId, x.plannedId])).toEqual([
      ['p2', followerFirst.id],
    ]);
    expect(result.notices.map((n) => n.title)).toEqual(['Log your treadmill run']);
  });
});

describe('importPass after a lined-up plan takes over an open-ended base', () => {
  const base = fixturePlans.baseOpenEnded;
  // The base runs Mon, Wed, Fri and Sun; the lined-up plans take over on Wednesday 23 December
  const linedOn = (days?: { availableDays: Weekday[]; longRunDay: Weekday }) =>
    generatePlan({
      ...base.request,
      startDate: '2026-12-23',
      ...(days && { runner: { ...base.request.runner, ...days } }),
    });
  const friday = base.weeks[1]?.sessions.find((s) => s.date === '2026-12-25') as RunSession;

  it('a base run after the takeover is logged in the follower that holds its planned id', async () => {
    const next = linedOn();
    const t = setup(base, { next, today: friday.date });
    t.finds({ session: friday, workoutId: 'w1' });
    const result = await t.pass();
    expect(logFor(result.plan, friday.id)).toBeUndefined();
    expect(logFor(result.next as Plan, friday.id)).toMatchObject({ status: 'done', runId: 'w1' });
  });

  it('a base run after the takeover that the follower does not hold is not logged', async () => {
    const next = linedOn({ availableDays: ['mon', 'tue', 'thu', 'sat'], longRunDay: 'sat' });
    expect(next.weeks.flatMap((w) => w.sessions).some((s) => s.date === friday.date)).toBe(false);
    const t = setup(base, { next, today: friday.date });
    t.finds({ session: friday, workoutId: 'w1' });
    const result = await t.pass();
    expect(logFor(result.plan, friday.id)).toBeUndefined();
    expect(result.next?.log ?? []).toEqual([]);
    expect(result.notices).toContainEqual(unlogged('w1', friday.date));
  });
});

describe('importPass', () => {
  it('hands the native run shapes to the import as they are', () => {
    expectTypeOf<NativeFoundRun>().toExtend<FoundRun>();
    expectTypeOf<NativeHistoryRun>().toExtend<HistoryRun>();
  });

  it('rates a run logged in the pass from the efforts read once before it', async () => {
    const t = setup();
    t.finds({ session: first, workoutId: 'w1' });
    t.ratings.set('w1', 7);
    const result = await t.pass();
    expect(logFor(result.plan, first.id)?.effort).toBe(7);
    expect(result.state.fromWatch[0]?.entry.effort).toBe(7);
    expect(t.plugin.efforts).toHaveBeenCalledOnce();
    expect(t.plugin.efforts).toHaveBeenCalledWith({ workoutIds: ['w1'] });
  });

  it('logs both runs of a swapped pair found in one pass on their own sessions', async () => {
    const [a, b] = plan.weeks[1]?.sessions.filter((s): s is RunSession => s.kind === 'run') ?? [];
    if (!a || !b) throw new Error('week 2 has fewer than two runs');
    for (const order of [
      [a, b],
      [b, a],
    ] as const) {
      const t = setup();
      const [x, y] = order;
      const other = (s: RunSession) => (s === a ? b : a);
      t.finds(
        { session: x, workoutId: `w-${x.id}`, date: other(x).date },
        { session: y, workoutId: `w-${y.id}`, date: other(y).date },
      );
      const result = await t.pass();
      expect(result.notices.filter((n) => n.id.startsWith('unlogged-'))).toEqual([]);
      const dates = result.state.fromWatch.map((f) => f.date).sort();
      expect(dates).toEqual([a.date, b.date].sort());
      expect(result.state.fromWatch).toHaveLength(2);
      expect(result.state.fromWatch.map((f) => f.plannedId).sort()).toEqual([a.id, b.id].sort());
      for (const { plannedId: id } of result.state.fromWatch) {
        const session = runByPlannedId(result.plan, id);
        expect(session && logFor(result.plan, session.id)).toBeDefined();
      }
    }
  });

  it("forgets only the sent plan ids of the run's own planned session", async () => {
    const [a, b] = plan.weeks[1]?.sessions.filter((s): s is RunSession => s.kind === 'run') ?? [];
    if (!a || !b) throw new Error('week 2 has fewer than two runs');
    const t = setup();
    t.finds({ session: a, workoutId: 'wa', planIds: ['pa'] });
    // After a swap another entry can share the session id but belong to another planned session
    const sent = JSON.parse(t.storage.getItem(SENT_KEY) ?? '{}');
    sent['pb'] = { ...sent['pa'], plannedId: plannedId(b) };
    t.storage.setItem(SENT_KEY, JSON.stringify(sent));
    const result = await t.pass();
    expect(result.handledPlanIds).toEqual(['pa']);
  });

  it('reports a run whose sent entry has no planned id as not logged', async () => {
    const t = setup();
    t.finds({ session: first, workoutId: 'w1', legacy: true });
    const result = await t.pass();
    expect(logFor(result.plan, first.id)).toBeUndefined();
    expect(result.handledWorkoutIds).toEqual(['w1']);
    expect(result.notices.map((n) => n.id)).toEqual(['unlogged-w1']);
  });

  it('logs a found run and reports its workout and plan id as handled', async () => {
    const t = setup();
    t.finds({ session: first, workoutId: 'w1', effort: 6, planIds: ['p1', 'p2'] });
    const result = await t.pass();
    expect(logFor(result.plan, first.id)).toMatchObject({
      status: 'done',
      where: 'outdoors',
      effort: 6,
      repKph: pacedReps(first, 'km').map((r) => r.plannedKph),
    });
    expect(result.handledWorkoutIds).toEqual(['w1']);
    expect([...result.handledPlanIds].sort()).toEqual(['p1', 'p2']);
    expect(result.moved).toEqual([]);
    expect(result.state.fromWatch).toEqual([
      {
        plannedId: first.id,
        workoutId: 'w1',
        date: first.date,
        entry: logFor(result.plan, first.id),
      },
    ]);
  });

  it('a run handled in one pass is not logged or notified again', async () => {
    const t = setup();
    t.finds({ session: first, workoutId: 'w1' });
    const once = await t.pass();
    expect(once.notices).toHaveLength(1);

    t.findNothing();
    const filtered = await t.pass();
    expect(filtered.notices).toEqual([]);
    expect(filtered.plan).toBe(once.plan);

    t.finds({ session: first, workoutId: 'w1' });
    const again = await t.pass();
    expect(again.notices).toEqual([]);
    expect(again.plan).toBe(once.plan);
    expect(again.handledWorkoutIds).toEqual(['w1']);
    expect(again.state.fromWatch).toHaveLength(1);
  });

  it('tells the runner about a found run with no sent entry, marks it handled and warns', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const t = setup();
    t.finds({ session: first, workoutId: 'w1', planIds: ['p1'] });
    t.storage.setItem(SENT_KEY, '{}');
    const result = await t.pass();
    expect(result.plan).toBe(plan);
    expect(result.handledWorkoutIds).toEqual(['w1']);
    expect(result.handledPlanIds).toEqual([]);
    expect(result.notices).toEqual([unlogged('w1', first.date)]);
    expect(warn).toHaveBeenCalledOnce();
    expect(warn.mock.calls[0]?.[0]).toEqual(expect.stringContaining('w1'));
    expect(warn.mock.calls[0]?.[0]).toEqual(expect.stringContaining('p1'));
    warn.mockRestore();
  });

  it('leaves found runs unhandled while the record of sent workouts is unreadable', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const t = setup();
    t.finds({ session: first, workoutId: 'w1' }, { session: easy, workoutId: 'w2' });
    t.storage.setItem(SENT_KEY, 'not json');
    const result = await t.pass();
    expect(result.plan).toBe(plan);
    expect(result.handledWorkoutIds).toEqual([]);
    expect(result.handledPlanIds).toEqual([]);
    expect(result.notices).toEqual([]);
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });

  it('reports waiting when the sent record is unreadable and runs are held', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const t = setup();
    t.finds({ session: first, workoutId: 'w1' });
    t.storage.setItem(SENT_KEY, 'not json');
    expect((await t.pass()).waiting).toBe(true);
    warn.mockRestore();
  });

  it('after the watch sync rewrites an unreadable sent record, its runs are reported as not logged', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const t = setup();
    t.finds({ session: first, workoutId: 'w1' });
    t.storage.setItem(SENT_KEY, '{');
    const held = await t.pass();
    expect(held.handledWorkoutIds).toEqual([]);
    expect(held.waiting).toBe(true);

    const replaceAll = vi.fn(async () => ({ scheduled: [], missing: [] }));
    const watch = createWatchSync({
      plugin: { status: vi.fn(), requestAuthorization: vi.fn(), replaceAll },
      storage: t.storage,
      now: () => new Date(),
      text: () => text,
    });
    await watch.sync([plan], TODAY, [], [], 'km');
    expect(replaceAll).toHaveBeenCalledOnce();

    const next = await t.pass();
    expect(next.waiting).toBe(false);
    expect(next.handledWorkoutIds).toEqual(['w1']);
    expect(next.notices).toEqual([unlogged('w1', first.date)]);
    warn.mockRestore();
  });

  const timedReps = (s: RunSession) => pacedReps(s, 'mi').every((r) => r.goal.type === 'time');
  const cruise = (s: RunSession) => s.templateId === 'cruise-1k';
  it.each<[string, DistanceUnit, DistanceUnit, (s: RunSession) => boolean]>([
    ['timed', 'km', 'mi', timedReps],
    ['timed', 'mi', 'km', timedReps],
    ['mile', 'km', 'mi', cruise],
    ['mile', 'mi', 'km', cruise],
  ])(
    'logs a run with %s reps sent in %s before the unit became %s',
    async (_, before, after, picked) => {
      const miles = milesPlan();
      const session = miles.weeks
        .flatMap((w) => w.sessions)
        .find((s): s is RunSession => s.kind === 'run' && countsForPaceCheck(s) && picked(s));
      if (session === undefined) throw new Error('expected a session with these reps');
      const t = setup(miles, { today: session.date });
      let n = 0;
      const watch = createWatchSync({
        plugin: {
          status: vi.fn(),
          requestAuthorization: vi.fn(),
          replaceAll: async ({ workouts }) => ({
            scheduled: workouts.map((w) => ({ sessionId: w.sessionId, planId: `p${n++}` })),
            missing: [],
          }),
        },
        storage: t.storage,
        now: () => new Date(),
        text: () => text,
      });
      await watch.sync([miles], session.date, [], [], before);
      await watch.sync([miles], session.date, [], [], after);

      const entries = Object.entries(loadSent(t.storage)).filter(
        ([, e]) => e.plannedId === plannedId(session),
      );
      expect(entries.map(([, e]) => e.workout)).toEqual([
        watchWorkout(session, 'outdoor', before),
        watchWorkout(session, 'outdoor', after),
      ]);
      expect(entries[0]?.[1].workout).not.toEqual(entries[1]?.[1].workout);
      const [planId, { workout }] = entries[0] as (typeof entries)[number];
      t.plugin.foundRuns.mockResolvedValue({
        runs: [
          {
            ...trackless,
            workoutId: 'w1',
            planId,
            end: endOn(session.date),
            steps: recorded(session, workout),
          },
        ],
        failed: 0,
        unreadable: [],
      });

      const result = await t.pass();
      expect(result.handledWorkoutIds).toEqual(['w1']);
      expect(result.handledPlanIds).toEqual(entries.map(([id]) => id));
      const log = logFor(result.plan, session.id);
      expect(log).toMatchObject({ status: 'done', runId: 'w1' });
      expect(log?.repKph).toHaveLength(pacedReps(session, 'mi').length);
    },
  );

  it('does not report waiting when the sent record is unreadable but no run is found', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const t = setup();
    t.findNothing();
    t.storage.setItem(SENT_KEY, 'not json');
    expect((await t.pass()).waiting).toBe(false);
    warn.mockRestore();
  });

  it('reports the workouts the watch could not read and still logs the runs it found', async () => {
    const t = setup();
    t.finds({ session: first, workoutId: 'w1' });
    t.failsToRead(2);
    const result = await t.pass();
    expect(result.failed).toBe(2);
    expect(logFor(result.plan, first.id)).toBeDefined();
    expect(result.handledWorkoutIds).toEqual(['w1']);
  });

  it('acks a workout the watch gave up on and reports it on the day it ended', async () => {
    const t = setup();
    t.givesUpOn({ workoutId: 'w1', end: endOn(first.date) });
    const result = await t.pass();
    expect(result.handledWorkoutIds).toEqual(['w1']);
    expect(result.notices).toEqual([unlogged('w1', first.date)]);
    expect(result.failed).toBe(0);
  });

  it('acks a workout the watch gave up on with an invalid end and reports it today', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const t = setup();
    t.givesUpOn({ workoutId: 'w1', end: 'not a date' });
    const result = await t.pass();
    warn.mockRestore();
    expect(result.handledWorkoutIds).toEqual(['w1']);
    expect(result.notices).toEqual([unlogged('w1', TODAY)]);
  });

  it('reports no failure when the watch read every workout', async () => {
    const t = setup();
    t.finds({ session: first, workoutId: 'w1' });
    expect((await t.pass()).failed).toBe(0);
  });

  it('does not report waiting when the sent record is readable', async () => {
    const t = setup();
    t.finds({ session: first, workoutId: 'w1' });
    expect((await t.pass()).waiting).toBe(false);
  });

  it('notifies a new pace suggestion instead of the effort question', async () => {
    const t = setup(handLogged(plan, fastLog(first)));
    expect(paceCheck(t.plan, TODAY)?.suggestion).toBeUndefined();
    t.finds({ session: second, workoutId: 'w2', offsetKph: 1 });
    const result = await t.pass();
    expect(paceCheck(result.plan, TODAY)?.suggestion?.direction).toBe('up');
    expect(result.notices).toEqual([
      {
        id: `run-${second.id}`,
        title: 'New pace suggestion',
        body: 'Your recent runs suggest faster paces. Have a look.',
        route: `#/today?date=${TODAY}`,
      },
    ]);
  });

  it('does not notify a suggestion that was already there before the pass', async () => {
    const t = setup(handLogged(plan, fastLog(first), fastLog(second)));
    expect(paceCheck(t.plan, TODAY)?.suggestion?.direction).toBe('up');
    t.finds({ session: third, workoutId: 'w3', offsetKph: 1 });
    const result = await t.pass();
    expect(result.notices.map((n) => n.title)).toEqual(['How did it feel?']);
  });

  it('asks for effort when a counted run has none', async () => {
    const t = setup();
    t.finds({ session: first, workoutId: 'w1' });
    const result = await t.pass();
    expect(result.notices).toEqual([
      {
        id: `run-${first.id}`,
        title: 'How did it feel?',
        body: 'Add the effort for your cruise kilometres.',
        route: `#/workout/${encodeURIComponent(first.id)}?date=${first.date}`,
      },
    ]);
  });

  it('posts nothing for an easy run', async () => {
    const t = setup();
    t.finds({ session: easy, workoutId: 'w1' });
    const result = await t.pass();
    expect(logFor(result.plan, easy.id)).toMatchObject({ status: 'done', where: 'outdoors' });
    expect(result.notices).toEqual([]);
  });

  it('keeps a treadmill run pending with its watch effort and notifies once', async () => {
    const t = setup();
    const indoor = watchWorkout(first, 'treadmill', 'km');
    t.finds({ session: first, workoutId: 'w1', workout: indoor, effort: 6 });
    const result = await t.pass();
    expect(result.plan).toBe(plan);
    expect(result.handledPlanIds).toEqual(['plan-w1']);
    expect(result.state.treadmill).toEqual([
      { planId: 'p1', plannedId: first.id, date: first.date, workoutId: 'w1', effort: 6 },
    ]);
    expect(result.notices).toEqual([
      {
        id: `run-${first.id}`,
        title: 'Log your treadmill run',
        body: 'Add the speeds you ran for your cruise kilometres.',
        route: `#/workout/${encodeURIComponent(first.id)}?date=${first.date}`,
      },
    ]);

    t.finds({ session: first, workoutId: 'w1', workout: indoor, effort: 6 });
    const again = await t.pass();
    expect(again.notices).toEqual([]);
    expect(again.state.treadmill).toEqual(result.state.treadmill);
  });

  it('a pending treadmill run uses the run date', async () => {
    const t = setup();
    const day = addDays(first.date, 1);
    t.finds({
      session: first,
      workoutId: 'w1',
      workout: watchWorkout(first, 'treadmill', 'km'),
      date: day,
    });
    const result = await t.pass();
    expect(result.state.treadmill).toEqual([
      { planId: 'p1', plannedId: first.id, date: day, workoutId: 'w1' },
    ]);
    expect(result.notices[0]?.route).toBe(`#/workout/${encodeURIComponent(first.id)}?date=${day}`);
  });

  it('keeps a treadmill run beside one that another plan had on the same session id', async () => {
    const t = setup();
    const left = { planId: 'old', plannedId: first.id, date: first.date, workoutId: 'w0' };
    saveImportState(t.storage, { fromWatch: [], treadmill: [left] });
    t.finds({ session: first, workoutId: 'w1', workout: watchWorkout(first, 'treadmill', 'km') });
    const result = await t.pass();
    expect(result.state.treadmill).toEqual([
      left,
      { planId: 'p1', plannedId: first.id, date: first.date, workoutId: 'w1' },
    ]);
    expect(result.notices.map((n) => n.title)).toEqual(['Log your treadmill run']);
  });

  it('refreshes the effort of a pending treadmill run', async () => {
    const t = setup();
    saveImportState(t.storage, {
      fromWatch: [],
      treadmill: [
        { planId: 'p1', plannedId: first.id, date: first.date, workoutId: 'w2', effort: 5 },
      ],
    });
    t.findNothing();
    t.ratings.set('w2', 7);
    const result = await t.pass();
    expect(result.state.treadmill).toEqual([
      { planId: 'p1', plannedId: first.id, date: first.date, workoutId: 'w2', effort: 7 },
    ]);
    expect(t.plugin.efforts).toHaveBeenCalledWith({ workoutIds: ['w2'] });
  });

  it('asks for the efforts of Watch and treadmill runs together', async () => {
    const t = setup();
    t.finds({ session: second, workoutId: 'w1' });
    await t.pass();
    saveImportState(t.storage, {
      ...(t.state as ImportState),
      treadmill: [{ planId: 'p1', plannedId: first.id, date: first.date, workoutId: 'w2' }],
    });
    await t.pass();
    expect(t.plugin.efforts).toHaveBeenLastCalledWith({ workoutIds: ['w1', 'w2'] });
  });

  it('reads no efforts for runs started in the Workout app', async () => {
    const t = setup();
    t.findsUnplanned('w1', endOn(first.date));
    await t.pass();
    expect(t.plugin.efforts).not.toHaveBeenCalled();
  });

  it('a run with an invalid end is acked and reported as not logged', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const t = setup();
    t.finds({ session: first, workoutId: 'w1', end: 'not a date' });
    const result = await t.pass();
    warn.mockRestore();
    expect(result.handledWorkoutIds).toEqual(['w1']);
    expect(result.notices).toEqual([unlogged('w1', TODAY)]);
    expect(logFor(result.plan, first.id)).toBeUndefined();
  });

  it('a run without a plan id is acknowledged and logs nothing', async () => {
    const t = setup();
    t.findsUnplanned('w1', endOn(first.date));
    const result = await t.pass();
    expect(result.handledWorkoutIds).toEqual(['w1']);
    expect(result.notices).toEqual([]);
    expect(result.plan).toBe(plan);
  });

  it('a changed nested field in the log ends Watch ownership', async () => {
    const t = setup();
    t.finds({ session: first, workoutId: 'w1' });
    await t.pass();
    const entry = logFor(t.plan, first.id) as SessionLog;
    const repKph = (entry.repKph ?? []).map((k, i) => (i === 0 ? k + 0.1 : k));
    t.plan = logSession(t.plan, { ...entry, repKph }, TODAY);
    t.findNothing();
    t.ratings.set('w1', 8);
    const result = await t.pass();
    expect(logFor(result.plan, first.id)).not.toHaveProperty('effort');
    expect(result.state.fromWatch).toEqual([]);
  });

  it('key order alone does not end Watch ownership', async () => {
    const t = setup();
    t.finds({ session: first, workoutId: 'w1' });
    await t.pass();
    const [item] = (t.state as ImportState).fromWatch;
    const entry = Object.fromEntries(Object.entries(item?.entry ?? {}).reverse());
    saveImportState(t.storage, {
      fromWatch: [{ ...(item as object), entry } as never],
      treadmill: [],
    });
    t.findNothing();
    t.ratings.set('w1', 8);
    const result = await t.pass();
    expect(logFor(result.plan, first.id)?.effort).toBe(8);
  });

  it('fills a later watch rating into the run after its imported move is undone', async () => {
    const [a, b] = plan.weeks[1]?.sessions.filter((s): s is RunSession => s.kind === 'run') ?? [];
    if (!a || !b) throw new Error('week 2 has fewer than two runs');
    const t = setup();
    t.finds({ session: b, workoutId: 'wb', date: a.date });
    const moved = await t.pass();
    expect(moved.moved).toHaveLength(1);
    // Undo restores the plan before the move and carries the log to b's planned day
    t.plan = carryLogByPlan(plan, t.plan);
    expect(logFor(t.plan, b.id)).toMatchObject({ date: b.date, status: 'done' });

    t.findNothing();
    t.ratings.set('wb', 7);
    const rated = await t.pass();
    expect(logFor(rated.plan, b.id)).toMatchObject({ date: b.date, effort: 7 });
    expect(logFor(rated.plan, a.id)).toBeUndefined();
  });

  it('fills a watch rating into a run done early after its imported move is undone', async () => {
    const week = plan.weeks.find((w) => w.startDate <= TODAY && TODAY < addDays(w.startDate, 7));
    const weekRuns = week?.sessions.filter((s): s is RunSession => s.kind === 'run') ?? [];
    const a = weekRuns.find((s) => s.date <= TODAY);
    const b = weekRuns.find((s) => s.date > TODAY);
    if (!a || !b) throw new Error('expected a run before and after today in its week');
    const t = setup();
    t.finds({ session: b, workoutId: 'wb', date: a.date });
    await t.pass();
    t.plan = carryLogByPlan(plan, t.plan);
    expect(logFor(t.plan, b.id)).toMatchObject({ date: b.date });

    t.findNothing();
    t.ratings.set('wb', 7);
    const rated = await t.pass();
    expect(logFor(rated.plan, b.id)).toMatchObject({ date: b.date, effort: 7 });
  });

  it('fills a later watch rating into an imported log', async () => {
    const t = setup();
    t.finds({ session: first, workoutId: 'w1' });
    await t.pass();
    expect(logFor(t.plan, first.id)).not.toHaveProperty('effort');

    t.findNothing();
    t.ratings.set('w1', 7);
    const rated = await t.pass();
    expect(logFor(rated.plan, first.id)).toMatchObject({
      effort: 7,
      repKph: pacedReps(first, 'km').map((r) => r.plannedKph),
    });
    expect(rated.state.fromWatch).toEqual([
      {
        plannedId: first.id,
        workoutId: 'w1',
        date: first.date,
        entry: logFor(rated.plan, first.id),
      },
    ]);

    t.ratings.set('w1', 8);
    const changed = await t.pass();
    expect(logFor(changed.plan, first.id)?.effort).toBe(8);
  });

  it('leaves effort alone once the runner changed it in Plan Says Run', async () => {
    const t = setup();
    t.finds({ session: first, workoutId: 'w1', effort: 7 });
    await t.pass();
    const entry = logFor(t.plan, first.id) as SessionLog;
    t.plan = logSession(t.plan, { ...entry, effort: 5 }, TODAY);

    t.findNothing();
    t.ratings.set('w1', 8);
    const result = await t.pass();
    expect(logFor(result.plan, first.id)?.effort).toBe(5);
    expect(result.state.fromWatch).toEqual([]);
    expect(result.notices).toEqual([]);
  });

  it('never fills effort into a hand-logged entry', async () => {
    const hand: SessionLog = {
      sessionId: easy.id,
      date: easy.date,
      status: 'done',
      where: 'outdoors',
    };
    const t = setup(handLogged(plan, hand));
    t.finds({ session: easy, workoutId: 'w1', effort: 7 });
    const result = await t.pass();
    // Linked to its run, with no effort filled in
    expect(logFor(result.plan, easy.id)).toEqual({ ...hand, runId: 'w1', runAttached: true });
    expect(result.handledWorkoutIds).toEqual(['w1']);
    expect(result.state.fromWatch).toEqual([]);
    expect(result.notices).toEqual([]);
  });

  it('reports a moved session', async () => {
    const t = setup();
    const early = addDays(midweek.date, -1);
    t.finds({ session: midweek, workoutId: 'w1', date: early, effort: 4 });
    const result = await t.pass();
    const slot = midweek.id.slice(`${midweek.date}-run-`.length);
    const movedId = `${early}-run-${slot}`;
    expect(result.moved).toEqual([{ sessionId: movedId, fromDate: midweek.date }]);
    expect(logFor(result.plan, movedId)).toMatchObject({ date: early, status: 'done', effort: 4 });
    expect(result.state.fromWatch).toEqual([
      { plannedId: midweek.id, workoutId: 'w1', date: early, entry: logFor(result.plan, movedId) },
    ]);
  });

  it('never fills a rating into a log the runner replaced', async () => {
    const t = setup();
    t.finds({ session: first, workoutId: 'w1' });
    await t.pass();
    const hand: SessionLog = {
      sessionId: first.id,
      date: first.date,
      status: 'done',
      where: 'outdoors',
    };
    t.plan = logSession(t.plan, hand, TODAY);

    t.findNothing();
    t.ratings.set('w1', 7);
    const result = await t.pass();
    expect(logFor(result.plan, first.id)).toEqual(hand);
    expect(result.state.fromWatch).toEqual([]);
  });

  it('never fills a rating into a log the runner marked skipped', async () => {
    const t = setup();
    t.finds({ session: easy, workoutId: 'w1' });
    await t.pass();
    const skipped: SessionLog = {
      sessionId: easy.id,
      date: easy.date,
      status: 'skipped',
      skipReason: 'ill',
    };
    t.plan = logSession(t.plan, skipped, TODAY);

    t.findNothing();
    t.ratings.set('w1', 7);
    const result = await t.pass();
    expect(logFor(result.plan, easy.id)).toEqual(skipped);
    expect(result.state.fromWatch).toEqual([]);
  });

  it('acks a run with malformed data and tells the runner it was not logged', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const t = setup();
    t.finds(
      {
        session: first,
        workoutId: 'w1',
        planIds: ['p1', 'p2'],
        native: { steps: [{ durationS: -1, distanceM: 0 }] },
      },
      { session: easy, workoutId: 'w2' },
    );
    const result = await t.pass();
    // Once for the log, once for the record kept without its steps
    expect(warn).toHaveBeenCalledTimes(2);
    warn.mockRestore();
    expect(logFor(result.plan, first.id)).toBeUndefined();
    expect(logFor(result.plan, easy.id)).toMatchObject({ status: 'done' });
    expect(result.records.map((r) => r.id)).toEqual(['w1', 'w2']);
    expect(result.records[0]?.steps).toBeUndefined();
    expect(result.notices).toContainEqual(unlogged('w1', first.date));
    expect(result.handledWorkoutIds).toEqual(['w1', 'w2']);
    expect(result.handledPlanIds).toEqual(expect.arrayContaining(['p1', 'p2', 'plan-w2']));
  });

  it('notifies a suggestion that changed direction', async () => {
    const t = setup(handLogged(plan, fastLog(first)));
    t.finds({ session: second, workoutId: 'w2', offsetKph: 1 });
    await t.pass();
    expect(paceCheck(t.plan, TODAY)?.suggestion?.direction).toBe('up');

    t.finds({ session: third, workoutId: 'w3', effort: 10 });
    t.ratings.set('w2', 10);
    const result = await t.pass();
    expect(paceCheck(result.plan, TODAY)?.suggestion?.direction).toBe('down');
    expect(result.notices).toEqual([
      {
        id: `run-${second.id}`,
        title: 'New pace suggestion',
        body: 'Your recent runs suggest slower paces. Have a look.',
        route: `#/today?date=${TODAY}`,
      },
    ]);
  });

  it('notifies a pace suggestion that a later watch rating brings up', async () => {
    const t = setup(handLogged(plan, fastLog(first)));
    t.finds({ session: second, workoutId: 'w2' });
    await t.pass();
    expect(paceCheck(t.plan, TODAY)?.suggestion).toBeUndefined();

    t.findNothing();
    t.ratings.set('w2', 3);
    const result = await t.pass();
    expect(paceCheck(result.plan, TODAY)?.suggestion?.direction).toBe('up');
    expect(result.notices).toEqual([
      {
        id: `run-${second.id}`,
        title: 'New pace suggestion',
        body: 'Your recent runs suggest faster paces. Have a look.',
        route: `#/today?date=${TODAY}`,
      },
    ]);
  });

  it('posts nothing for a later watch rating that changes no verdict', async () => {
    const t = setup(handLogged(plan, fastLog(first)));
    t.finds({ session: second, workoutId: 'w2' });
    await t.pass();

    t.findNothing();
    t.ratings.set('w2', 6);
    const result = await t.pass();
    expect(logFor(result.plan, second.id)?.effort).toBe(6);
    expect(paceCheck(result.plan, TODAY)?.suggestion).toBeUndefined();
    expect(result.notices).toEqual([]);
  });

  it('tells the runner about a run whose session is gone and marks it handled', async () => {
    const t = setup();
    const gone = { ...first, id: '2000-01-01-run-0' };
    t.finds({ session: gone, workoutId: 'w1', planIds: ['p1', 'p2'] });
    const result = await t.pass();
    expect(result.plan).toBe(plan);
    expect(result.notices).toEqual([unlogged('w1', first.date)]);
    expect(result.handledWorkoutIds).toEqual(['w1']);
    expect([...result.handledPlanIds].sort()).toEqual(['p1', 'p2']);
  });

  it('logs a run on its planned day when the day it was run is in another week', async () => {
    const t = setup();
    t.finds({ session: easy, workoutId: 'w2', date: addDays(easy.date, 7), effort: 4 });
    const result = await t.pass();
    expect(logFor(result.plan, easy.id)).toMatchObject({ date: easy.date, effort: 4 });
    expect(result.moved).toEqual([]);
    expect(result.notices).toEqual([]);
    expect(result.handledWorkoutIds).toEqual(['w2']);
  });
});

describe('importPass runs that are already stored', () => {
  const stored = { storedIds: new Set(['w1']) };

  it('acknowledges a stored run without a sent workout quietly', async () => {
    const t = setup();
    t.finds({ session: first, workoutId: 'w1', planIds: ['p1'] });
    t.storage.setItem(SENT_KEY, '{}');
    const result = await t.pass(stored);
    expect(result.handledWorkoutIds).toEqual(['w1']);
    expect(result.notices).toEqual([]);
    expect(result.records).toEqual([]);
    expect(result.plan).toBe(plan);
  });

  it('keeps the stored record of a run started in the Workout app', async () => {
    const t = setup();
    t.findsUnplanned('w1', endOn(first.date));
    const result = await t.pass(stored);
    expect(result.handledWorkoutIds).toEqual(['w1']);
    expect(result.notices).toEqual([]);
    expect(result.records).toEqual([]);
  });

  it('leaves the stored record of a run as it is when the import now has its ascent', async () => {
    const t = setup();
    t.findsUnplanned('w1', endOn(first.date), { ascentM: 120 });
    const result = await t.pass(stored);
    expect(result.handledWorkoutIds).toEqual(['w1']);
    expect(result.records).toEqual([]);
  });

  it('keeps the stored record in a record-only pass', async () => {
    const t = setup();
    t.finds({ session: first, workoutId: 'w1' });
    const result = await t.pass({ ...stored, recordOnly: true });
    expect(result.handledWorkoutIds).toEqual(['w1']);
    expect(result.records).toEqual([]);
  });

  it('acknowledges a stored run whose plan stayed unreadable quietly', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const t = setup();
    t.givesUpOn({
      workoutId: 'w1',
      end: endOn(first.date),
      start: endOn(first.date),
      distanceM: 5000,
      movingS: 1800,
      elapsedS: 1800,
    });
    const result = await t.pass(stored);
    warn.mockRestore();
    expect(result.handledWorkoutIds).toEqual(['w1']);
    expect(result.notices).toEqual([]);
    expect(result.records).toEqual([]);
  });

  it('acknowledges a stored run whose end is not a date quietly', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const t = setup();
    t.finds({ session: first, workoutId: 'w1', end: 'not a date' });
    const result = await t.pass(stored);
    warn.mockRestore();
    expect(result.handledWorkoutIds).toEqual(['w1']);
    expect(result.notices).toEqual([]);
  });

  it('still logs a stored run that has a sent workout', async () => {
    const t = setup();
    t.finds({ session: first, workoutId: 'w1' });
    const result = await t.pass(stored);
    expect(result.handledWorkoutIds).toEqual(['w1']);
    expect(logFor(result.plan, first.id)?.runId).toBe('w1');
    expect(result.records.map((r) => r.id)).toEqual(['w1']);
  });

  it('still waits for a stored run while the sent record is unreadable', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const t = setup();
    t.finds({ session: first, workoutId: 'w1' });
    t.storage.setItem(SENT_KEY, 'not json');
    const result = await t.pass(stored);
    warn.mockRestore();
    expect(result.handledWorkoutIds).toEqual([]);
    expect(result.waiting).toBe(true);
  });

  it('still reports a run that is not stored', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const t = setup();
    t.finds({ session: first, workoutId: 'w2', planIds: ['p2'] });
    t.storage.setItem(SENT_KEY, '{}');
    const result = await t.pass(stored);
    warn.mockRestore();
    expect(result.handledWorkoutIds).toEqual(['w2']);
    expect(result.notices).toEqual([unlogged('w2', first.date)]);
    expect(result.records).toHaveLength(1);
  });
});

describe('importPass run records', () => {
  const measured = {
    start: '2026-01-01T00:00:00Z',
    distanceM: 5000,
    movingS: 1500,
    elapsedS: 1600,
    track: [
      { t: 0, d: 0, hr: 120 },
      { t: 5, d: 15, hr: 130 },
      { t: 10, d: 31 },
    ],
  };

  it('makes a record for a logged outdoor run, with the planned snapshot and the run id in the log', async () => {
    const t = setup();
    t.finds({ session: first, workoutId: 'w1', effort: 6, native: measured });
    const result = await t.pass();
    const log = logFor(result.plan, first.id);
    expect(log?.runId).toBe('w1');
    const steps = recorded(first, watchWorkout(first, 'outdoor', 'km'));
    expect(result.records).toEqual([
      {
        id: 'w1',
        source: { bundleId: 'com.apple.health' },
        start: measured.start,
        end: endOn(first.date),
        date: first.date,
        location: 'outdoor',
        distanceM: 5000,
        movingS: 1500,
        elapsedS: 1600,
        effort: 6,
        steps,
        planned: { ...plannedSnapshot(first, log), shape: shapeBars(first, plan.profile) },
        track: measured.track,
      },
    ]);
    expect(result.records[0]?.planned?.reps.every((r) => r.kph !== undefined)).toBe(true);
  });

  it('makes a record for a treadmill run with a snapshot without speeds', async () => {
    const t = setup();
    t.finds({
      session: first,
      workoutId: 'w1',
      workout: watchWorkout(first, 'treadmill', 'km'),
      native: { indoor: true },
    });
    const result = await t.pass();
    expect(result.records).toHaveLength(1);
    expect(result.records[0]).toMatchObject({ id: 'w1', location: 'indoor' });
    expect(result.records[0]?.planned).toEqual({
      nameId: first.nameId,
      where: 'treadmill',
      reps: pacedReps(first, 'km').map((r) => ({ band: r.band })),
      shape: shapeBars(first, plan.profile),
    });
  });

  it('makes a record without a snapshot for a run started in the Workout app, logs nothing and raises no notice', async () => {
    const t = setup();
    t.findsUnplanned('w1', endOn(first.date), measured);
    const result = await t.pass();
    expect(result.plan).toBe(plan);
    expect(result.notices).toEqual([]);
    expect(result.handledWorkoutIds).toEqual(['w1']);
    expect(result.records).toEqual([
      {
        id: 'w1',
        source: { bundleId: 'com.apple.health' },
        start: measured.start,
        end: endOn(first.date),
        date: first.date,
        location: 'outdoor',
        distanceM: 5000,
        movingS: 1500,
        elapsedS: 1600,
        track: measured.track,
      },
    ]);
  });

  it('records the source app label, never the Apple device name', async () => {
    const t = setup();
    t.findsUnplanned('w1', endOn(first.date), {
      source: { bundleId: 'com.apple.health.X', name: 'Ann’s Apple Watch' },
    });
    const result = await t.pass();
    expect(result.records[0]?.source).toEqual({ bundleId: 'com.apple.health.X' });
    expect(JSON.stringify(result)).not.toContain('Ann');
  });

  it('records every run and logs none in record-only mode', async () => {
    const t = setup();
    t.finds({ session: first, workoutId: 'w1', effort: 6 });
    const result = await t.pass({ recordOnly: true });
    expect(result.records).toHaveLength(1);
    expect(result.records[0]?.planned).toBeUndefined();
    expect(result.plan).toBe(plan);
    expect(result.notices).toEqual([]);
    expect(result.handledWorkoutIds).toEqual(['w1']);
  });

  it('clips a source longer than the record allows', async () => {
    const t = setup();
    t.findsUnplanned('w1', endOn(first.date), {
      source: { bundleId: `org.example.${'b'.repeat(150)}`, name: 'a'.repeat(150) },
    });
    const result = await t.pass();
    expect(result.records[0]?.source).toEqual({
      bundleId: `org.example.${'b'.repeat(150)}`.slice(0, 100),
      app: 'a'.repeat(100),
    });
  });

  it('changes no plan and raises no notice in record-only mode', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const t = setup();
    t.finds({ session: first, workoutId: 'w1' });
    await t.pass();
    expect(t.state?.fromWatch).toHaveLength(1);
    const start = t.plan;
    // A rating for the run logged earlier, a workout the watch gave up on and one whose end is
    // not a date
    t.ratings.set('w1', 7);
    t.finds({ session: second, workoutId: 'w2', end: 'not a date' });
    t.givesUpOn({ workoutId: 'w3', end: endOn(first.date) });
    const result = await t.pass({ recordOnly: true });
    warn.mockRestore();
    expect(result.plan).toBe(start);
    expect(result.notices).toEqual([]);
    expect([...result.handledWorkoutIds].sort()).toEqual(['w2', 'w3']);
  });

  it("makes a record for a run it couldn't log", async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const t = setup();
    // One whose session is gone, one with no sent entry
    const gone = { ...first, id: '2000-01-01-run-0' };
    t.finds({ session: gone, workoutId: 'w2' });
    const noEntry = await setupWithoutEntry();
    const result = await t.pass();
    warn.mockRestore();
    expect(result.notices).toEqual([unlogged('w2', first.date)]);
    expect(result.records).toHaveLength(1);
    expect(result.records[0]).toMatchObject({ id: 'w2', date: first.date });
    expect(result.records[0]?.planned).toBeUndefined();
    expect(noEntry.notices).toEqual([unlogged('w1', first.date)]);
    expect(noEntry.records.map((r) => r.id)).toEqual(['w1']);
    expect(noEntry.records[0]?.planned).toBeUndefined();
  });

  // A finished 5 km a watch gave up on: its plan stayed unreadable
  const gaveUp = (workoutId: string, date: IsoDate) => {
    const end = endOn(date);
    const start = new Date(Date.parse(end) - 1_800_000).toISOString();
    return { workoutId, start, end, distanceM: 5000, movingS: 1800, elapsedS: 1800 };
  };

  it('records a workout the watch gave up on, with its notice', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const t = setup();
    t.givesUpOn(gaveUp('w1', first.date));
    const result = await t.pass();
    warn.mockRestore();
    expect(result.handledWorkoutIds).toEqual(['w1']);
    expect(result.notices).toEqual([unlogged('w1', first.date)]);
    expect(result.records).toHaveLength(1);
    expect(result.records[0]).toMatchObject({ id: 'w1', date: first.date, distanceM: 5000 });
    expect(result.records[0]?.planned).toBeUndefined();
  });

  it('records a workout the watch gave up on in record-only mode, without a notice', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const t = setup();
    t.givesUpOn(gaveUp('w1', first.date));
    const result = await t.pass({ recordOnly: true });
    warn.mockRestore();
    expect(result.handledWorkoutIds).toEqual(['w1']);
    expect(result.notices).toEqual([]);
    expect(result.records.map((r) => [r.id, r.date])).toEqual([['w1', first.date]]);
  });

  it('makes no record for a workout the watch gave up on whose end is not a date', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const t = setup();
    t.givesUpOn({ workoutId: 'w1', end: 'not a date' });
    const result = await t.pass();
    warn.mockRestore();
    expect(result.handledWorkoutIds).toEqual(['w1']);
    expect(result.records).toEqual([]);
  });

  it("uses the workout's indoor flag for the record's location", async () => {
    const t = setup();
    t.findsUnplanned('w1', endOn(first.date), { indoor: true });
    expect((await t.pass()).records[0]?.location).toBe('indoor');
    t.finds({ session: easy, workoutId: 'w2', native: { indoor: true } });
    expect((await t.pass()).records[0]?.location).toBe('indoor');
  });

  it('snapshots the logged session for a run whose session was already logged', async () => {
    const t = setup(handLogged(plan, fastLog(first)));
    t.finds({ session: first, workoutId: 'w1' });
    const result = await t.pass();
    expect(result.records[0]?.planned).toEqual({
      ...plannedSnapshot(first, fastLog(first)),
      shape: shapeBars(first, plan.profile),
    });
  });

  it('links an already logged run to its record', async () => {
    const t = setup(handLogged(plan, fastLog(first)));
    t.finds({ session: first, workoutId: 'w1' });
    const result = await t.pass();
    expect(logFor(result.plan, first.id)).toEqual({
      ...fastLog(first),
      runId: 'w1',
      runAttached: true,
    });
    expect(result.handledWorkoutIds).toEqual(['w1']);
  });

  it('never relinks a log that already names another run', async () => {
    const start = handLogged(plan, { ...fastLog(first), runId: 'w0' });
    const t = setup(start);
    t.finds({ session: first, workoutId: 'w1' });
    const result = await t.pass();
    expect(result.plan).toBe(start);
    expect(logFor(result.plan, first.id)?.runId).toBe('w0');
  });

  it('links no log to a run whose record could not be kept', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const start = handLogged(plan, fastLog(first));
    const t = setup(start);
    t.finds({ session: first, workoutId: 'w1', native: { start: '2099-01-01T00:00:00Z' } });
    const result = await t.pass();
    warn.mockRestore();
    expect(result.records).toEqual([]);
    expect(logFor(result.plan, first.id)?.runId).toBeUndefined();
  });

  it('logs a run whose record could not be kept without a run id', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const t = setup();
    t.finds({ session: first, workoutId: 'w1', native: { start: '2099-01-01T00:00:00Z' } });
    const result = await t.pass();
    warn.mockRestore();
    expect(result.records).toEqual([]);
    const log = logFor(result.plan, first.id);
    expect(log?.status).toBe('done');
    expect(log).not.toHaveProperty('runId');
    expect(result.state.fromWatch[0]?.entry).toEqual(log);
  });

  it('acknowledges a run whose record is invalid without a record', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const t = setup();
    t.findsUnplanned('w1', endOn(first.date), { start: '2099-01-01T00:00:00Z' });
    const result = await t.pass();
    expect(warn).toHaveBeenCalledOnce();
    expect(warn.mock.calls[0]?.[0]).toEqual(expect.stringContaining('w1'));
    warn.mockRestore();
    expect(result.handledWorkoutIds).toEqual(['w1']);
    expect(result.records).toEqual([]);
  });

  it('rounds a fractional effort half up for the record and the log', async () => {
    const warn = vi.spyOn(console, 'warn');
    const t = setup();
    t.finds({ session: first, workoutId: 'w1', effort: 6.5 });
    const result = await t.pass();
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
    expect(logFor(result.plan, first.id)?.effort).toBe(7);
    expect(result.records[0]?.effort).toBe(7);
  });

  it('keeps the run and its log without an effort outside 1 to 10', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const t = setup();
    t.finds({ session: first, workoutId: 'w1', effort: 11 });
    const result = await t.pass();
    // Without the rating, which is a health value
    expect(warn).toHaveBeenCalledWith('Dropping the effort of the run w1');
    warn.mockRestore();
    expect(logFor(result.plan, first.id)).toMatchObject({ status: 'done', runId: 'w1' });
    expect(logFor(result.plan, first.id)?.effort).toBeUndefined();
    expect(result.records).toHaveLength(1);
    expect(result.records[0]?.effort).toBeUndefined();
    expect(result.notices).not.toContainEqual(unlogged('w1', first.date));
  });

  it('keeps a track point without its heart rate when the rate is implausible', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const t = setup();
    const track = [
      { t: 0, d: 0, hr: 120 },
      { t: 5, d: 15, hr: 260 },
      { t: 10, d: 31, hr: 130 },
    ];
    t.findsUnplanned('w1', endOn(first.date), { ...measured, track });
    const result = await t.pass();
    warn.mockRestore();
    expect(result.records[0]?.track).toEqual([
      { t: 0, d: 0, hr: 120 },
      { t: 5, d: 15 },
      { t: 10, d: 31, hr: 130 },
    ]);
  });

  it('keeps the record without its track when the track is invalid', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const t = setup();
    const track = [
      { t: 5, d: 0 },
      { t: 0, d: 10 },
    ];
    t.findsUnplanned('w1', endOn(first.date), { ...measured, track });
    const result = await t.pass();
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
    expect(result.records).toHaveLength(1);
    expect(result.records[0]).toMatchObject({ id: 'w1', distanceM: 5000, track: [] });
  });

  it('keeps the ascent and descent Health has on the record', async () => {
    const t = setup();
    t.findsUnplanned('w1', endOn(first.date), { ...measured, ascentM: 120, descentM: 118 });
    const result = await t.pass();
    expect(result.records[0]).toMatchObject({ ascentM: 120, descentM: 118 });
  });

  it('makes a record without climbing when Health has none', async () => {
    const t = setup();
    t.findsUnplanned('w1', endOn(first.date), measured);
    const result = await t.pass();
    expect(result.records[0]).not.toHaveProperty('ascentM');
    expect(result.records[0]).not.toHaveProperty('descentM');
  });

  it('keeps the run without its climbing when the climbing is invalid', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const t = setup();
    t.findsUnplanned('w1', endOn(first.date), { ...measured, ascentM: -5, descentM: 40 });
    const result = await t.pass();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('without its climbing'));
    warn.mockRestore();
    expect(result.records[0]?.id).toBe('w1');
    expect(result.records[0]).not.toHaveProperty('ascentM');
    expect(result.records[0]).not.toHaveProperty('descentM');
  });

  it('keeps a run whose track and climbing are both invalid', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const t = setup();
    const track = [
      { t: 5, d: 10 },
      { t: 3, d: 20 },
    ];
    t.findsUnplanned('w1', endOn(first.date), { ...measured, track, ascentM: Infinity });
    const result = await t.pass();
    warn.mockRestore();
    expect(result.records[0]?.track).toEqual([]);
    expect(result.records[0]).not.toHaveProperty('ascentM');
  });

  // A found run with no sent entry
  async function setupWithoutEntry() {
    const t = setup();
    t.finds({ session: first, workoutId: 'w1', planIds: ['p1'] });
    t.storage.setItem(SENT_KEY, '{}');
    return t.pass();
  }
});

describe('gatherImport', () => {
  it('sends the sent record without the language, as the server reads it', async () => {
    const storage = memoryStorage();
    const entry = { plannedId: plannedId(first), workout: watchWorkout(first, 'treadmill', 'km') };
    storage.setItem(SENT_KEY, JSON.stringify({ p1: { ...entry, language: 'en' } }));
    const plugin = {
      foundRuns: vi.fn(async () => ({ runs: [], failed: 0, unreadable: [] })),
      efforts: vi.fn(async () => ({ efforts: [] })),
    };
    const { input } = await gatherImport({ plugin, storage, unsaved: undefined }, TODAY, false);
    expect(input.sent).toStrictEqual({ p1: entry });
  });

  it('reads the import state the store has not written yet over the stored one', async () => {
    const storage = memoryStorage();
    saveImportState(storage, { fromWatch: [], treadmill: [] });
    const unsaved: ImportState = {
      fromWatch: [],
      treadmill: [{ planId: 'p1', plannedId: 'run-1', date: TODAY, workoutId: 'w2' }],
    };
    const plugin = {
      foundRuns: vi.fn(async () => ({ runs: [], failed: 0, unreadable: [] })),
      efforts: vi.fn(async () => ({ efforts: [] })),
    };
    const { input } = await gatherImport({ plugin, storage, unsaved }, TODAY, false);
    expect(input.treadmill).toEqual(unsaved.treadmill);
    expect(plugin.efforts).toHaveBeenCalledWith({ workoutIds: ['w2'] });
  });
});
