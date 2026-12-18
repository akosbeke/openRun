import { easeOff, goAway, withoutPaceTargets } from './adjust.js';
import { checkPlan } from './checks.js';
import {
  altitudeSlowdown,
  atAltitude,
  clearHotDay,
  heatSlowdown,
  hotDay,
  paceTargetsAtSeaLevel,
  withConditions,
} from './conditions.js';
import { InvalidRequestError, PlanInvariantError } from './errors.js';
import { explain } from './explain.js';
import { benchmarkRequest } from './fixtures/requests.js';
import { RUNNERS } from './fixtures/runners.js';
import { generatePlan } from './generate.js';
import { logSession } from './log.js';
import { addDays } from './dates.js';
import { changeDays } from './days.js';
import {
  deepEqual,
  extendPlan,
  lastDay,
  moveSession,
  recalibrate,
  repeatWeek,
} from './operations.js';
import { checkRecords } from './records.js';
import { shortenSession } from './shorten.js';
import { skipSuggestion } from './skip.js';
import type { IsoDate, Plan, PlanRequest, Reason, RunSession, Step, Week } from './types.js';
import { undoPlan } from './undo.js';

const plan = generatePlan(benchmarkRequest());
const timePlan = generatePlan(RUNNERS.firstMarathonInjury as PlanRequest);
const today = '2026-11-23';
const TEMPO_DAY = '2026-12-10'; // tempo-continuous
const REPS_DAY = '2026-12-24'; // reps-400
const INTERVALS_DAY = '2027-01-09'; // intervals-1000

const runsOf = (p: Plan): RunSession[] =>
  p.weeks.flatMap((w) => w.sessions.filter((s): s is RunSession => s.kind === 'run'));
const runOn = (p: Plan, date: IsoDate): RunSession => {
  const run = runsOf(p).find((s) => s.date === date);
  if (!run) throw new Error(`no run on ${date}`);
  return run;
};
const stepsOf = (s: RunSession): Step[] =>
  [s.warmup, ...s.blocks.flatMap((b) => b.steps), s.cooldown].filter(
    (step): step is Step => step !== undefined,
  );
const scaled = (step: Step, factor: number): Step => {
  const { pace, paceCeiling } = step.target;
  return {
    ...step,
    target: {
      ...step.target,
      ...(pace && {
        pace: { fast: Math.round(pace.fast * factor), slow: Math.round(pace.slow * factor) },
      }),
      ...(paceCeiling !== undefined && { paceCeiling: Math.round(paceCeiling * factor) }),
    },
  };
};
const isRep = (p: Plan, step: Step): boolean =>
  step.target.pace !== undefined &&
  Math.abs(
    (step.target.pace.fast + step.target.pace.slow) / 2 - (p.profile.paces?.repetition ?? 0),
  ) < 0.5;

const rejects = (field: string, call: () => unknown) => {
  expect(call).toThrow(InvalidRequestError);
  try {
    call();
  } catch (e) {
    expect((e as InvalidRequestError).field).toBe(field);
  }
};

describe('heatSlowdown', () => {
  it.each([
    [15, 0, true],
    [21, 1.7, true],
    [24, 2.4, true],
    [27, 3.1, true],
    [31, 4.5, true],
  ])('slows %i °C by %f%%', (celsius, pct, paces) => {
    expect(heatSlowdown(celsius)).toEqual({ pct, paces });
  });

  it('drops pace targets from 32 °C', () => {
    expect(heatSlowdown(32).paces).toBe(false);
    expect(heatSlowdown(40).paces).toBe(false);
  });
});

describe('altitudeSlowdown', () => {
  it.each([
    [1000, 0],
    [1500, 3],
    [2000, 6],
    [2500, 9],
  ])('slows %i m by %f%%', (metres, pct) => {
    expect(altitudeSlowdown(metres)).toEqual({ pct, paces: true });
  });

  it('drops pace targets above 2500 m', () => {
    expect(altitudeSlowdown(2501).paces).toBe(false);
  });
});

describe('hotDay', () => {
  it('eases a threshold run by the heat rule', () => {
    const before = runOn(plan, TEMPO_DAY);
    expect(before.templateId).toBe('tempo-continuous');
    const { proposed } = hotDay(plan, { date: TEMPO_DAY, celsius: 27 }, today);
    const after = runOn(proposed, TEMPO_DAY);

    expect(stepsOf(after)).toEqual(stepsOf(before).map((s) => scaled(s, 1.031)));
    expect(after.warmup?.target.paceCeiling).toBe(
      Math.round((before.warmup?.target.paceCeiling ?? 0) * 1.031),
    );
    expect(after.why).toContainEqual({
      code: 'HOT_DAY',
      params: { celsius: 27, pct: 3.1, paces: true },
    });
    expect(after.baseSteps).toEqual({
      warmup: before.warmup,
      blocks: before.blocks,
      cooldown: before.cooldown,
    });
    expect(after.estimatedDurationS).toBe(before.estimatedDurationS);
    proposed.weeks.forEach((w, i) => {
      const old = plan.weeks[i];
      if (w.sessions.some((s) => s.date === TEMPO_DAY)) {
        expect(w.plannedDurationS).toBe(old?.plannedDurationS);
      } else {
        expect(deepEqual(w, old)).toBe(true);
      }
    });
    expect(proposed.adjustments?.at(-1)).toEqual({ kind: 'heat', date: TEMPO_DAY, celsius: 27 });
  });

  it('eases a run on a plan by time', () => {
    const before = runsOf(timePlan).find((s) =>
      stepsOf(s).some((step) => step.target.pace !== undefined),
    );
    if (!before) throw new Error('no paced run');
    const { proposed } = hotDay(
      timePlan,
      { date: before.date, celsius: 27 },
      timePlan.request.startDate,
    );
    const after = runOn(proposed, before.date);
    expect(stepsOf(after)).toEqual(stepsOf(before).map((s) => scaled(s, 1.031)));
    expect(after.estimatedDurationS).toBe(before.estimatedDurationS);
  });

  it('drops pace targets from 32 °C', () => {
    const before = runOn(plan, TEMPO_DAY);
    const after = runOn(hotDay(plan, { date: TEMPO_DAY, celsius: 33 }, today).proposed, TEMPO_DAY);
    for (const [i, step] of stepsOf(after).entries()) {
      const old = stepsOf(before)[i] as Step;
      expect(step.target.pace).toBeUndefined();
      expect(step.target.paceCeiling).toBeUndefined();
      expect(step.target.effort).toBe(old.target.effort);
      expect(step.target.hrZone).toBe(old.target.hrZone);
    }
    expect(after.why).toContainEqual({
      code: 'HOT_DAY',
      params: { celsius: 33, pct: 4.8, paces: false },
    });
  });

  it('replaces the hot day of the same date', () => {
    const first = hotDay(plan, { date: TEMPO_DAY, celsius: 27 }, today).proposed;
    const { proposed } = hotDay(first, { date: TEMPO_DAY, celsius: 21 }, today);
    expect(proposed.adjustments?.filter((a) => a.kind === 'heat')).toEqual([
      { kind: 'heat', date: TEMPO_DAY, celsius: 21 },
    ]);
    expect(stepsOf(runOn(proposed, TEMPO_DAY))).toEqual(
      stepsOf(runOn(plan, TEMPO_DAY)).map((s) => scaled(s, 1.017)),
    );
  });

  it('leaves a logged run alone', () => {
    const logged = logSession(
      plan,
      { sessionId: runOn(plan, TEMPO_DAY).id, date: TEMPO_DAY, status: 'done', where: 'outdoors' },
      TEMPO_DAY,
    );
    const { proposed } = hotDay(logged, { date: TEMPO_DAY, celsius: 27 }, TEMPO_DAY);
    expect(runOn(proposed, TEMPO_DAY)).toEqual(runOn(logged, TEMPO_DAY));
    expect(proposed.adjustments).toEqual([{ kind: 'heat', date: TEMPO_DAY, celsius: 27 }]);
  });

  it.each([
    [{ date: TEMPO_DAY, celsius: 15 }, 'day.celsius'],
    [{ date: TEMPO_DAY, celsius: 51 }, 'day.celsius'],
    [{ date: TEMPO_DAY, celsius: 20.5 }, 'day.celsius'],
    [{ date: '2026-11-22', celsius: 27 }, 'day.date'],
    [{ date: '2027-01-25', celsius: 27 }, 'day.date'],
  ])('rejects %j', (day, field) => {
    rejects(field, () => hotDay(plan, day, today));
  });
});

describe('clearHotDay', () => {
  it('gives back the sea-level plan', () => {
    const hot = hotDay(plan, { date: TEMPO_DAY, celsius: 27 }, today).proposed;
    const { proposed } = clearHotDay(hot, TEMPO_DAY, today);
    expect(proposed.adjustments).toBeUndefined();
    expect(deepEqual(proposed, plan)).toBe(true);
  });

  it('rejects a date without a hot day', () => {
    rejects('date', () => clearHotDay(plan, TEMPO_DAY, today));
  });
});

describe('atAltitude', () => {
  it('slows every pace but the reps', () => {
    const stay = { window: { start: REPS_DAY, days: 17 }, metres: 2000 };
    const { proposed } = atAltitude(plan, stay, today);
    const reps = runOn(plan, REPS_DAY);
    expect(reps.templateId).toBe('reps-400');
    const after = runOn(proposed, REPS_DAY);
    const repSteps = stepsOf(after).filter((s) => isRep(plan, s));
    expect(repSteps.length).toBeGreaterThan(0);
    expect(stepsOf(after)).toEqual(
      stepsOf(reps).map((s) => (isRep(plan, s) ? s : scaled(s, 1.06))),
    );
    expect(after.warmup?.target.paceCeiling).toBe(
      Math.round((reps.warmup?.target.paceCeiling ?? 0) * 1.06),
    );
    expect(after.why).toContainEqual({
      code: 'ALTITUDE',
      params: { metres: 2000, pct: 6, paces: true, reps: true },
    });

    const intervals = runOn(plan, INTERVALS_DAY);
    expect(intervals.templateId).toBe('intervals-1000');
    expect(stepsOf(runOn(proposed, INTERVALS_DAY))).toEqual(
      stepsOf(intervals).map((s) => scaled(s, 1.06)),
    );
    expect(runOn(proposed, INTERVALS_DAY).why).toContainEqual({
      code: 'ALTITUDE',
      params: { metres: 2000, pct: 6, paces: true, reps: false },
    });
    expect(proposed.adjustments).toEqual([{ kind: 'altitude', ...stay }]);
  });

  it('multiplies with heat', () => {
    const high = atAltitude(
      plan,
      { window: { start: TEMPO_DAY, days: 7 }, metres: 2000 },
      today,
    ).proposed;
    const { proposed } = hotDay(high, { date: TEMPO_DAY, celsius: 27 }, today);
    const after = runOn(proposed, TEMPO_DAY);
    expect(stepsOf(after)).toEqual(
      stepsOf(runOn(plan, TEMPO_DAY)).map((s) => scaled(s, 1.031 * 1.06)),
    );
    expect(after.why.map((r) => r.code)).toEqual(expect.arrayContaining(['HOT_DAY', 'ALTITUDE']));
  });

  it('replaces a stay it overlaps', () => {
    const monday = '2026-12-28';
    const first = atAltitude(plan, { window: { start: monday, days: 7 }, metres: 2000 }, today);
    const { proposed } = atAltitude(
      first.proposed,
      { window: { start: '2026-12-31', days: 3 }, metres: 1800 },
      today,
    );
    expect(proposed.adjustments).toEqual([
      { kind: 'altitude', window: { start: '2026-12-31', days: 3 }, metres: 1800 },
    ]);
    for (const date of [monday, '2026-12-29']) {
      expect(deepEqual(runOn(proposed, date), runOn(plan, date))).toBe(true);
    }
    expect(runOn(proposed, '2026-12-31').baseSteps).toBeDefined();
  });

  it.each([
    [{ window: { start: REPS_DAY, days: 7 }, metres: 1000 }, 'stay.metres'],
    [{ window: { start: REPS_DAY, days: 7 }, metres: 5001 }, 'stay.metres'],
    [{ window: { start: REPS_DAY, days: 0 }, metres: 2000 }, 'stay.window.days'],
    [{ window: { start: REPS_DAY, days: 29 }, metres: 2000 }, 'stay.window.days'],
    [{ window: { start: '2026-11-22', days: 7 }, metres: 2000 }, 'stay.window.start'],
  ])('rejects %j', (stay, field) => {
    rejects(field, () => atAltitude(plan, stay, today));
  });
});

describe('withConditions', () => {
  it('is idempotent', () => {
    const p = {
      ...plan,
      adjustments: [
        { kind: 'heat', date: TEMPO_DAY, celsius: 27 },
        { kind: 'altitude', window: { start: REPS_DAY, days: 17 }, metres: 2600 },
      ],
    } as Plan;
    const once = withConditions(p);
    expect(deepEqual(withConditions(once), once)).toBe(true);
    expect(withConditions(once)).toBe(once);
  });
});

describe('condition records', () => {
  it('rejects two hot days on one date', () => {
    rejects('adjustments[1]', () =>
      checkRecords({
        ...plan,
        adjustments: [
          { kind: 'heat', date: TEMPO_DAY, celsius: 27 },
          { kind: 'heat', date: TEMPO_DAY, celsius: 30 },
        ],
      }),
    );
  });

  it('rejects overlapping stays', () => {
    rejects('adjustments[1]', () =>
      checkRecords({
        ...plan,
        adjustments: [
          { kind: 'altitude', window: { start: REPS_DAY, days: 7 }, metres: 2000 },
          { kind: 'altitude', window: { start: '2026-12-30', days: 3 }, metres: 2000 },
        ],
      }),
    );
  });

  it('fails the conditions rule for steps kept without a condition', () => {
    const run = runOn(plan, TEMPO_DAY);
    const broken: Plan = {
      ...plan,
      weeks: plan.weeks.map((w) => ({
        ...w,
        sessions: w.sessions.map((s) =>
          s.id === run.id ? { ...run, baseSteps: { blocks: run.blocks } } : s,
        ),
      })),
    };
    expect(() => checkPlan(broken)).toThrow(PlanInvariantError);
    try {
      checkPlan(broken);
    } catch (e) {
      expect((e as PlanInvariantError).rule).toBe('conditions');
    }
  });
});

describe('stored sea-level steps', () => {
  const hot = () =>
    runOn(hotDay(plan, { date: TEMPO_DAY, celsius: 27 }, today).proposed, TEMPO_DAY);
  const rule = (p: Plan) => {
    try {
      checkPlan(p);
    } catch (e) {
      return (e as PlanInvariantError).rule;
    }
  };
  const hotBase = () =>
    JSON.parse(JSON.stringify(hot().baseSteps)) as {
      blocks: [{ repeat: number; steps: [{ target: Record<string, unknown> }] }];
    };
  const hotPlan = (baseSteps: unknown): Plan => {
    const eased = hotDay(plan, { date: TEMPO_DAY, celsius: 27 }, today).proposed;
    const run = runOn(eased, TEMPO_DAY);
    return {
      ...eased,
      weeks: eased.weeks.map((w) => ({
        ...w,
        sessions: w.sessions.map((s) => (s.id === run.id ? { ...run, baseSteps } : s)),
      })),
    } as Plan;
  };

  it('rejects a block repeated absurdly often', () => {
    const base = hotBase();
    base.blocks[0].repeat = 1e9;
    expect(rule(hotPlan(base))).toBe('conditions');
  });

  it.each(['pace', 'paceCeiling'])('rejects a %s that is not a number', (key) => {
    const base = hotBase();
    const target = base.blocks[0].steps[0].target;
    target[key] = key === 'pace' ? { fast: '300', slow: '320' } : '400';
    expect(rule(hotPlan(base))).toBe('conditions');
  });

  it('accepts the steps the engine keeps', () => {
    expect(rule(hotPlan(hot().baseSteps))).toBeUndefined();
  });
});

describe('explain', () => {
  const hot = (celsius: number, pct: number, paces: boolean): Reason => ({
    code: 'HOT_DAY',
    params: { celsius, pct, paces },
  });
  const high = (metres: number, pct: number, paces: boolean, reps = true): Reason => ({
    code: 'ALTITUDE',
    params: { metres, pct, paces, reps },
  });

  it('explains heat and altitude in km', () => {
    expect(explain(hot(30, 4, true), 'km')).toBe('Paces eased by 4% for 30 °C heat.');
    expect(explain(hot(33, 4.8, false), 'km')).toBe(
      'Too hot for pace targets at 33 °C: run by effort and heart rate.',
    );
    expect(explain(high(2000, 6, true), 'km')).toBe(
      'Paces eased by 6% for 2,000 m altitude. Short fast reps keep their speed.',
    );
    expect(explain(high(2800, 10.8, false), 'km')).toBe(
      'At 2,800 m pace targets stop being useful: run by effort and heart rate.',
    );
  });

  it('leaves out the rep sentence when no rep kept its speed', () => {
    expect(explain(high(2000, 6, true, false), 'km')).toBe(
      'Paces eased by 6% for 2,000 m altitude.',
    );
  });

  it('explains heat and altitude in miles', () => {
    expect(explain(hot(30, 4, true), 'mi')).toBe('Paces eased by 4% for 86 °F heat.');
    expect(explain(high(2000, 6, true), 'mi')).toBe(
      'Paces eased by 6% for 6,562 ft altitude. Short fast reps keep their speed.',
    );
  });
});

describe('operations', () => {
  const { startDate, runner, fitness, style, strength } = benchmarkRequest();
  const common = { startDate, runner, fitness, style, strength };
  const runWalkRequest: PlanRequest = {
    ...common,
    kind: 'runWalk',
    runner: { ...runner, canRunContinuouslyMinutes: 2 },
  };
  const FRIDAY = '2026-12-11';
  const EASY_DAY = '2026-12-08'; // easy
  const hot = hotDay(plan, { date: TEMPO_DAY, celsius: 27 }, today).proposed;
  const tempoId = runOn(plan, TEMPO_DAY).id;
  const unpaced = (s: RunSession): boolean =>
    stepsOf(s).every((x) => x.target.pace === undefined && x.target.paceCeiling === undefined);

  it('moveSession off a hot day restores sea-level paces', () => {
    const { proposed } = moveSession(hot, tempoId, FRIDAY);
    const moved = runOn(proposed, FRIDAY);
    expect(stepsOf(moved)).toEqual(stepsOf(runOn(plan, TEMPO_DAY)));
    expect(moved.baseSteps).toBeUndefined();
    expect(moved.why.map((r) => r.code)).not.toContain('HOT_DAY');
  });

  it('moveSession onto a hot day eases', () => {
    const hotFriday = hotDay(plan, { date: FRIDAY, celsius: 27 }, today).proposed;
    const { proposed } = moveSession(hotFriday, tempoId, FRIDAY);
    const moved = runOn(proposed, FRIDAY);
    expect(stepsOf(moved)).toEqual(stepsOf(runOn(plan, TEMPO_DAY)).map((s) => scaled(s, 1.031)));
    expect(moved.baseSteps).toBeDefined();
  });

  it('shortenSession on a hot day keeps the heat easing', () => {
    const target = { seconds: runOn(plan, TEMPO_DAY).estimatedDurationS - 600 };
    const seaLevel = runOn(shortenSession(plan, tempoId, target, today).proposed, TEMPO_DAY);
    const after = runOn(shortenSession(hot, tempoId, target, today).proposed, TEMPO_DAY);
    expect(stepsOf(after)).toEqual(stepsOf(seaLevel).map((s) => scaled(s, 1.031)));
    expect(after.why.map((r) => r.code)).toEqual(expect.arrayContaining(['SHORTENED', 'HOT_DAY']));
  });

  it('shortenSession past the heat cut-off keeps the sea-level paces for a cooler day', () => {
    const tooHot = hotDay(plan, { date: TEMPO_DAY, celsius: 33 }, today).proposed;
    const target = { seconds: runOn(plan, TEMPO_DAY).estimatedDurationS - 600 };
    const short = shortenSession(tooHot, tempoId, target, today).proposed;
    expect(unpaced(runOn(short, TEMPO_DAY))).toBe(true);
    const cleared = runOn(clearHotDay(short, TEMPO_DAY, today).proposed, TEMPO_DAY);
    expect(cleared).toEqual(
      runOn(shortenSession(plan, tempoId, target, today).proposed, TEMPO_DAY),
    );
    expect(unpaced(cleared)).toBe(false);
  });

  it('shortenSession of a run/walk on a hot day shortens it as on a cool day', () => {
    const runWalk = generatePlan(runWalkRequest);
    const run = runsOf(runWalk).find((s) => s.date >= today) as RunSession;
    const hotRunWalk = hotDay(runWalk, { date: run.date, celsius: 27 }, today).proposed;
    const target = { seconds: run.estimatedDurationS - 300 };
    const after = runOn(shortenSession(hotRunWalk, run.id, target, today).proposed, run.date);
    const seaLevel = runOn(shortenSession(runWalk, run.id, target, today).proposed, run.date);
    expect(after).toEqual(seaLevel);
  });

  it("goAway with easy running over a hot day eases the easy runs' ceiling", () => {
    const trip = { start: TEMPO_DAY, end: TEMPO_DAY, running: 'easy' } as const;
    const seaLevel = runOn(goAway(plan, trip, today).proposed, TEMPO_DAY);
    const after = runOn(goAway(hot, trip, today).proposed, TEMPO_DAY);
    expect(seaLevel.warmup).toBeUndefined();
    expect(stepsOf(after)).toEqual(stepsOf(seaLevel).map((s) => scaled(s, 1.031)));
    expect(stepsOf(after).some((s) => s.target.paceCeiling !== undefined)).toBe(true);
    expect(after.why.map((r) => r.code)).toEqual(expect.arrayContaining(['AWAY_EASY', 'HOT_DAY']));
  });

  it('easeOff over a hot day stays without pace targets', () => {
    const hotEasy = hotDay(plan, { date: EASY_DAY, celsius: 27 }, today).proposed;
    for (const p of [hot, hotEasy]) {
      const { proposed } = easeOff(p, { start: EASY_DAY, days: 3 }, today);
      const date = p === hot ? TEMPO_DAY : EASY_DAY;
      for (const q of [proposed, clearHotDay(proposed, date, today).proposed]) {
        for (const day of [EASY_DAY, TEMPO_DAY]) {
          const run = runOn(q, day);
          expect(unpaced(run)).toBe(true);
          expect(run.baseSteps).toBeUndefined();
          expect(run.why.map((r) => r.code)).toContain('EASING');
          expect(run.why.map((r) => r.code)).not.toContain('HOT_DAY');
        }
      }
    }
  });

  it('changing run days regenerates with the heat kept', () => {
    const from = '2026-12-14';
    const change = {
      from,
      days: { availableDays: ['tue', 'wed', 'fri', 'sat'], longRunDay: 'sat', runsPerWeek: 4 },
    } as const;
    const changed = changeDays(plan, change, today).proposed;
    const planned = new Set(runsOf(plan).map((s) => s.date));
    const fresh = runsOf(changed).find(
      (s) => s.date >= from && !planned.has(s.date) && s.blocks.length > 0,
    ) as RunSession;
    const hotFresh = hotDay(plan, { date: fresh.date, celsius: 27 }, today).proposed;
    const after = runOn(changeDays(hotFresh, change, today).proposed, fresh.date);
    expect(stepsOf(after)).toEqual(stepsOf(fresh).map((s) => scaled(s, 1.031)));
    expect(after.baseSteps).toBeDefined();
  });

  it("recalibrate across an altitude stay keeps the stay's runs eased at the new paces", () => {
    const stay = { window: { start: '2026-12-21', days: 14 }, metres: 2000 };
    const result = { distanceM: 5000, timeS: 1380, date: '2026-12-17' };
    const high = atAltitude(plan, stay, today).proposed;
    const recalibrated = recalibrate(high, result).proposed;
    const expected = atAltitude(recalibrate(plan, result).proposed, stay, today).proposed;
    expect(recalibrated.profile.vdot).not.toBe(plan.profile.vdot);
    for (const date of [REPS_DAY, '2026-12-31']) {
      expect(runOn(recalibrated, date)).toEqual(runOn(expected, date));
      expect(runOn(recalibrated, date).baseSteps).toBeDefined();
    }
  });

  it('extendPlan eases the new runs of an altitude stay', () => {
    const base = generatePlan({ ...common, kind: 'base', base: { ceilingKm: 40 } });
    const start = addDays(lastDay(base), -2);
    const high = atAltitude(base, { window: { start, days: 14 }, metres: 2000 }, today).proposed;
    const { proposed } = extendPlan(high);
    const added = runsOf(proposed).filter(
      (s) => s.date > lastDay(base) && s.date <= addDays(start, 13),
    );
    expect(added.length).toBeGreaterThan(0);
    for (const run of added) expect(run.baseSteps).toBeDefined();
  });

  // A run/walk plan has no pace targets: the records move, the runs stay as they are
  describe('repeatWeek', () => {
    const runWalk = generatePlan(runWalkRequest);
    const weekOf = (index: number) => runWalk.weeks.find((w) => w.index === index) as Week;
    const repeated = repeatWeek(runWalk, 2).proposed;

    it('moves a hot day or a stay after the repeated week a week on', () => {
      const start = weekOf(3).startDate;
      const hotDayAfter = hotDay(runWalk, { date: start, celsius: 27 }, today).proposed;
      const stayAfter = atAltitude(
        runWalk,
        { window: { start, days: 7 }, metres: 2000 },
        today,
      ).proposed;
      const later = addDays(start, 7);
      expect(repeatWeek(hotDayAfter, 2).proposed).toEqual({
        ...repeated,
        adjustments: [{ kind: 'heat', date: later, celsius: 27 }],
      });
      expect(repeatWeek(stayAfter, 2).proposed).toEqual({
        ...repeated,
        adjustments: [{ kind: 'altitude', window: { start: later, days: 7 }, metres: 2000 }],
      });
    });

    it('keeps a hot day or a stay in the repeated week where it is', () => {
      const start = weekOf(2).startDate;
      const hotDayIn = hotDay(runWalk, { date: start, celsius: 27 }, today).proposed;
      const stayIn = atAltitude(
        runWalk,
        { window: { start, days: 7 }, metres: 2000 },
        today,
      ).proposed;
      expect(repeatWeek(hotDayIn, 2).proposed).toEqual({
        ...repeated,
        adjustments: hotDayIn.adjustments,
      });
      expect(repeatWeek(stayIn, 2).proposed).toEqual({
        ...repeated,
        adjustments: stayIn.adjustments,
      });
    });
  });

  it('undoPlan of hotDay gives the sea-level run back', () => {
    const undone = undoPlan(plan, hot);
    expect(runOn(undone, TEMPO_DAY)).toEqual(runOn(plan, TEMPO_DAY));
    expect(undone.adjustments).toBeUndefined();
  });

  it('undoPlan eases the kept runs for the records it gives back', () => {
    const old = hotDay(plan, { date: EASY_DAY, celsius: 27 }, today).proposed;
    const cleared = hotDay(
      clearHotDay(old, EASY_DAY, today).proposed,
      {
        date: TEMPO_DAY,
        celsius: 27,
      },
      today,
    ).proposed;
    const current = logSession(
      cleared,
      { sessionId: tempoId, date: TEMPO_DAY, status: 'done', where: 'outdoors', effort: 6 },
      TEMPO_DAY,
    );
    const undone = undoPlan(old, current);
    expect(undone.adjustments).toEqual([{ kind: 'heat', date: EASY_DAY, celsius: 27 }]);
    expect(runOn(undone, EASY_DAY)).toEqual(runOn(old, EASY_DAY));
    expect(runOn(undone, TEMPO_DAY)).toEqual(runOn(current, TEMPO_DAY));
  });

  it('skipSuggestion is not hidden by a heat record', () => {
    const monday = '2026-11-30';
    const p = hotDay(plan, { date: '2026-12-01', celsius: 27 }, monday).proposed;
    const skipped = logSession(
      p,
      {
        sessionId: runOn(p, monday).id,
        date: monday,
        status: 'skipped',
        skipReason: 'tiredOrSore',
      },
      '2026-12-01',
    );
    expect(skipSuggestion(skipped, '2026-12-01')?.kind).toBe('easing');
  });
});

describe('atAltitude above 2500 m', () => {
  it('drops pace targets and keeps efforts and heart-rate zones', () => {
    const before = runOn(plan, TEMPO_DAY);
    const stay = { window: { start: TEMPO_DAY, days: 3 }, metres: 2800 };
    const after = runOn(atAltitude(plan, stay, today).proposed, TEMPO_DAY);
    for (const [i, step] of stepsOf(after).entries()) {
      const old = stepsOf(before)[i] as Step;
      expect(step.target.pace).toBeUndefined();
      expect(step.target.paceCeiling).toBeUndefined();
      expect(step.target.effort).toBe(old.target.effort);
      expect(step.target.hrZone).toBe(old.target.hrZone);
    }
    expect(after.why).toContainEqual({
      code: 'ALTITUDE',
      params: { metres: 2800, pct: 10.8, paces: false, reps: false },
    });
  });
});

describe('paceTargetsAtSeaLevel', () => {
  it('is true for a paced run, on a hot day too', () => {
    const run = runOn(plan, TEMPO_DAY);
    expect(paceTargetsAtSeaLevel(run)).toBe(true);
    const hot = runOn(hotDay(plan, { date: TEMPO_DAY, celsius: 27 }, today).proposed, TEMPO_DAY);
    expect(paceTargetsAtSeaLevel(hot)).toBe(true);
  });

  it('is false for a run without pace targets and true for one whose paces were dropped by the cut-off', () => {
    const effort = runOn(plan, TEMPO_DAY);
    const bare = withoutPaceTargets(effort);
    expect(paceTargetsAtSeaLevel(bare)).toBe(false);
    const dropped = runOn(
      hotDay(plan, { date: TEMPO_DAY, celsius: 35 }, today).proposed,
      TEMPO_DAY,
    );
    expect(paceTargetsAtSeaLevel(dropped)).toBe(true);
  });
});

describe('rep steps', () => {
  it('keeps the reps of a week kept from before a recalibration at their speed', () => {
    const stay = { window: { start: '2026-12-21', days: 7 }, metres: 2000 };
    const result = { distanceM: 5000, timeS: 1380, date: '2026-12-17' };
    const high = atAltitude(plan, stay, today).proposed;
    const recalibrated = recalibrate(high, result, '2026-12-22').proposed;
    expect(recalibrated.profile.paces?.repetition).not.toBe(plan.profile.paces?.repetition);
    const before = runOn(plan, REPS_DAY);
    const after = runOn(recalibrated, REPS_DAY);
    expect(stepsOf(after)).toEqual(
      stepsOf(before).map((s) => (isRep(plan, s) ? s : scaled(s, 1.06))),
    );
    expect(after.why).toContainEqual({
      code: 'ALTITUDE',
      params: { metres: 2000, pct: 6, paces: true, reps: true },
    });
  });

  it('keeps the rep speed at altitude and slows it for heat', () => {
    const high = atAltitude(
      plan,
      { window: { start: REPS_DAY, days: 7 }, metres: 2000 },
      today,
    ).proposed;
    const after = runOn(hotDay(high, { date: REPS_DAY, celsius: 27 }, today).proposed, REPS_DAY);
    expect(stepsOf(after)).toEqual(
      stepsOf(runOn(plan, REPS_DAY)).map((s) =>
        isRep(plan, s) ? scaled(s, 1.031) : scaled(s, 1.031 * 1.06),
      ),
    );
    expect(after.why).toContainEqual({
      code: 'ALTITUDE',
      params: { metres: 2000, pct: 6, paces: true, reps: true },
    });
    expect(after.why).toContainEqual({
      code: 'HOT_DAY',
      params: { celsius: 27, pct: 3.1, paces: true },
    });
  });
});

describe('heat and altitude past a cut-off together', () => {
  const unpacedLike = (after: RunSession, before: RunSession) => {
    for (const [i, step] of stepsOf(after).entries()) {
      const old = stepsOf(before)[i] as Step;
      expect(step.target.pace).toBeUndefined();
      expect(step.target.paceCeiling).toBeUndefined();
      expect(step.target.effort).toBe(old.target.effort);
      expect(step.target.hrZone).toBe(old.target.hrZone);
    }
  };
  const texts = (run: RunSession) => run.why.map((r) => explain(r, 'km')).join(' ');
  const conditionReasons = (run: RunSession) =>
    run.why.filter((r) => r.code === 'HOT_DAY' || r.code === 'ALTITUDE');

  it('keeps only the heat reason at 33 °C inside a 2000 m stay', () => {
    const stay = { window: { start: REPS_DAY, days: 7 }, metres: 2000 };
    const high = atAltitude(plan, stay, today).proposed;
    const { proposed } = hotDay(high, { date: REPS_DAY, celsius: 33 }, today);
    const after = runOn(proposed, REPS_DAY);
    unpacedLike(after, runOn(plan, REPS_DAY));
    expect(conditionReasons(after)).toEqual([
      { code: 'HOT_DAY', params: { celsius: 33, pct: 4.8, paces: false } },
    ]);
    expect(() => checkPlan(proposed)).not.toThrow();
    expect(texts(after)).not.toMatch(/Paces eased|reps keep their speed/);

    const cleared = runOn(clearHotDay(proposed, REPS_DAY, today).proposed, REPS_DAY);
    expect(cleared).toEqual(runOn(high, REPS_DAY));
    const repSteps = stepsOf(cleared).filter((s) => isRep(plan, s));
    expect(repSteps.length).toBeGreaterThan(0);
  });

  it('keeps only the altitude reason at 27 °C inside a 2800 m stay', () => {
    const stay = { window: { start: TEMPO_DAY, days: 3 }, metres: 2800 };
    const high = atAltitude(plan, stay, today).proposed;
    const { proposed } = hotDay(high, { date: TEMPO_DAY, celsius: 27 }, today);
    const after = runOn(proposed, TEMPO_DAY);
    unpacedLike(after, runOn(plan, TEMPO_DAY));
    expect(conditionReasons(after)).toEqual([
      { code: 'ALTITUDE', params: { metres: 2800, pct: 10.8, paces: false, reps: false } },
    ]);
    expect(() => checkPlan(proposed)).not.toThrow();
    expect(texts(after)).not.toMatch(/Paces eased|reps keep their speed/);
  });
});

describe('a condition that rounds to no slowdown', () => {
  it('leaves the run at sea level at 1001 m', () => {
    const { proposed } = atAltitude(
      plan,
      { window: { start: TEMPO_DAY, days: 3 }, metres: 1001 },
      today,
    );
    const after = runOn(proposed, TEMPO_DAY);
    expect(after).toEqual(runOn(plan, TEMPO_DAY));
    expect(after.baseSteps).toBeUndefined();
    expect(proposed.adjustments).toHaveLength(1);
  });
});

describe('the conditions rule', () => {
  const hot = hotDay(plan, { date: TEMPO_DAY, celsius: 27 }, today).proposed;
  const tempoId = runOn(plan, TEMPO_DAY).id;
  const withRun = (p: Plan, change: (run: RunSession) => unknown): Plan => ({
    ...p,
    weeks: p.weeks.map((w) => ({
      ...w,
      sessions: w.sessions.map((s) =>
        s.id === tempoId ? (change(s as RunSession) as RunSession) : s,
      ),
    })),
  });
  const failsConditions = (p: Plan) => {
    expect(() => checkPlan(p)).toThrow(PlanInvariantError);
    try {
      checkPlan(p);
    } catch (e) {
      expect((e as PlanInvariantError).rule).toBe('conditions');
    }
  };

  it('rejects sea-level steps of the wrong shape', () => {
    failsConditions(withRun(hot, (run) => ({ ...run, baseSteps: {} })));
    failsConditions(withRun(hot, (run) => ({ ...run, baseSteps: { blocks: [] } })));
    failsConditions(
      withRun(hot, (run) => ({
        ...run,
        baseSteps: { ...run.baseSteps, blocks: [{ repeat: 0, steps: run.blocks[0]?.steps }] },
      })),
    );
    failsConditions(
      withRun(hot, (run) => ({ ...run, baseSteps: { ...run.baseSteps, warmup: { kind: 'run' } } })),
    );
  });

  it('rejects condition params of the wrong type', () => {
    failsConditions(
      withRun(hot, (run) => ({
        ...run,
        why: run.why.map((r) =>
          r.code === 'HOT_DAY' ? { ...r, params: { ...r.params, paces: 'yes' } } : r,
        ),
      })),
    );
  });

  it('rejects an unlogged run eased for heat without a heat record', () => {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { adjustments, ...bare } = hot;
    failsConditions(bare);
    const tooHot = hotDay(plan, { date: TEMPO_DAY, celsius: 33 }, today).proposed;
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { adjustments: _, ...crafted } = tooHot;
    failsConditions(crafted);
  });

  it('accepts a logged eased run whose record was cleared', () => {
    const logged = logSession(
      hot,
      { sessionId: tempoId, date: TEMPO_DAY, status: 'done', where: 'outdoors' },
      TEMPO_DAY,
    );
    const { proposed } = clearHotDay(logged, TEMPO_DAY, TEMPO_DAY);
    expect(runOn(proposed, TEMPO_DAY).baseSteps).toBeDefined();
    expect(() => checkPlan(proposed)).not.toThrow();
  });
});

describe('clearHotDay dates', () => {
  const hot = hotDay(plan, { date: TEMPO_DAY, celsius: 27 }, today).proposed;

  it('rejects a day before today', () => {
    rejects('date', () => clearHotDay(hot, TEMPO_DAY, addDays(TEMPO_DAY, 1)));
    expect(() => clearHotDay(hot, TEMPO_DAY, addDays(TEMPO_DAY, 1))).toThrow(/today or later/);
  });

  it('rejects a day outside the plan', () => {
    expect(() => clearHotDay(hot, '2027-01-25', today)).toThrow(/within the plan/);
  });
});
