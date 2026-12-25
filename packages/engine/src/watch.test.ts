import { describe, expect, it } from 'vitest';
import { chainEnd, followOn } from './chain.js';
import { hotDay } from './conditions.js';
import { InvalidRequestError } from './errors.js';
import { benchmarkRequest } from './fixtures/requests.js';
import { RUNNERS } from './fixtures/runners.js';
import { addDays } from './dates.js';
import { generatePlan } from './generate.js';
import { pacedReps, plannedKph, plannedSteps, stepPace } from './log.js';
import { runWalkSession } from './runwalk.js';
import type { Plan, RunSession, Session, SessionLog, Step } from './types.js';
import { isStepLabel, runsAhead, watchSchedule, watchWorkout } from './watch.js';

const plan = generatePlan(benchmarkRequest());
const runs = plan.weeks.flatMap((w) => w.sessions).filter((s): s is RunSession => s.kind === 'run');
const banded = runs.find((s) => pacedReps(s, 'km').length > 0) as RunSession;
const bandedStep = (s: RunSession): Step => plannedSteps(s).find((x) => stepPace(x)) as Step;

const effort = 2 as const;
const run = (extra: Partial<Step> = {}, target: Step['target'] = { effort }): Step => ({
  kind: 'run',
  goal: { type: 'time', seconds: 600 },
  target,
  ...extra,
});
const session = (over: Partial<RunSession>): RunSession => ({
  kind: 'run',
  id: banded.id,
  date: banded.date,
  templateId: banded.templateId,
  nameId: banded.nameId,
  purpose: banded.purpose,
  quality: false,
  effort: 2,
  why: [],
  estimatedDurationS: 600,
  blocks: [],
  ...over,
});
const ceiling = { effort, paceCeiling: 370 };

describe('watchWorkout', () => {
  it('maps run steps to work and walk/recover steps to recovery', () => {
    const s = session({
      blocks: [
        {
          repeat: 2,
          steps: [run(), run({ kind: 'walk' }), run({ kind: 'recover' })],
        },
      ],
    });
    const steps = watchWorkout(s, 'outdoor', 'km').blocks[0]?.steps.map((x) => x.purpose);
    expect(steps).toEqual(['work', 'recovery', 'recovery']);
  });

  it('puts a speed alert with the pace band in km/h on banded steps outdoors', () => {
    const pace = stepPace(bandedStep(banded)) as { fast: number; slow: number };
    const steps = watchWorkout(banded, 'outdoor', 'km').blocks.flatMap((b) => b.steps);
    const alerted = steps.find((x) => x.speedAlert);
    expect(alerted?.speedAlert).toEqual({ minKph: 3600 / pace.slow, maxKph: 3600 / pace.fast });
  });

  it('gives easy, recovery and ceiling-only steps no alert', () => {
    const s = session({
      warmup: run({}, ceiling),
      blocks: [{ repeat: 1, steps: [run(), run({ kind: 'recover' })] }],
      cooldown: run(),
    });
    const w = watchWorkout(s, 'outdoor', 'km');
    const all = [w.warmup, ...w.blocks.flatMap((b) => b.steps), w.cooldown];
    expect(all.every((x) => x !== undefined && x.speedAlert === undefined)).toBe(true);
  });

  it('sends treadmill sessions indoors with no alerts and km/h in the names', () => {
    const pace = stepPace(bandedStep(banded)) as { fast: number; slow: number };
    const s = session({
      blocks: [{ repeat: 1, steps: [bandedStep(banded), run({ kind: 'recover' })] }],
    });
    const w = watchWorkout(s, 'treadmill', 'km');
    const steps = w.blocks.flatMap((b) => b.steps);
    expect(w.location).toBe('indoor');
    expect(steps.every((x) => x.speedAlert === undefined)).toBe(true);
    expect(steps.map((x) => x.label)).toStrictEqual([
      { step: 'run', kph: plannedKph(pace, 'km'), unit: 'km' },
      { step: 'walk' },
    ]);
  });

  it('gives ceiling-only steps their highest speed on the treadmill', () => {
    const s = session({
      warmup: run({}, ceiling),
      blocks: [{ repeat: 1, steps: [run({}, ceiling)] }],
    });
    const w = watchWorkout(s, 'treadmill', 'km');
    expect(w.warmup?.label).toStrictEqual({ step: 'warmup', maxKph: 3600 / 370, unit: 'km' });
    expect(w.blocks[0]?.steps[0]?.label).toStrictEqual({
      step: 'run',
      maxKph: 3600 / 370,
      unit: 'km',
    });
  });

  it('gives treadmill speeds in mph in miles', () => {
    const pace = stepPace(bandedStep(banded)) as { fast: number; slow: number };
    const s = session({
      warmup: run({}, ceiling),
      blocks: [{ repeat: 1, steps: [bandedStep(banded), run({ kind: 'recover' })] }],
    });
    const w = watchWorkout(s, 'treadmill', 'mi');
    expect(w.warmup?.label).toStrictEqual({ step: 'warmup', maxKph: 3600 / 370, unit: 'mi' });
    expect(w.blocks[0]?.steps.map((x) => x.label)).toStrictEqual([
      { step: 'run', kph: plannedKph(pace, 'mi'), unit: 'mi' },
      { step: 'walk' },
    ]);
  });

  it('marks distance goals of whole half miles in miles, keeping their metres', () => {
    const metres = [1609.344, 804.672, 5.5 * 1609.344, 800, 1000, 5000];
    const s = session({
      blocks: [
        {
          repeat: 1,
          steps: [...metres.map((m) => run({ goal: { type: 'distance', metres: m } })), run()],
        },
      ],
    });
    const steps = watchWorkout(s, 'outdoor', 'mi').blocks[0]?.steps ?? [];
    expect(steps.map((x) => x.goalUnit)).toEqual(['mi', 'mi', 'mi', ...Array(4).fill(undefined)]);
    for (const x of steps.slice(3)) expect(x).not.toHaveProperty('goalUnit');
    expect(steps.map((x) => x.goal)).toEqual(s.blocks[0]?.steps.map((x) => x.goal));
    for (const x of watchWorkout(s, 'outdoor', 'km').blocks[0]?.steps ?? []) {
      expect(x).not.toHaveProperty('goalUnit');
    }
  });

  it("keeps a run-walk session's repeats and purposes, with no alerts", () => {
    const runWalk = runWalkSession({
      weekIndex: 0,
      date: '2026-12-01',
      slot: 1,
      longer: false,
      profile: { vdotEstimated: false, planBy: 'time' },
    });
    const w = watchWorkout(runWalk, 'outdoor', 'km');
    expect(w.blocks.map((b) => b.repeat)).toEqual(runWalk.blocks.map((b) => b.repeat));
    const steps = w.blocks.flatMap((b) => b.steps);
    expect(steps.map((x) => x.purpose)).toEqual(
      runWalk.blocks.flatMap((b) => b.steps).map((x) => (x.kind === 'run' ? 'work' : 'recovery')),
    );
    expect(steps.every((x) => x.speedAlert === undefined)).toBe(true);
  });

  it('alerts only on the banded segments of a long run', () => {
    const long = runs.find(
      (s) =>
        s.templateId !== 'run-walk' &&
        plannedSteps(s).some((x) => stepPace(x)) &&
        plannedSteps(s).some((x) => !stepPace(x)),
    ) as RunSession;
    expect(long).toBeDefined();
    const w = watchWorkout(long, 'outdoor', 'km');
    const out = [w.warmup, ...w.blocks.flatMap((b) => b.steps), w.cooldown];
    const src = [long.warmup, ...long.blocks.flatMap((b) => b.steps), long.cooldown];
    expect(out.map((x) => x?.speedAlert !== undefined)).toEqual(
      src.map((x) => x !== undefined && stepPace(x) !== undefined),
    );
  });

  it('copies goals, repeats, the session name, id and date unchanged', () => {
    const w = watchWorkout(banded, 'outdoor', 'km');
    expect(w).toMatchObject({
      sessionId: banded.id,
      date: banded.date,
      nameId: banded.nameId,
      location: 'outdoor',
    });
    expect(w.warmup?.label).toStrictEqual({ step: 'warmup' });
    expect(w.cooldown?.label).toStrictEqual({ step: 'cooldown' });
    expect(w.warmup?.goal).toEqual(banded.warmup?.goal);
    expect(w.blocks.map((b) => [b.repeat, b.steps.map((x) => x.goal)])).toEqual(
      banded.blocks.map((b) => [b.repeat, b.steps.map((x) => x.goal)]),
    );
  });

  it('refuses a session with no steps, a zero repeat or a non-positive goal', () => {
    const bad = (s: RunSession) => () => watchWorkout(s, 'outdoor', 'km');
    expect(bad(session({}))).toThrow(InvalidRequestError);
    expect(bad(session({ blocks: [{ repeat: 0, steps: [run()] }] }))).toThrow(InvalidRequestError);
    expect(bad(session({ blocks: [{ repeat: 1.5, steps: [run()] }] }))).toThrow(
      InvalidRequestError,
    );
    const goal = (g: Step['goal']) =>
      session({ blocks: [{ repeat: 1, steps: [run({ goal: g })] }] });
    expect(bad(goal({ type: 'time', seconds: 0 }))).toThrow(InvalidRequestError);
    expect(bad(goal({ type: 'distance', metres: Number.NaN }))).toThrow(InvalidRequestError);
  });

  it('refuses a block with no steps', () => {
    const s = session({ warmup: run(), blocks: [{ repeat: 1, steps: [] }] });
    expect(() => watchWorkout(s, 'outdoor', 'km')).toThrow(InvalidRequestError);
  });

  it('accepts an open-goal step and copies it unchanged', () => {
    const pace = { fast: 300, slow: 320 };
    const open = run({ goal: { type: 'open' } }, { effort, pace });
    const s = session({ blocks: [{ repeat: 1, steps: [open] }] });
    const step = watchWorkout(s, 'outdoor', 'km').blocks[0]?.steps[0];
    expect(step?.goal).toEqual({ type: 'open' });
    expect(step?.speedAlert).toEqual({ minKph: 3600 / 320, maxKph: 3600 / 300 });
  });

  it('maps every run session of the benchmark plan in both modes without throwing', () => {
    for (const s of runs) {
      for (const mode of ['outdoor', 'treadmill'] as const) {
        expect(() => watchWorkout(s, mode, 'km')).not.toThrow();
      }
    }
  });
});

describe('isStepLabel', () => {
  it.each([
    { step: 'warmup' },
    { step: 'recover' },
    { step: 'run', kph: 11.7, unit: 'km' },
    { step: 'cooldown', maxKph: 9.656064, unit: 'mi' },
  ])('accepts %o', (label) => {
    expect(isStepLabel(label)).toBe(true);
  });

  it.each([
    undefined,
    null,
    'run',
    { step: 'sprint' },
    { step: 'run', kph: 11.7 },
    { step: 'run', unit: 'km' },
    { step: 'run', kph: 11.7, unit: 'm' },
    { step: 'run', kph: 11.7, maxKph: 12, unit: 'km' },
    { step: 'run', kph: Number.NaN, unit: 'km' },
    { step: 'run', maxKph: Infinity, unit: 'km' },
    { step: 'run', kph: '11.7', unit: 'km' },
    { step: 'run', kph: 0, unit: 'km' },
    { step: 'run', maxKph: -9, unit: 'km' },
  ])('refuses %o', (label) => {
    expect(isStepLabel(label)).toBe(false);
  });
});

describe('watchSchedule', () => {
  const today = banded.date;
  const on = (offset: number, id: string, over: Partial<RunSession> = {}): RunSession =>
    session({ id, date: addDays(today, offset), blocks: [{ repeat: 1, steps: [run()] }], ...over });
  const planOf = (sessions: Session[], log: SessionLog[] = []): Plan => ({
    ...plan,
    weeks: [{ ...(plan.weeks[0] as Plan['weeks'][number]), sessions }],
    log,
  });
  const ids = (p: Plan, indoor: string[] = []): string[] =>
    watchSchedule([p], today, indoor, 'km').map((w) => w.sessionId);

  it('schedules run sessions from today through six days ahead', () => {
    const p = planOf([on(6, 'd6'), on(-1, 'yesterday'), on(7, 'd7'), on(0, 'd0'), on(3, 'd3')]);
    expect(ids(p)).toEqual(['d0', 'd3', 'd6']);
  });

  it('leaves out strength, races and tune-ups', () => {
    const date = today;
    const strength = { kind: 'strength', id: 's', date } as Session;
    const race = { kind: 'race', id: 'r', date } as Session;
    const tuneUp = { kind: 'tuneUp', id: 't', date } as Session;
    expect(ids(planOf([strength, race, tuneUp, on(1, 'run')]))).toEqual(['run']);
  });

  it('never sends an activity, even on a day with a run', () => {
    const hike = { kind: 'activity', id: 'h', date: today } as Session;
    expect(ids(planOf([on(0, 'run'), hike]))).toEqual(['run']);
  });

  it('leaves out sessions that are logged as done or skipped', () => {
    const log: SessionLog[] = [
      { sessionId: 'a', date: today, status: 'done' },
      { sessionId: 'b', date: today, status: 'skipped' },
    ];
    expect(ids(planOf([on(0, 'a'), on(1, 'b'), on(2, 'c')], log))).toEqual(['c']);
  });

  it('sends sessions in the indoor list as treadmill workouts', () => {
    const w = watchSchedule([planOf([on(0, 'a'), on(1, 'b')])], today, ['b'], 'km');
    expect(w.map((x) => x.location)).toEqual(['outdoor', 'indoor']);
  });

  it('builds the workouts in the given unit', () => {
    const p = planOf([on(0, 'a', { warmup: run({}, ceiling) })]);
    const [w] = watchSchedule([p], today, ['a'], 'mi');
    expect(w?.warmup?.label).toStrictEqual({ step: 'warmup', maxKph: 3600 / 370, unit: 'mi' });
  });

  it('leaves km-planned goals in metres when the unit is miles', () => {
    const goal = (metres: number) => run({ goal: { type: 'distance', metres } });
    const steps = [goal(5500), goal(804.672)];
    const p = planOf([on(0, 'a', { warmup: goal(1500), blocks: [{ repeat: 1, steps }] })]);
    const [w] = watchSchedule([p], today, [], 'mi');
    expect(w?.warmup).not.toHaveProperty('goalUnit');
    expect(w?.blocks[0]?.steps[0]).not.toHaveProperty('goalUnit');
    expect(w?.blocks[0]?.steps[1]?.goalUnit).toBe('mi');
  });

  it('ignores indoor ids that are not in the window', () => {
    expect(ids(planOf([on(0, 'a')]), ['zzz', 'a'])).toEqual(['a']);
  });

  it('rejects a malformed today', () => {
    expect(() => watchSchedule([planOf([])], '2026-13-45', [], 'km')).toThrow(InvalidRequestError);
  });

  // A Wednesday race, so the recovery's first run falls in the watch week
  const midweekRace = (): Plan => {
    const req = benchmarkRequest();
    if (req.kind !== 'race') throw new Error('benchmark is a race request');
    return generatePlan({ ...req, race: { ...req.race, date: '2027-01-20' } });
  };
  const runsOf = (p: Plan): RunSession[] =>
    p.weeks.flatMap((w) => w.sessions).filter((s): s is RunSession => s.kind === 'run');

  it('the watch week crosses into the follower', () => {
    const race = midweekRace();
    const recovery = generatePlan(followOn(race));
    const raceDay = chainEnd(race);
    const from = addDays(raceDay, -3);
    const last = addDays(from, 6);
    const inWeek = (s: RunSession, end: string) => s.date >= from && s.date <= end;
    const expected = [
      ...runsOf(race).filter((s) => inWeek(s, raceDay)),
      ...runsOf(recovery).filter((s) => inWeek(s, last)),
    ].map((s) => s.id);
    expect(runsOf(recovery).some((s) => inWeek(s, last))).toBe(true);
    expect(watchSchedule([race, recovery], from, [], 'km').map((w) => w.sessionId)).toEqual(
      expected,
    );
  });

  it('a base followed by a lined-up plan sends no base session after the base ends', () => {
    const base = generatePlan(RUNNERS.baseOpenEnded);
    const req = benchmarkRequest();
    if (req.kind !== 'race') throw new Error('benchmark is a race request');
    const start = addDays(base.request.startDate, 14);
    const next = generatePlan({ ...req, startDate: start });
    const end = chainEnd(base, next);
    const from = addDays(end, -2);
    const sent = watchSchedule([base, next], from, [], 'km');
    const fromBase = new Set(
      runsOf(base)
        .filter((s) => s.date > end)
        .map((s) => s.id),
    );
    expect(fromBase.size).toBeGreaterThan(0);
    expect(sent.some((w) => w.date > end)).toBe(true);
    for (const w of sent) {
      if (w.date > end) expect(runsOf(next).map((s) => s.id)).toContain(w.sessionId);
    }
    expect(sent.map((w) => w.date)).toEqual([...sent.map((w) => w.date)].sort());
    expect(new Set(sent.map((w) => w.sessionId)).size).toBe(sent.length);
  });

  it('a session logged in the follower is not sent', () => {
    const race = midweekRace();
    const recovery = generatePlan(followOn(race));
    const first = runsOf(recovery)[0] as RunSession;
    const logged: Plan = {
      ...recovery,
      log: [{ sessionId: first.id, date: first.date, status: 'skipped' }],
    };
    const from = addDays(first.date, -1);
    expect(watchSchedule([race, logged], from, [], 'km').map((w) => w.sessionId)).not.toContain(
      first.id,
    );
    expect(watchSchedule([race, recovery], from, [], 'km').map((w) => w.sessionId)).toContain(
      first.id,
    );
  });
});

describe('watchSchedule in heat', () => {
  const TEMPO_DAY = '2026-12-10';
  const tempo = runs.find((s) => s.date === TEMPO_DAY) as RunSession;
  const sent = (celsius: number) => {
    const hot = hotDay(plan, { date: TEMPO_DAY, celsius }, plan.request.startDate).proposed;
    const eased = hot.weeks.flatMap((w) => w.sessions).find((s) => s.id === tempo.id);
    const workout = watchSchedule([hot], TEMPO_DAY, [], 'km').find((w) => w.sessionId === tempo.id);
    return { eased: eased as RunSession, workout };
  };

  it('sends the eased paces', () => {
    const { eased, workout } = sent(27);
    const pace = stepPace(bandedStep(eased));
    expect(pace).not.toEqual(stepPace(bandedStep(tempo)));
    expect(workout?.blocks[0]?.steps[0]?.speedAlert).toEqual({
      minKph: 3600 / (pace?.slow ?? 0),
      maxKph: 3600 / (pace?.fast ?? 0),
    });
  });

  it('sends no speed alerts past the cut-off', () => {
    const { workout } = sent(33);
    const steps = [
      workout?.warmup,
      ...(workout?.blocks.flatMap((b) => b.steps) ?? []),
      workout?.cooldown,
    ];
    expect(steps.every((s) => s?.speedAlert === undefined)).toBe(true);
  });
});

describe('runsAhead', () => {
  const next = generatePlan(followOn(plan));
  const ahead = (today: string, days: number) =>
    runsAhead([plan, next], today, days).map(({ plan: p, run }) => [
      p === plan ? 'current' : 'next',
      run.date,
    ]);

  it('takes the runs of the given days from both plans of a chain, each with its plan', () => {
    const today = addDays(chainEnd(plan, next), -6);
    const last = addDays(today, 13);
    const found = ahead(today, 14);
    const datesOf = (p: Plan, from: string, to: string) =>
      p.weeks
        .flatMap((w) => w.sessions)
        .filter((s) => s.kind === 'run' && s.date >= from && s.date <= to)
        .map((s) => s.date);
    const current = datesOf(plan, today, chainEnd(plan, next));
    const following = datesOf(next, today, last);
    expect(current.length).toBeGreaterThan(0);
    expect(following.length).toBeGreaterThan(0);
    expect(found).toEqual([
      ...current.map((d) => ['current', d]),
      ...following.map((d) => ['next', d]),
    ]);
  });

  it('starts today and ends on the last of the days', () => {
    const { date } = banded;
    expect(ahead(date, 1)).toEqual([['current', date]]);
    expect(ahead(addDays(date, 1), 7).map(([, d]) => d)).not.toContain(date);
    expect(ahead(addDays(date, -7), 7).map(([, d]) => d)).not.toContain(date);
    expect(ahead(addDays(date, -7), 8).map(([, d]) => d)).toContain(date);
  });

  it('keeps a run that is logged', () => {
    const log: SessionLog[] = [{ sessionId: banded.id, date: banded.date, status: 'done' }];
    expect(runsAhead([{ ...plan, log }], banded.date, 1).map(({ run }) => run.id)).toEqual([
      banded.id,
    ]);
  });
});
