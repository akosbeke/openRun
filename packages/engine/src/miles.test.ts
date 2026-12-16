import { goAway } from './adjust.js';
import { checkPlan } from './checks.js';
import { addDays } from './dates.js';
import { PlanInvariantError } from './errors.js';
import { benchmarkRequest } from './fixtures/requests.js';
import { RUNNERS } from './fixtures/runners.js';
import { generatePlan, generateWithHorizon } from './generate.js';
import { getTemplate, inUnit } from './library.js';
import { extendPlan, recalibrate, regenerateFrom } from './operations.js';
import { easyStepS } from './steps.js';
import type { DistanceUnit, Plan, PlanRequest, RunSession, Step, Week } from './types.js';
import { MILE_M } from './units.js';

type RaceRequest = Extract<PlanRequest, { kind: 'race' }>;
type BaseRequest = Extract<PlanRequest, { kind: 'base' }>;

const bench = benchmarkRequest() as RaceRequest;
const base = RUNNERS.baseOpenEnded as BaseRequest;
const inMiles = <R extends PlanRequest>(req: R): R => ({ ...req, unit: 'mi' });

const runsOf = (w: Week): RunSession[] =>
  w.sessions.filter((s): s is RunSession => s.kind === 'run');
const stepsIn = (s: RunSession): Step[] => s.blocks.flatMap((b) => b.steps);

// Distances of the steps sized in the plan's unit: warm-ups, cool-downs and easy or long running
function sizedMetres(w: Week): number[] {
  return runsOf(w)
    .flatMap((s) => (s.quality ? [s.warmup, s.cooldown] : stepsIn(s)))
    .flatMap((step) => (step?.goal.type === 'distance' ? [step.goal.metres] : []));
}
const isWhole = (metres: number, stepM: number): boolean =>
  Math.abs(metres / stepM - Math.round(metres / stepM)) < 1e-6;
const inHalfMiles = (w: Week): boolean => sizedMetres(w).every((m) => isWhole(m, MILE_M / 2));
const dates = (plan: Plan): string[] =>
  plan.weeks.flatMap((w) => w.sessions.map((s) => `${s.date} ${s.kind}`));
const weekShape = ({ index, startDate, phase, isCutback }: Week) => ({
  index,
  startDate,
  phase,
  isCutback,
});

describe.each(Object.entries(RUNNERS))('%s in miles', (_name, req) => {
  const km = generatePlan(req);

  it('is the same plan when km is stated', () => {
    const stated = generatePlan({ ...req, unit: 'km' });
    expect(stated.weeks).toEqual(km.weeks);
    expect(stated.warnings).toEqual(km.warnings);
  });

  it('keeps the phases, cutbacks and session dates of the km plan', () => {
    const miles = generatePlan(inMiles(req));
    expect(miles.phases).toEqual(km.phases);
    expect(miles.weeks.map(weekShape)).toEqual(km.weeks.map(weekShape));
    expect(dates(miles)).toEqual(dates(km));
  });

  it('keeps each week within 10% or a mile of the km plan', () => {
    const miles = generatePlan(inMiles(req));
    const off = miles.weeks.flatMap((w, i) => {
      const kmM = km.weeks[i]?.plannedDistanceM ?? 0;
      const diffM = Math.abs((w.plannedDistanceM ?? 0) - kmM);
      return diffM > Math.max(0.1 * kmM, MILE_M) ? [{ week: w.index, kmM, diffM }] : [];
    });
    expect(off).toEqual([]);
  });

  if (km.profile.planBy === 'time') {
    it('has the same weeks, as it is planned by time', () => {
      expect(generatePlan(inMiles(req)).weeks).toEqual(km.weeks);
    });
  } else {
    it('sizes easy running, warm-ups and cool-downs in half miles', () => {
      const { weeks } = generatePlan(inMiles(req));
      expect(weeks.flatMap(sizedMetres).length).toBeGreaterThan(0);
      for (const w of weeks) expect(inHalfMiles(w), `week ${w.index}`).toBe(true);
    });
  }
});

describe('a plan in miles', () => {
  it('names a custom race in the unit of its week', () => {
    const custom: RaceRequest = {
      ...bench,
      race: { ...bench.race, date: '2027-03-21', distance: { customM: 20 * MILE_M } },
    };
    const raceName = (plan: Plan) =>
      plan.weeks.flatMap((w) => w.sessions).find((s) => s.kind === 'race')?.name;
    expect(raceName(generatePlan(inMiles(custom)))).toBe('20 mi race');
    expect(raceName(generatePlan(custom))).toBe('32.18688 km race');
    const fiftyK = { ...custom.race, distance: { customM: 50_000 } };
    expect(raceName(generatePlan(inMiles({ ...custom, race: fiftyK })))).toBe('31.1 mi race');
    const lastWeek = generatePlan(custom).weeks.at(-1)?.index;
    const switched = generateWithHorizon(custom, undefined, {
      unitOn: (i) => (i === lastWeek ? 'mi' : undefined),
    });
    expect(raceName(switched)).toBe('20 mi race');
  });

  it('puts the unit on a session purpose only where miles rename the session', () => {
    const runs = Object.values(RUNNERS).flatMap((r) =>
      generatePlan(inMiles(r)).weeks.flatMap(runsOf),
    );
    const renamed = (s: RunSession): boolean => {
      const template = getTemplate(s.templateId);
      return inUnit(template, 'mi') !== template;
    };
    expect(runs.some(renamed)).toBe(true);
    for (const s of runs) {
      const units = s.why.flatMap((r) => (r.code === 'SESSION_PURPOSE' ? [r.params.unit] : []));
      expect(units, s.id).toEqual(renamed(s) ? ['mi'] : units.map(() => undefined));
    }
  });

  it('changes unit only in the weeks unitOn names', () => {
    const km = generatePlan(bench);
    const switched = generateWithHorizon(bench, undefined, {
      unitOn: (i): DistanceUnit | undefined => (i >= 5 ? 'mi' : undefined),
    });
    expect(switched.weeks.filter((w) => w.index < 5)).toEqual(km.weeks.filter((w) => w.index < 5));
    const later = switched.weeks.filter((w) => w.index >= 5);
    expect(later.flatMap(sizedMetres).length).toBeGreaterThan(0);
    expect(later.every(inHalfMiles)).toBe(true);
  });

  it('holds a lead-in week in half miles', () => {
    const { weeks } = generatePlan(inMiles({ ...base, startDate: '2026-12-16' }));
    expect(weeks[0]?.index).toBe(0);
    expect(sizedMetres(weeks[0] as Week).length).toBeGreaterThan(0);
    expect(inHalfMiles(weeks[0] as Week)).toBe(true);
  });

  it('rounds an easy run with reps down where rounding up would break the base ceiling', () => {
    // Rounded up, the strides or hill sprints take these weeks past 10.5 km
    const { weeks } = generatePlan(
      inMiles({
        ...base,
        base: { ceilingKm: 10 },
        runner: { ...base.runner, runsPerWeek: 3, availableDays: ['mon', 'wed', 'sun'] },
      }),
    );
    const tight = weeks.filter((w) => [6, 7, 9, 10].includes(w.index));
    expect(tight).toHaveLength(4);
    for (const w of tight) expect(w.plannedDistanceM).toBeLessThanOrEqual(10_000);
  });
});

describe('the unit of a stored plan', () => {
  const milesFrom = (plan: Plan, index: number): Plan => ({
    ...plan,
    adjustments: [
      {
        kind: 'unit',
        from: (plan.weeks.find((w) => w.index === index) as Week).startDate,
        unit: 'mi',
      },
    ],
  });

  it('sizes a run eased by a trip in the unit of its week', () => {
    const plan = generatePlan(inMiles(bench));
    const start = addDays(bench.startDate, 14);
    const { proposed } = goAway(
      plan,
      { start, end: addDays(start, 6), running: 'easy' },
      bench.startDate,
    );
    const away = proposed.weeks.filter((w) => w.adjustment !== undefined);
    expect(away.flatMap(sizedMetres).length).toBeGreaterThan(0);
    expect(away.every(inHalfMiles)).toBe(true);
  });

  it('keeps each week in its unit through a regeneration', () => {
    const plan = milesFrom(generatePlan(bench), 5);
    const from = bench.startDate;
    const { weeks } = regenerateFrom(plan, from, {});
    const km = generatePlan(bench).weeks;
    expect(weeks.filter((w) => w.index < 5)).toEqual(km.filter((w) => w.index < 5));
    expect(weeks.filter((w) => w.index >= 5).every(inHalfMiles)).toBe(true);
  });

  it('keeps the unit when a result updates the paces', () => {
    const result = { distanceM: 5000, timeS: 1450, date: '2026-12-12' };
    const { proposed } = recalibrate(generatePlan(inMiles(bench)), result);
    expect(proposed.weeks.every(inHalfMiles)).toBe(true);
  });

  it('extends a base in the unit of its last week', () => {
    const plan = milesFrom(generatePlan(base), 12);
    const { proposed } = extendPlan(plan);
    const added = proposed.weeks.filter((w) => w.index > 12);
    expect(added).toHaveLength(4);
    expect(added.flatMap(sizedMetres).length).toBeGreaterThan(0);
    expect(added.every(inHalfMiles)).toBe(true);
  });
});

describe('rounding slack in the plan checks', () => {
  // A slow runner: a half-mile step is longer than the 5-minute step the km slack comes from
  const slow: PlanRequest = {
    ...base,
    fitness: { ...base.fitness, conversionPace: 480 },
  };
  const plan = generatePlan(slow);
  const stepS = easyStepS(plan.profile, 'mi');
  const weekOne = plan.weeks.find((w) => w.index === 1) as Week;
  const weekTwo = plan.weeks.find((w) => w.index === 2) as Week;
  // Week 2 grown to `slackS` per run past the growth limit, by lengthening every run
  const grownTo = (slackS: number, unit: DistanceUnit): Plan => {
    const runs = runsOf(weekTwo);
    const limitS = weekOne.plannedDurationS * 1.11 + runs.length * slackS;
    const addS = (limitS - weekTwo.plannedDurationS) / runs.length;
    const sessions = weekTwo.sessions.map((s) =>
      s.kind === 'run' ? { ...s, estimatedDurationS: s.estimatedDurationS + addS } : s,
    );
    const grown = { ...weekTwo, sessions, plannedDurationS: limitS };
    return {
      ...plan,
      request: { ...plan.request, unit },
      weeks: plan.weeks.map((w) => (w === weekTwo ? grown : w)),
    };
  };
  const ruleOf = (p: Plan): string | undefined => {
    try {
      checkPlan(p);
    } catch (e) {
      if (e instanceof PlanInvariantError) return e.rule;
      throw e;
    }
    return undefined;
  };

  it('is half a half-mile step per run in miles weeks and stays 150 s in km weeks', () => {
    expect(stepS / 2).toBeGreaterThan(151);
    expect(ruleOf(grownTo(149, 'km'))).toBeUndefined();
    expect(ruleOf(grownTo(151, 'km'))).toBe('growth');
    expect(ruleOf(grownTo(stepS / 2 - 1, 'mi'))).toBeUndefined();
    expect(ruleOf(grownTo(stepS / 2 + 1, 'mi'))).toBe('growth');
  });
});
