import { checkPlan } from './checks.js';
import {
  altitudeSlowdown,
  atAltitude,
  clearHotDay,
  heatSlowdown,
  hotDay,
  withConditions,
} from './conditions.js';
import { InvalidRequestError, PlanInvariantError } from './errors.js';
import { explain } from './explain.js';
import { benchmarkRequest } from './fixtures/requests.js';
import { RUNNERS } from './fixtures/runners.js';
import { generatePlan } from './generate.js';
import { logSession } from './log.js';
import { deepEqual } from './operations.js';
import { checkRecords } from './records.js';
import type { IsoDate, Plan, PlanRequest, Reason, RunSession, Step } from './types.js';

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
      params: { metres: 2000, pct: 6, paces: true },
    });

    const intervals = runOn(plan, INTERVALS_DAY);
    expect(intervals.templateId).toBe('intervals-1000');
    expect(stepsOf(runOn(proposed, INTERVALS_DAY))).toEqual(
      stepsOf(intervals).map((s) => scaled(s, 1.06)),
    );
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

describe('explain', () => {
  const hot = (celsius: number, pct: number, paces: boolean): Reason => ({
    code: 'HOT_DAY',
    params: { celsius, pct, paces },
  });
  const high = (metres: number, pct: number, paces: boolean): Reason => ({
    code: 'ALTITUDE',
    params: { metres, pct, paces },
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

  it('explains heat and altitude in miles', () => {
    expect(explain(hot(30, 4, true), 'mi')).toBe('Paces eased by 4% for 86 °F heat.');
    expect(explain(high(2000, 6, true), 'mi')).toBe(
      'Paces eased by 6% for 6,562 ft altitude. Short fast reps keep their speed.',
    );
  });
});
