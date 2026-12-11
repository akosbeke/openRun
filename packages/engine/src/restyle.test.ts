import { isLoaded } from './checks.js';
import { addDays } from './dates.js';
import { changeDays } from './days.js';
import { InvalidRequestError } from './errors.js';
import { RUNNERS } from './fixtures/runners.js';
import { benchmarkRequest } from './fixtures/requests.js';
import { easeOff, goAway } from './adjust.js';
import { generatePlan } from './generate.js';
import { extendPlan, recalibrate, repeatWeek } from './operations.js';
import { styleOn } from './records.js';
import { changeStyle } from './restyle.js';
import { GROWTH, PEAK_CAP_KM } from './tables.js';
import { addTuneUp } from './tuneup.js';
import type { IsoDate, Plan, PlanRequest, RunDays, RunSession, Style, Week } from './types.js';

const today = '2026-12-11';
const bench = generatePlan(benchmarkRequest());
const four: RunDays = {
  availableDays: ['tue', 'wed', 'fri', 'sat'],
  longRunDay: 'sat',
  runsPerWeek: 4,
};
const mondayOfWeek = (plan: Plan, index: number): IsoDate =>
  plan.weeks.find((w) => w.index === index)?.startDate as IsoDate;
const runs = (plan: Plan, from: IsoDate, to?: IsoDate): RunSession[] =>
  plan.weeks
    .flatMap((w) => w.sessions)
    .filter((s): s is RunSession => s.kind === 'run' && s.date >= from && (!to || s.date <= to));
const failure = (fn: () => unknown): InvalidRequestError => {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(InvalidRequestError);
    return e as InvalidRequestError;
  }
  throw new Error('did not throw');
};
const from5 = mondayOfWeek(bench, 5);
const quality = (w: Week): number => w.sessions.filter((s) => s.kind === 'run' && s.quality).length;
const steady = (difficulty: Style['difficulty']): Style => ({ volume: 'steady', difficulty });
const progressive = (difficulty: Style['difficulty']): Style => ({
  volume: 'progressive',
  difficulty,
});

// The most a loaded week may hold: a standard race's peak cap, or a base plan's ceiling
function capS(plan: Plan): number {
  const { request, profile } = plan;
  const pace = profile.conversionPace as number;
  if (request.kind === 'base') return request.base.ceilingKm * pace;
  if (request.kind === 'race' && typeof request.race.distance === 'string') {
    return PEAK_CAP_KM[request.race.distance][request.runner.level] * pace;
  }
  throw new Error('no volume cap for this plan');
}

// The loaded week `steps` loaded weeks on from `from` is the loaded week before `from` grown by
// `growth` per loaded week, within 1 %, and the cap stays out of the way
function expectGrowthAt(plan: Plan, from: IsoDate, growth: number, steps = 1): void {
  const loaded = plan.weeks.filter(isLoaded);
  const at = loaded.findIndex((w) => w.startDate >= from);
  const previous = loaded[at - 1] as Week;
  const week = loaded[at + steps - 1] as Week;
  const expected = previous.plannedDurationS * (1 + growth) ** steps;
  expect(expected).toBeLessThan(capS(plan));
  expect(Math.abs(week.plannedDurationS / expected - 1)).toBeLessThanOrEqual(0.01);
}

describe('changeStyle validation', () => {
  const change = (c: unknown, plan: Plan = bench, now: IsoDate = today) =>
    failure(() => changeStyle(plan, c as never, now));
  const easier = progressive('comfortable');

  it('refuses a change that is not an object or has unknown fields', () => {
    expect(change(null)).toMatchObject({ field: 'change', message: 'must be an object' });
    expect(change({ from: from5, style: easier, extra: 1 }).field).toBe('change.extra');
  });

  it('refuses a start that is not an ISO date, a Monday, today or later, or in the plan', () => {
    expect(change({ from: 'soon', style: easier }).field).toBe('change.from');
    expect(change({ from: '2026-12-16', style: easier })).toMatchObject({
      field: 'change.from',
      message: 'must be a Monday',
    });
    expect(change({ from: '2026-12-14', style: easier }, bench, '2026-12-15')).toMatchObject({
      field: 'change.from',
      message: 'must be today or later',
    });
    expect(change({ from: '2020-01-06', style: easier }, bench, '2020-01-01')).toMatchObject({
      field: 'change.from',
      message: 'must fall within the plan',
    });
    expect(change({ from: '2030-01-07', style: easier })).toMatchObject({
      field: 'change.from',
      message: 'must fall within the plan',
    });
  });

  it('refuses a style that breaks the style rules, with the field', () => {
    expect(change({ from: from5, style: { ...easier, volume: 'fast' } }).field).toBe(
      'change.style.volume',
    );
    expect(change({ from: from5, style: { ...easier, extra: 1 } }).field).toBe(
      'change.style.extra',
    );
  });

  it('refuses the style already in effect', () => {
    expect(change({ from: from5, style: styleOn(bench, from5) })).toMatchObject({
      field: 'change',
      message: 'changes nothing',
    });
  });

  it('refuses a run/walk plan with a repeated week', () => {
    const walk = generatePlan(RUNNERS.runWalkFirstTimer as PlanRequest);
    const repeated = repeatWeek(walk, 3).proposed;
    expect(
      change({ from: mondayOfWeek(repeated, 5), style: progressive('challenging') }, repeated),
    ).toMatchObject({
      field: 'plan.weeks',
      message: 'a plan with a repeated week cannot change its style',
    });
  });

  it('refuses a change that leaves every session as it was', () => {
    const walk = generatePlan(RUNNERS.runWalkFirstTimer as PlanRequest);
    expect(walk.request.style).toEqual(steady('comfortable'));
    expect(
      change(
        { from: mondayOfWeek(walk, 2), style: progressive('comfortable') },
        walk,
        walk.weeks[0]?.startDate,
      ),
    ).toMatchObject({ field: 'change', message: 'changes nothing to the plan' });
  });

  it('refuses a stored plan that fails its own checks', () => {
    const broken = { ...bench, adjustments: [{ kind: 'style', from: '2026-12-15' }] } as never;
    expect(change({ from: from5, style: easier }, broken).field).toBe('plan');
  });
});

describe('changeStyle on the benchmark plan', () => {
  it('keeps weeks before the change Monday', () => {
    const { proposed, diff } = changeStyle(
      bench,
      { from: from5, style: steady('comfortable') },
      today,
    );
    expect(diff.days.length).toBeGreaterThan(0);
    expect(diff.days.every((d) => d.date >= from5)).toBe(true);
    expect(proposed.weeks.filter((w) => w.startDate < from5)).toEqual(
      bench.weeks.filter((w) => w.startDate < from5),
    );
  });

  it('progressive to steady: no drop at the change week', () => {
    expect(bench.request.style.volume).toBe('progressive');
    const { proposed } = changeStyle(bench, { from: from5, style: steady('challenging') }, today);
    expectGrowthAt(proposed, from5, GROWTH.steady);
  });

  it('steady to progressive: no jump', () => {
    const calm = generatePlan({ ...benchmarkRequest(), style: steady('challenging') });
    const { proposed } = changeStyle(
      calm,
      { from: from5, style: progressive('challenging') },
      today,
    );
    expectGrowthAt(proposed, from5, GROWTH.progressive);
  });

  it('steady to progressive after a run/walk lead-in: no jump', () => {
    const request = benchmarkRequest() as Extract<PlanRequest, { kind: 'race' }>;
    const leadIn = generatePlan({
      ...request,
      race: { ...request.race, date: '2027-02-21' },
      runner: { ...request.runner, canRunContinuouslyMinutes: 10 },
      style: steady('balanced'),
    });
    expect(leadIn.weeks.filter((w) => w.phase === 'runWalk')).toHaveLength(2);
    const from8 = mondayOfWeek(leadIn, 8);
    const { proposed } = changeStyle(
      leadIn,
      { from: from8, style: progressive('balanced') },
      today,
    );
    expectGrowthAt(proposed, from8, GROWTH.progressive);
  });

  it('a change from a cutback or taper week follows the last loaded week', () => {
    const cutback = bench.weeks.find((w) => w.isCutback) as Week;
    expect(cutback.startDate >= today).toBe(true);
    const { proposed } = changeStyle(
      bench,
      { from: cutback.startDate, style: steady('challenging') },
      today,
    );
    expectGrowthAt(proposed, cutback.startDate, GROWTH.steady);
  });

  it('difficulty applies from the change week', () => {
    const { proposed } = changeStyle(
      bench,
      { from: from5, style: progressive('comfortable') },
      today,
    );
    const after = proposed.weeks.filter((w) => w.startDate >= from5);
    expect(after.every((w) => quality(w) <= 1)).toBe(true);
    expect(Math.max(...bench.weeks.filter((w) => w.startDate >= from5).map(quality))).toBe(2);
    expect(proposed.weeks.filter((w) => w.startDate < from5).map(quality)).toEqual(
      bench.weeks.filter((w) => w.startDate < from5).map(quality),
    );
  });

  it('stores one record and replaces later ones', () => {
    const from7 = mondayOfWeek(bench, 7);
    const easier = progressive('comfortable');
    const calmer = steady('comfortable');
    const harder = progressive('challenging');
    const later = changeStyle(bench, { from: from7, style: easier }, today).proposed;
    expect(changeStyle(later, { from: from5, style: calmer }, today).proposed.adjustments).toEqual([
      { kind: 'style', from: from5, style: calmer },
    ]);
    const earlier = changeStyle(bench, { from: from5, style: easier }, today).proposed;
    expect(
      changeStyle(earlier, { from: from7, style: harder }, today).proposed.adjustments,
    ).toEqual([
      { kind: 'style', from: from5, style: easier },
      { kind: 'style', from: from7, style: harder },
    ]);
  });

  it('survives Update race time and Change running days', () => {
    const easier = progressive('comfortable');
    const styled = changeStyle(bench, { from: from5, style: easier }, today).proposed;
    const from6 = mondayOfWeek(bench, 6);
    const result = { distanceM: 5000, timeS: 1410, date: addDays(from5, 2) };
    const recalibrated = recalibrate(styled, result).proposed;
    const moved = changeDays(styled, { from: from6, days: four }, today).proposed;
    for (const plan of [recalibrated, moved]) {
      expect(plan.adjustments).toContainEqual({ kind: 'style', from: from5, style: easier });
      expect(plan.weeks.filter((w) => w.startDate >= from6).every((w) => quality(w) <= 1)).toBe(
        true,
      );
    }
  });

  it('keeps a later days record when the style changes earlier', () => {
    const from7 = mondayOfWeek(bench, 7);
    const moved = changeDays(bench, { from: from7, days: four }, today).proposed;
    const style = progressive('comfortable');
    const { proposed } = changeStyle(moved, { from: from5, style }, today);
    expect(proposed.adjustments).toEqual([
      { kind: 'days', from: from7, days: four },
      { kind: 'style', from: from5, style },
    ]);
  });

  it('keeps a later style record when the days change earlier', () => {
    const from7 = mondayOfWeek(bench, 7);
    const style = progressive('comfortable');
    const styled = changeStyle(bench, { from: from7, style }, today).proposed;
    const { proposed } = changeDays(styled, { from: from5, days: four }, today);
    expect(proposed.adjustments).toEqual([
      { kind: 'style', from: from7, style },
      { kind: 'days', from: from5, days: four },
    ]);
  });

  it('keeps a trip, an easing and a tune-up', () => {
    const from4 = mondayOfWeek(bench, 4);
    const trip = { start: addDays(from4, 7), end: addDays(from4, 9), running: 'none' } as const;
    const window = { start: addDays(from4, 14), days: 3 };
    const raceDay = bench.request.kind === 'race' ? bench.request.race.date : today;
    const tuneUp = { date: addDays(from4, 25), distanceM: 5000, name: 'Parkrun' };
    expect(addDays(tuneUp.date, 14) <= raceDay).toBe(true);
    let plan = goAway(bench, trip, today).proposed;
    plan = easeOff(plan, window, today).proposed;
    plan = addTuneUp(plan, tuneUp, today).proposed;
    const style = steady('comfortable');
    const { proposed } = changeStyle(plan, { from: from4, style }, today);
    expect(runs(proposed, trip.start, trip.end)).toEqual([]);
    expect(proposed.adjustments).toEqual([
      ...(plan.adjustments ?? []),
      { kind: 'style', from: from4, style },
    ]);
    expect(proposed.weeks.find((w) => w.adjustment === 'easing')).toBeDefined();
    expect(
      proposed.weeks
        .flatMap((w) => w.sessions)
        .some((s) => s.kind === 'tuneUp' && s.date === tuneUp.date),
    ).toBe(true);
  });

  it('gives the next plan the latest style', () => {
    const style = steady('balanced');
    const { proposed } = changeStyle(bench, { from: from5, style }, today);
    expect(proposed.nextPlan?.style).toEqual(style);
  });
});

describe('style records elsewhere', () => {
  it('extendPlan uses the style in effect at the end', () => {
    const request = RUNNERS.baseOpenEnded as Extract<PlanRequest, { kind: 'base' }>;
    const base = generatePlan({ ...request, base: { ceilingKm: 80 } });
    expect(base.request.style.volume).toBe('progressive');
    const first = base.weeks[0]?.startDate as IsoDate;
    const from9 = mondayOfWeek(base, 9);
    const styled = changeStyle(
      base,
      { from: from9, style: steady(base.request.style.difficulty) },
      first,
    ).proposed;
    const extended = extendPlan(styled).proposed;
    const end = (base.weeks.at(-1) as Week).startDate;
    const added = extended.weeks.filter((w) => w.startDate > end && isLoaded(w)).length;
    expect(added).toBeGreaterThan(1);
    // Across all the added loaded weeks: one week's goal rounding alone is about 1 %
    expectGrowthAt(extended, addDays(end, 7), GROWTH.steady, added);
  });

  it('repeatWeek moves a later style record on a week and keeps an earlier one', () => {
    const walk = generatePlan(RUNNERS.runWalkFirstTimer as PlanRequest);
    const style = progressive('challenging');
    const records = [
      { kind: 'style', from: mondayOfWeek(walk, 2), style },
      { kind: 'style', from: mondayOfWeek(walk, 5), style: steady('balanced') },
    ] as const;
    const { proposed } = repeatWeek({ ...walk, adjustments: records }, 3);
    expect(proposed.adjustments).toEqual([
      records[0],
      { ...records[1], from: addDays(records[1].from, 7) },
    ]);
  });
});
