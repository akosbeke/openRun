import { checkPlan } from './checks.js';
import { addDays } from './dates.js';
import { InvalidRequestError } from './errors.js';
import { benchmarkRequest } from './fixtures/requests.js';
import { generatePlan } from './generate.js';
import { diffPlans, extendPlan, recalibrate, regenerateFrom, repeatWeek } from './operations.js';
import type { Level, Plan, PlanRequest, RunSession, Session, Week, Weekday } from './types.js';

const bench = benchmarkRequest();
const benchPlan = generatePlan(bench);

// The benchmark request without its race
const common = {
  startDate: bench.startDate,
  runner: bench.runner,
  fitness: bench.fitness,
  style: bench.style,
  strength: bench.strength,
};

function runWalkRequest(over: Partial<PlanRequest['runner']> = {}): PlanRequest {
  return {
    ...common,
    kind: 'runWalk',
    runner: { ...bench.runner, canRunContinuouslyMinutes: 2, ...over },
  };
}

function baseRequest(weeks?: number): PlanRequest {
  return {
    ...common,
    kind: 'base',
    base: { ceilingKm: 40, ...(weeks !== undefined && { weeks }) },
  };
}

function week(plan: Plan, index: number): Week {
  const w = plan.weeks.find((x) => x.index === index);
  if (!w) throw new Error(`no week ${index}`);
  return w;
}

function thresholdPace(w: Week): number {
  const paces = w.sessions
    .filter((s): s is RunSession => s.kind === 'run')
    .flatMap((s) => s.blocks.flatMap((b) => b.steps))
    .filter((step) => step.target.effort === 4 && step.target.pace)
    .map((step) => step.target.pace?.fast ?? NaN);
  if (paces.length === 0) throw new Error(`no threshold step in week ${w.index}`);
  return Math.min(...paces);
}

function withoutDates(sessions: readonly Session[]): unknown[] {
  return sessions.map((s) => ({ ...s, id: '', date: '' }));
}

function errorOf(fn: () => unknown): unknown {
  try {
    fn();
  } catch (e) {
    return e;
  }
  throw new Error('expected a throw');
}

describe('diffPlans', () => {
  it('finds no change between a plan and itself', () => {
    expect(diffPlans(benchPlan, benchPlan).days).toEqual([]);
  });

  it('lists each changed day once, sorted, ignoring explanations', () => {
    const [w1, w2, ...rest] = benchPlan.weeks as [Week, Week, ...Week[]];
    const [first, ...others] = w1.sessions as [Session, ...Session[]];
    const after: Plan = {
      ...benchPlan,
      weeks: [
        { ...w1, sessions: [{ ...first, why: [] }, ...others] },
        { ...w2, sessions: w2.sessions.slice(1) },
        ...rest,
      ],
    };
    const removed = w2.sessions[0] as Session;
    const days = diffPlans(benchPlan, after).days;
    expect(days.map((d) => d.date)).toEqual([removed.date]);
    expect(days[0]?.before).toContainEqual(removed);
    expect(days[0]?.after).not.toContainEqual(removed);
  });
});

describe('regenerateFrom', () => {
  it('keeps sessions before the date and rebuilds those from it', () => {
    const results = [{ distanceM: 5000, timeS: 1350, date: '2026-11-20' }];
    const plan = regenerateFrom(benchPlan, '2026-12-07', {
      fitness: { ...bench.fitness, results },
    });
    expect(plan.request.fitness.results).toEqual(results);
    const dates = diffPlans(benchPlan, plan).days.map((d) => d.date);
    expect(dates.length).toBeGreaterThan(0);
    expect(dates.every((d) => d >= '2026-12-07')).toBe(true);
    expect(() => checkPlan(plan)).not.toThrow();
  });

  it('rejects a date that is not a real date', () => {
    const e = errorOf(() => regenerateFrom(benchPlan, '2026-13-01', {}));
    expect(e).toBeInstanceOf(InvalidRequestError);
    expect((e as InvalidRequestError).field).toBe('fromDate');
  });

  it('rejects a date after the plan ends', () => {
    const e = errorOf(() => regenerateFrom(benchPlan, '2027-03-01', {}));
    expect((e as InvalidRequestError).field).toBe('fromDate');
  });

  it('validates the changed fitness', () => {
    const bad = { ...bench.fitness, results: [{ distanceM: -1, timeS: 1350, date: '2026-11-20' }] };
    const e = errorOf(() => regenerateFrom(benchPlan, '2026-12-07', { fitness: bad }));
    expect((e as InvalidRequestError).field).toBe('fitness.results[0].distanceM');
  });

  it("pins the old plan's volume anchors so a new result changes paces, not volume", () => {
    const results = [{ distanceM: 5000, timeS: 1900, date: '2026-11-20' }];
    const plan = regenerateFrom(benchPlan, '2026-12-07', {
      fitness: { ...bench.fitness, results },
    });
    expect(plan.request.fitness.conversionPace).toBe(benchPlan.profile.conversionPace);
    expect(plan.profile.conversionPace).toBe(benchPlan.profile.conversionPace);
    expect(plan.profile.vdot).toBeLessThan(benchPlan.profile.vdot ?? 0);
  });

  it.each([
    ['a new weekly volume', { ...bench.fitness, weeklyVolumeKm: 50 }],
    ['a dropped weekly volume', { results: bench.fitness.results, longestRunKm: 11 }],
    ['a new longest run', { ...bench.fitness, longestRunKm: 20 }],
    ['a new conversion pace', { ...bench.fitness, conversionPace: 300 }],
  ])('refuses %s, which needs a new plan', (_name, fitness) => {
    const e = errorOf(() => regenerateFrom(benchPlan, '2026-12-07', { fitness }));
    expect(e).toBeInstanceOf(InvalidRequestError);
    expect((e as InvalidRequestError).field).toBe('fitness');
    expect((e as Error).message).toMatch(/new plan/);
  });
});

describe('recalibrate', () => {
  const result = { distanceM: 5000, timeS: 1410, date: '2026-12-17' };
  const { proposed, diff } = recalibrate(benchPlan, result);

  it('changes only days from the Monday after the result', () => {
    expect(diff.days.length).toBeGreaterThan(0);
    expect(diff.days.every((d) => d.date >= '2026-12-21')).toBe(true);
  });

  it('speeds up threshold work after a faster 5K', () => {
    expect(thresholdPace(week(proposed, 5))).toBeLessThan(thresholdPace(week(proposed, 3)));
  });

  it('stores the result as the fitness to plan from', () => {
    expect(proposed.request.fitness.results).toEqual([result]);
    expect(diff).toEqual(diffPlans(benchPlan, proposed));
  });

  it('stores the volume anchor so the proposed request reproduces the new weeks', () => {
    expect(proposed.request.fitness.conversionPace).toBe(benchPlan.profile.conversionPace);
    const again = generatePlan(proposed.request);
    const from = (p: Plan) => p.weeks.filter((w) => w.startDate >= '2026-12-21');
    expect(from(again)).toEqual(from(proposed));
  });

  it('chains a second recalibration on the proposed plan', () => {
    const second = recalibrate(proposed, { distanceM: 5000, timeS: 1380, date: '2027-01-07' });
    expect(second.proposed.profile.conversionPace).toBe(benchPlan.profile.conversionPace);
    expect(second.diff.days.every((d) => d.date >= '2027-01-11')).toBe(true);
  });

  it('extends a recalibrated open-ended base plan', () => {
    const base = generatePlan(baseRequest());
    const { proposed: recal } = recalibrate(base, { ...result, timeS: 1900 });
    const extended = extendPlan(recal);
    expect(extended.weeks.slice(0, recal.weeks.length)).toEqual(recal.weeks);
    expect(() => checkPlan(extended)).not.toThrow();
  });

  it('rejects a result after race day', () => {
    const e = errorOf(() => recalibrate(benchPlan, { ...result, date: '2027-02-01' }));
    expect((e as InvalidRequestError).field).toBe('fitness.results[0].date');
  });

  it('rejects a result that leaves no week to recalibrate', () => {
    const e = errorOf(() => recalibrate(benchPlan, { ...result, date: '2027-01-24' }));
    expect((e as InvalidRequestError).field).toBe('result.date');
  });

  it('rejects a malformed result', () => {
    const e = errorOf(() => recalibrate(benchPlan, { ...result, timeS: 0 }));
    expect((e as InvalidRequestError).field).toBe('fitness.results[0].timeS');
  });
});

describe('repeatWeek', () => {
  const plan = generatePlan(runWalkRequest());
  const { proposed, diff } = repeatWeek(plan, 2);

  it('repeats the week and pushes the rest back a week', () => {
    expect(proposed.weeks).toHaveLength(plan.weeks.length + 1);
    expect(withoutDates(week(proposed, 3).sessions)).toEqual(
      withoutDates(week(proposed, 2).sessions),
    );
    expect(week(proposed, 3).startDate).toBe(addDays(week(plan, 2).startDate, 7));
    expect(withoutDates(week(proposed, 4).sessions)).toEqual(withoutDates(week(plan, 3).sessions));
    expect(proposed.phases.at(-1)?.endWeek).toBe((plan.phases.at(-1)?.endWeek ?? 0) + 1);
  });

  it('gives sessions ids from their new dates', () => {
    for (const s of proposed.weeks.flatMap((w) => w.sessions)) {
      expect(s.id.startsWith(`${s.date}-`)).toBe(true);
    }
    expect(() => checkPlan(proposed)).not.toThrow();
  });

  it('moves the next plan back a week', () => {
    expect(proposed.nextPlan?.startDate).toBe(addDays(plan.nextPlan?.startDate ?? '', 7));
  });

  it('leaves weeks before the repeat out of the diff', () => {
    expect(diff.days.every((d) => d.date >= week(proposed, 3).startDate)).toBe(true);
  });

  it('refuses a race plan', () => {
    const e = errorOf(() => repeatWeek(benchPlan, 2));
    expect((e as InvalidRequestError).field).toBe('kind');
  });

  it.each([0, 99, 1.5, -1])('rejects week %s', (index) => {
    const e = errorOf(() => repeatWeek(plan, index));
    expect((e as InvalidRequestError).field).toBe('weekIndex');
  });
});

describe('extendPlan', () => {
  it('adds four weeks to an open-ended base plan and keeps the first twelve', () => {
    const plan = generatePlan(baseRequest());
    const extended = extendPlan(plan);
    expect(extended.weeks.filter((w) => w.index >= 1)).toHaveLength(16);
    expect(extended.weeks.slice(0, plan.weeks.length)).toEqual(plan.weeks);
    expect(extended.phases).toEqual([{ name: 'base', startWeek: 1, endWeek: 16 }]);
    expect(extendPlan(extended).weeks.filter((w) => w.index >= 1)).toHaveLength(20);
  });

  it('refuses a race plan', () => {
    const e = errorOf(() => extendPlan(benchPlan));
    expect((e as InvalidRequestError).field).toBe('kind');
  });

  it('refuses a base plan with a fixed length', () => {
    const e = errorOf(() => extendPlan(generatePlan(baseRequest(8))));
    expect((e as InvalidRequestError).field).toBe('kind');
  });
});

describe('operations over generated plans', () => {
  const LEVELS: readonly Level[] = [1, 3, 5];
  const DAY_SETS: readonly (readonly Weekday[])[] = [
    ['tue', 'thu', 'sat'],
    ['mon', 'wed', 'fri', 'sun'],
    ['mon', 'tue', 'thu', 'sat', 'sun'],
  ];
  const runner = (level: Level, days: readonly Weekday[]): PlanRequest['runner'] => ({
    ...bench.runner,
    level,
    runsPerWeek: days.length,
    availableDays: [...days],
    longRunDay: days.at(-1) as Weekday,
  });
  const cells: { name: string; req: PlanRequest }[] = LEVELS.flatMap((level) =>
    DAY_SETS.flatMap((days) => {
      const r = runner(level, days);
      const name = `L${level} ${days.join(',')}`;
      const race = bench as Extract<PlanRequest, { kind: 'race' }>;
      return [
        { name: `${name} race`, req: { ...race, runner: r } },
        {
          name: `${name} half`,
          req: { ...race, runner: r, race: { ...race.race, date: '2027-03-14', distance: 'half' } },
        },
        {
          name: `${name} runWalk`,
          req: { ...runWalkRequest(), runner: { ...r, canRunContinuouslyMinutes: 1 } },
        },
        { name: `${name} base`, req: { ...baseRequest(), runner: r } },
        { name: `${name} base 8`, req: { ...baseRequest(8), runner: r } },
        {
          name: `${name} recovery`,
          req: {
            ...baseRequest(),
            kind: 'recovery',
            runner: r,
            recoveringFrom: { distance: 'half', date: '2026-11-22' },
          } as PlanRequest,
        },
      ];
    }),
  );

  // Any throw fails the cell, PlanInvariantError included
  function assertOk(name: string, op: string, fn: () => Plan): void {
    expect(() => checkPlan(fn()), `${name}: ${op}`).not.toThrow();
  }

  it.each(cells)('$name', ({ name, req }) => {
    const plan = generatePlan(req);
    const mid = plan.weeks[Math.floor((plan.weeks.length - 1) / 2)] as Week;
    const resultDate = addDays(mid.startDate, 2);
    for (const timeS of [1200, 1500, 1900]) {
      assertOk(
        name,
        `recalibrate ${timeS}`,
        () => recalibrate(plan, { distanceM: 5000, timeS, date: resultDate }).proposed,
      );
    }
    for (const w of plan.weeks) {
      assertOk(name, `regenerateFrom ${w.startDate}`, () =>
        regenerateFrom(plan, w.startDate, {
          fitness: {
            ...plan.request.fitness,
            results: [{ distanceM: 5000, timeS: 1500, date: resultDate }],
          },
        }),
      );
    }
    const volumeChange = { ...plan.request.fitness, weeklyVolumeKm: 60 };
    const refused = errorOf(() => regenerateFrom(plan, mid.startDate, { fitness: volumeChange }));
    expect(refused, name).toBeInstanceOf(InvalidRequestError);
    expect((refused as InvalidRequestError).field, name).toBe('fitness');
    if (plan.request.kind === 'runWalk') {
      for (const w of plan.weeks.filter((x) => x.index >= 1)) {
        assertOk(name, `repeatWeek ${w.index}`, () => repeatWeek(plan, w.index).proposed);
      }
    }
    if (plan.openEnded) {
      assertOk(name, 'extendPlan', () => extendPlan(extendPlan(plan)));
    }
  });
});
