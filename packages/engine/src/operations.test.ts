import { checkPlan } from './checks.js';
import { addDays, weekdayOf } from './dates.js';
import { InvalidRequestError } from './errors.js';
import { benchmarkRequest } from './fixtures/requests.js';
import { RUNNERS } from './fixtures/runners.js';
import { totals } from './fixtures/weeks.js';
import { applyRealign, easeOff, goAway, rebuiltWeek } from './adjust.js';
import { generatePlan, sortSessions } from './generate.js';
import { getTemplate } from './library.js';
import { logSession } from './log.js';
import { weekOfReason } from './reasons.js';
import {
  diffPlans,
  extendPlan,
  inMoveRange,
  moveDays,
  moveSession,
  plannedId,
  recalibrate,
  regenerateFrom,
  repeatWeek,
} from './operations.js';
import { GROWTH, INJURY_GROWTH_REDUCTION, LEVEL_LIMITS, LOADED_PHASES } from './tables.js';
import { shortenLimits, shortenSession } from './shorten.js';
import { addTuneUp } from './tuneup.js';
import type {
  IsoDate,
  Level,
  Plan,
  PlanRequest,
  Reason,
  RunDays,
  RunSession,
  Session,
  ShortenLimits,
  TuneUpSession,
  Week,
  Weekday,
} from './types.js';

type RaceRequest = Extract<PlanRequest, { kind: 'race' }>;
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

// Week-scoped warnings of `plan` for the weeks `keep` selects
function scopedWarnings(plan: Plan, keep: (week: number) => boolean): unknown[] {
  return plan.warnings.filter((r) => {
    const week = weekOfReason(r);
    return week !== undefined && keep(week);
  });
}

function errorOf(fn: () => unknown): unknown {
  try {
    fn();
  } catch (e) {
    return e;
  }
  throw new Error('expected a throw');
}

// A plan whose week `index` no longer adds up, as a corrupted stored plan might
function broken(plan: Plan, index: number): Plan {
  return {
    ...plan,
    weeks: plan.weeks.map((w) =>
      w.index === index ? { ...w, plannedDurationS: w.plannedDurationS + 600 } : w,
    ),
  };
}

describe('an operation on a plan that fails its checks', () => {
  const runWalk = generatePlan(runWalkRequest());
  const base = generatePlan(baseRequest());
  it.each([
    ['regenerateFrom', () => regenerateFrom(broken(benchPlan, 2), '2026-12-21', {})],
    [
      'recalibrate',
      () => recalibrate(broken(benchPlan, 2), { distanceM: 5000, timeS: 1410, date: '2026-12-17' }),
    ],
    ['repeatWeek', () => repeatWeek(broken(runWalk, 3), 2)],
    ['extendPlan', () => extendPlan(broken(base, 3))],
  ])('%s rejects the plan before using it', (_name, op) => {
    const e = errorOf(op);
    expect(e).toBeInstanceOf(InvalidRequestError);
    expect((e as InvalidRequestError).field).toBe('plan');
    expect((e as Error).message).toMatch(/plannedDuration/);
  });
});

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
  });

  it('refuses a days change that starts before the plan', () => {
    expect(() =>
      regenerateFrom(benchPlan, '2026-11-16', {
        days: { availableDays: ['tue', 'thu', 'sat'], longRunDay: 'sat', runsPerWeek: 3 },
      }),
    ).toThrow(expect.objectContaining({ field: 'fromDate', message: 'must fall within the plan' }));
  });

  it('ignores a tampered profile conversion pace', () => {
    const tampered = { ...benchPlan, profile: { ...benchPlan.profile, conversionPace: 0.001 } };
    const plan = regenerateFrom(tampered, '2026-12-21', { fitness: bench.fitness });
    expect(plan.request.fitness.conversionPace).toBe(benchPlan.profile.conversionPace);
    expect(week(plan, 5).plannedDurationS).toBe(week(benchPlan, 5).plannedDurationS);
  });

  it('rejects missing changes', () => {
    const e = errorOf(() => regenerateFrom(benchPlan, '2026-12-21', undefined as never));
    expect(e).toBeInstanceOf(InvalidRequestError);
    expect((e as InvalidRequestError).field).toBe('changes');
  });

  it('rejects a date that is not a real date', () => {
    const e = errorOf(() => regenerateFrom(benchPlan, '2026-13-01', {}));
    expect(e).toBeInstanceOf(InvalidRequestError);
    expect((e as InvalidRequestError).field).toBe('fromDate');
  });

  it('rejects a mid-week date in the last week, which leaves no week to regenerate', () => {
    const results = [{ distanceM: 5000, timeS: 1200, date: '2027-01-18' }];
    const e = errorOf(() =>
      regenerateFrom(benchPlan, '2027-01-20', { fitness: { ...bench.fitness, results } }),
    );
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

describe('regenerateFrom in mid-week', () => {
  // Wednesday of week 5; the changes apply from Monday of week 6
  const fromDate = '2026-12-23';
  const monday = '2026-12-28';
  const fitness = {
    ...bench.fitness,
    results: [{ distanceM: 5000, timeS: 2100, date: '2026-11-20' }],
  };
  const plan = regenerateFrom(benchPlan, fromDate, { fitness });
  const fresh = generatePlan(plan.request);
  const sessions = (p: Plan) => p.weeks.flatMap((w) => w.sessions);
  const before = (w: Week) => w.startDate < monday;

  it('keeps every week before the next Monday and takes the regenerated weeks from it', () => {
    expect(plan.weeks.filter(before)).toEqual(benchPlan.weeks.filter(before));
    expect(plan.weeks.filter((w) => !before(w))).toEqual(fresh.weeks.filter((w) => !before(w)));
  });

  it('keeps session ids unique', () => {
    const ids = sessions(plan).map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('changes no day before the next Monday', () => {
    const { days } = diffPlans(benchPlan, plan);
    expect(days.length).toBeGreaterThan(0);
    expect(days.every((d) => d.date >= monday)).toBe(true);
  });

  it('takes week warnings from the plan that built each week', () => {
    const early = (w: number) => w <= 5;
    expect(scopedWarnings(plan, early)).toEqual(scopedWarnings(benchPlan, early));
    expect(scopedWarnings(plan, (w) => !early(w))).toEqual(scopedWarnings(fresh, (w) => !early(w)));
  });

  it('regenerates a plan whose old week held a time trial the new result makes unneeded', () => {
    const request: PlanRequest = {
      kind: 'race',
      startDate: '2026-12-14',
      race: { date: '2027-02-21', distance: { customM: 28_581 }, elevation: 'flat' },
      runner: {
        level: 1,
        runsPerWeek: 3,
        availableDays: ['mon', 'tue', 'wed', 'thu', 'sat', 'sun'],
        longRunDay: 'sun',
        injuryHistory: true,
        canRunContinuouslyMinutes: 10,
      },
      fitness: { results: [] },
      style: { volume: 'steady', difficulty: 'comfortable' },
      strength: {
        enabled: false,
        sessionsPerWeek: 0,
        availableDays: [],
        legDay: 'withHardRuns',
        focus: 'overall',
        minutes: 45,
        equipment: 'gym',
      },
    };
    const estimated = generatePlan(request);
    const result = { distanceM: 21_097.5, timeS: 8563, date: '2026-12-28' };
    const regenerated = regenerateFrom(estimated, '2026-12-30', {
      fitness: { results: [result] },
    });
    expect(diffPlans(estimated, regenerated).days.every((d) => d.date >= '2027-01-04')).toBe(true);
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

  it('records a time-trial result as such', () => {
    const { proposed: p } = recalibrate(
      benchPlan,
      { ...result, source: 'timeTrial' },
      '2026-12-17',
    );
    expect(p.request.fitness.results[0]?.source).toBe('timeTrial');
  });

  it('chains a second recalibration on the proposed plan', () => {
    const second = recalibrate(proposed, { distanceM: 5000, timeS: 1380, date: '2027-01-07' });
    expect(second.proposed.profile.conversionPace).toBe(benchPlan.profile.conversionPace);
    expect(second.diff.days.every((d) => d.date >= '2027-01-11')).toBe(true);
  });

  it('extends a recalibrated open-ended base plan', () => {
    const base = generatePlan(baseRequest());
    const { proposed: recal } = recalibrate(base, { ...result, timeS: 1900 });
    const extended = extendPlan(recal).proposed;
    expect(extended.weeks.slice(0, recal.weeks.length)).toEqual(recal.weeks);
  });

  it('keeps the warnings of kept weeks and takes new ones only for regenerated weeks', () => {
    const estimated = generatePlan({ ...bench, fitness: { ...bench.fitness, results: [] } });
    const slow = recalibrate(estimated, { distanceM: 5000, timeS: 2100, date: '2026-12-16' });
    const kept = (w: number) => w <= 4;
    expect(scopedWarnings(slow.proposed, kept)).toEqual(scopedWarnings(estimated, kept));
    expect(slow.proposed.warnings).not.toContainEqual({
      code: 'TIME_TRIAL_SKIPPED',
      params: { week: 4 },
    });
    expect(slow.proposed.warnings.filter((r) => r.code === 'QUALITY_FIT_TO_WEEK')).toEqual(
      scopedWarnings(slow.proposed, (w) => w >= 1).filter(
        (r) => (r as { code: string }).code === 'QUALITY_FIT_TO_WEEK',
      ),
    );
  });

  it('drops a move in a regenerated week and keeps one in an earlier week', () => {
    const runOn = (plan: Plan, date: IsoDate) => {
      const run = plan.weeks
        .flatMap((w) => w.sessions)
        .find((s) => s.date === date && s.kind === 'run');
      if (!run) throw new Error(`no run on ${date}`);
      return run;
    };
    // Week 3 keeps its Saturday run on Sunday; week 5, regenerated, gets its Saturday run back
    const kept = moveSession(benchPlan, runOn(benchPlan, '2026-12-12').id, '2026-12-13').proposed;
    const moved = moveSession(kept, runOn(kept, '2026-12-26').id, '2026-12-25').proposed;
    const recalibrated = recalibrate(moved, result);
    expect(runOn(recalibrated.proposed, '2026-12-13')).toMatchObject({ movedFrom: '2026-12-12' });
    expect(runOn(recalibrated.proposed, '2026-12-26')).not.toHaveProperty('movedFrom');
    expect(
      recalibrated.proposed.weeks.flatMap((w) => w.sessions).filter((s) => s.date === '2026-12-25'),
    ).toEqual([]);
    const changed = recalibrated.diff.days.map((d) => d.date);
    expect(changed).toContain('2026-12-25');
    expect(changed).not.toContain('2026-12-13');
  });

  it('a result from weeks ago with notBefore today changes no week before next Monday', () => {
    const old = recalibrate(benchPlan, { ...result, date: '2026-11-05' }, '2026-12-17');
    expect(old.diff.days.length).toBeGreaterThan(0);
    expect(old.diff.days.every((d) => d.date >= '2026-12-21')).toBe(true);
  });

  it('rejects a notBefore that leaves no week to recalibrate', () => {
    const e = errorOf(() => recalibrate(benchPlan, result, '2027-02-01'));
    expect((e as InvalidRequestError).field).toBe('notBefore');
    expect((e as InvalidRequestError).message).toContain('leaves no week of the plan');
  });

  it('rejects a malformed notBefore', () => {
    const e = errorOf(() => recalibrate(benchPlan, result, 'tomorrow' as IsoDate));
    expect((e as InvalidRequestError).field).toBe('notBefore');
  });

  it('rejects a result after race day', () => {
    const e = errorOf(() => recalibrate(benchPlan, { ...result, date: '2027-02-01' }));
    expect((e as InvalidRequestError).field).toBe('result.date');
  });

  it('rejects a result no runner could run', () => {
    const e = errorOf(() => recalibrate(benchPlan, { ...result, timeS: 60 }));
    expect((e as InvalidRequestError).field).toBe('result');
  });

  it('refuses a run/walk plan', () => {
    const plan = generatePlan(runWalkRequest());
    const e = errorOf(() => recalibrate(plan, { ...result, date: '2026-11-25' }));
    expect((e as InvalidRequestError).field).toBe('kind');
  });

  it('rejects a result that leaves no week to recalibrate', () => {
    const e = errorOf(() => recalibrate(benchPlan, { ...result, date: '2027-01-24' }));
    expect((e as InvalidRequestError).field).toBe('result.date');
  });

  it('names the race distance when the new result leaves the race without a predicted time', () => {
    const plan = generatePlan({
      ...bench,
      race: { ...(bench as RaceRequest).race, distance: { customM: 300 } },
    });
    const e = errorOf(() => recalibrate(plan, { ...result, timeS: 900 }));
    expect(e).toBeInstanceOf(InvalidRequestError);
    expect((e as InvalidRequestError).field).toBe('race.distance');
  });

  it('rejects a malformed result', () => {
    const e = errorOf(() => recalibrate(benchPlan, { ...result, timeS: 0 }));
    expect((e as InvalidRequestError).field).toBe('result.timeS');
  });
});

describe('recalibrate with a tune-up race', () => {
  const result = { distanceM: 5000, timeS: 1410, date: '2026-12-17' };
  const withTuneUp = (date: IsoDate, extra: object = {}): Plan =>
    addTuneUp(benchPlan, { date, distanceM: 5000, name: 'Parkrun', ...extra }, bench.startDate)
      .proposed;
  const sessionsOf = (p: Plan, date: IsoDate): Session[] =>
    p.weeks.flatMap((w) => w.sessions).filter((s) => s.date === date);
  const easyOf = (p: Plan, date: IsoDate): RunSession =>
    sessionsOf(p, date).find((s): s is RunSession => s.kind === 'run') as RunSession;

  it('keeps a tune-up dated in the regenerated weeks, with its easing', () => {
    const plan = withTuneUp('2026-12-26');
    const { proposed } = recalibrate(plan, result);
    expect(sessionsOf(proposed, '2026-12-26')).toMatchObject([{ kind: 'tuneUp', goal: false }]);
    const eased = proposed.weeks
      .flatMap((w) => w.sessions)
      .filter((s) => s.kind === 'run' && s.why.some((r) => r.code.startsWith('TUNE_UP')));
    expect(eased.length).toBeGreaterThan(0);
  });

  it('predicts a non-goal tune-up from the new fitness and keeps a goal time', () => {
    const plain = recalibrate(withTuneUp('2026-12-26'), result).proposed;
    const goal = recalibrate(withTuneUp('2026-12-26', { goalTimeS: 1500 }), result).proposed;
    const time = (p: Plan): number => (sessionsOf(p, '2026-12-26')[0] as TuneUpSession).targetTimeS;
    expect(time(plain)).toBeLessThan(
      (sessionsOf(withTuneUp('2026-12-26'), '2026-12-26')[0] as TuneUpSession).targetTimeS,
    );
    expect(time(goal)).toBe(1500);
  });

  it('from the week after a weekend tune-up re-applies its recovery and long-run rules', () => {
    const plan = withTuneUp('2026-12-20');
    const { proposed } = recalibrate(plan, result);
    expect(sessionsOf(proposed, '2026-12-20')).toMatchObject([{ kind: 'tuneUp' }]);
    const day1 = easyOf(proposed, '2026-12-21');
    expect(day1.why).toContainEqual(expect.objectContaining({ code: 'TUNE_UP_AFTER' }));
    expect(day1).toMatchObject({ quality: false });
  });

  it('leaves a tune-up more than 7 days before the regenerated weeks alone', () => {
    const plan = withTuneUp('2026-12-12');
    const { proposed } = recalibrate(plan, result);
    expect(sessionsOf(proposed, '2026-12-12')).toEqual(sessionsOf(plan, '2026-12-12'));
    expect(diffPlans(plan, proposed).days.every((d) => d.date >= '2026-12-21')).toBe(true);
  });

  it('passes checkPlan with tune-ups before and inside the regenerated weeks', () => {
    const plan = addTuneUp(
      withTuneUp('2026-12-20'),
      { date: '2027-01-03', distanceM: 5000, name: 'Second' },
      bench.startDate,
    ).proposed;
    const { proposed } = recalibrate(plan, result);
    expect(() => checkPlan(proposed)).not.toThrow();
    expect(sessionsOf(proposed, '2027-01-03')).toMatchObject([{ kind: 'tuneUp' }]);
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
  });

  it('moves the next plan back a week', () => {
    expect(proposed.nextPlan?.startDate).toBe(addDays(plan.nextPlan?.startDate ?? '', 7));
  });

  it('leaves weeks before the repeat out of the diff', () => {
    expect(diff.days.every((d) => d.date >= week(proposed, 3).startDate)).toBe(true);
  });

  it('moves week warnings with their weeks and copies those of the repeated week', () => {
    const downgraded = generatePlan(runWalkRequest());
    const training = downgraded.weeks.filter((w) => w.index >= 1);
    for (const w of training) {
      expect(scopedWarnings(downgraded, (x) => x === w.index)).toContainEqual(
        expect.objectContaining({ code: 'STRENGTH_DOWNGRADED' }),
      );
    }
    const repeated = repeatWeek(downgraded, 2).proposed;
    for (const w of repeated.weeks.filter((x) => x.index >= 1)) {
      const source = w.index <= 2 ? w.index : w.index - 1;
      const moved = (scopedWarnings(downgraded, (x) => x === source) as Reason[]).map((r) =>
        'params' in r ? { ...r, params: { ...r.params, week: w.index } } : r,
      );
      expect(scopedWarnings(repeated, (x) => x === w.index)).toEqual(moved);
    }
  });

  describe('a repeated week holds the sessions planned for it', () => {
    const [start, next] = [week(plan, 2).startDate, week(plan, 3).startDate];
    const on = (p: Plan, date: IsoDate) =>
      p.weeks.flatMap((w) => w.sessions).find((s) => s.kind === 'run' && s.date === date);
    const moved = (p: Plan, from: IsoDate, to: IsoDate): Plan =>
      moveSession(p, (on(p, from) as Session).id, to).proposed;
    const later = (date: IsoDate) => addDays(date, 7);
    const lastRun = week(plan, 2)
      .sessions.filter((s) => s.kind === 'run')
      .at(-1) as Session;
    const sunday = addDays(start, 6);

    const planned = (p: Plan) => p.weeks.flatMap((w) => w.sessions).map(plannedId);
    const copyOf = (p: Plan) => week(repeatWeek(p, 2).proposed, 3);
    // The copy of the week as it was planned
    const usual = copyOf(plan);

    it('one moved in from the week before', () => {
      const from = (week(plan, 1).sessions.at(-1) as Session).date;
      const before = moved(plan, from, addDays(start, 2));
      expect(on(before, addDays(start, 2))).toMatchObject({ movedFrom: from });
      const after = repeatWeek(before, 2).proposed;
      expect(week(after, 3)).toEqual(usual);
      expect(week(after, 2)).toEqual(week(before, 2));
      expect(new Set(planned(after)).size).toBe(planned(after).length);
    });

    it('one moved out to the week before', () => {
      const before = moved(plan, start, addDays(start, -1));
      const after = repeatWeek(before, 2).proposed;
      expect(week(after, 3)).toEqual(usual);
      expect(on(after, addDays(start, -1))).toEqual(on(before, addDays(start, -1)));
    });

    it('one moved out to the week after, which moves on with that week', () => {
      const before = moved(plan, lastRun.date, addDays(next, 2));
      const after = repeatWeek(before, 2).proposed;
      expect(week(after, 3)).toEqual(usual);
      expect(on(after, later(addDays(next, 2)))).toMatchObject({ movedFrom: lastRun.date });
      expect(new Set(planned(after)).size).toBe(planned(after).length);
    });

    it('one planned for the next week but run in the repeated one', () => {
      const before = moved(plan, next, sunday);
      const { id, date } = on(before, sunday) as Session;
      const done = logSession(before, { sessionId: id, date, status: 'done', effort: 3 }, date);
      const after = repeatWeek(done, 2).proposed;
      expect(week(after, 3)).toEqual(usual);
      expect(on(after, sunday)).toEqual({ ...on(done, sunday), movedFrom: later(next) });
      expect(after.log).toEqual(done.log);
      expect(on(after, later(next))).toBeUndefined();
      expect(new Set(planned(after)).size).toBe(planned(after).length);
    });

    describe('and only their mark', () => {
      const least = (p: Plan, s: Session) => ({
        seconds: (shortenLimits(p, s.id, start) as ShortenLimits).minS,
      });
      const shortenedOn = (p: Plan, date: IsoDate): Plan => {
        const s = on(p, date) as Session;
        return shortenSession(p, s.id, least(p, s), start).proposed;
      };

      it('not that of a shortened run of the next week', () => {
        const before = shortenedOn(moved(plan, next, sunday), sunday);
        expect(week(before, 2).adjustment).toBe('shortened');
        const after = repeatWeek(before, 2).proposed;
        expect(week(after, 3)).toEqual(usual);
        expect(week(after, 2).adjustment).toBe('shortened');
      });

      it('not that of a shortened run that is back in the next week', () => {
        const back = moved(shortenedOn(moved(plan, next, sunday), sunday), sunday, next);
        expect(week(back, 2).adjustment).toBe('shortened');
        expect(week(repeatWeek(back, 2).proposed, 3)).toEqual(usual);
      });

      it('not that of an eased strength session of the next week', () => {
        const strength = week(plan, 3).sessions.find((s) => s.kind === 'strength') as Session;
        const here = moveSession(plan, strength.id, sunday).proposed;
        const eased = easeOff(here, { start: sunday, days: 3 }, start).proposed;
        expect(week(eased, 2).adjustment).toBe('easing');
        expect(week(repeatWeek(eased, 2).proposed, 3)).toEqual(usual);
      });

      it('that of a shortened run of their own', () => {
        const both = shortenedOn(shortenedOn(moved(plan, next, sunday), sunday), lastRun.date);
        expect(copyOf(both).adjustment).toBe('shortened');
      });

      it('that of a trip, which removed sessions', () => {
        const trip = { start: addDays(start, 2), end: addDays(start, 3), running: 'none' } as const;
        const away = goAway(moved(plan, next, sunday), trip, start).proposed;
        expect(week(away, 2).adjustment).toBe('away');
        expect(copyOf(away).adjustment).toBe('away');
      });
    });

    it('keeps a move within the week', () => {
      const within = moved(moved(plan, next, sunday), lastRun.date, addDays(start, 4));
      expect(copyOf(within).sessions).toContainEqual(
        expect.objectContaining({ date: addDays(start, 11), movedFrom: later(lastRun.date) }),
      );
    });

    it('all on their planned days when one that crossed left its day to another', () => {
      const out = moved(plan, start, addDays(start, -1));
      expect(copyOf(moved(out, lastRun.date, start))).toEqual(usual);
    });
  });

  it('leaves a repeated plan out of regeneration with a typed error', () => {
    const e = errorOf(() => regenerateFrom(proposed, week(proposed, 4).startDate, {}));
    expect((e as InvalidRequestError).field).toBe('plan.weeks');
  });

  it.each(['0x1', ' 1', '1e0', ''])('rejects a session id ending in %j', (suffix) => {
    const [first, ...rest] = plan.weeks as [Week, ...Week[]];
    const [session, ...others] = first.sessions as [Session, ...Session[]];
    const tampered: Plan = {
      ...plan,
      weeks: [
        {
          ...first,
          sessions: [{ ...session, id: `${session.date}-${session.kind}-${suffix}` }, ...others],
        },
        ...rest,
      ],
    };
    const e = errorOf(() => repeatWeek(tampered, first.index));
    expect(e).toBeInstanceOf(InvalidRequestError);
    expect((e as InvalidRequestError).field).toBe('plan');
  });

  it('refuses a race plan', () => {
    const e = errorOf(() => repeatWeek(benchPlan, 2));
    expect((e as InvalidRequestError).field).toBe('kind');
  });

  it.each([0, 99, 1.5, -1])('rejects week %s', (index) => {
    const e = errorOf(() => repeatWeek(plan, index));
    expect((e as InvalidRequestError).field).toBe('weekIndex');
  });

  it('rejects the lead-in week', () => {
    const withLeadIn = generatePlan({ ...runWalkRequest(), startDate: '2026-11-25' });
    expect(withLeadIn.weeks[0]?.index).toBe(0);
    const e = errorOf(() => repeatWeek(withLeadIn, 0));
    expect((e as InvalidRequestError).field).toBe('weekIndex');
  });
});

describe('extendPlan', () => {
  it('adds four weeks to an open-ended base plan and keeps the first twelve', () => {
    const plan = generatePlan(baseRequest());
    const extended = extendPlan(plan).proposed;
    expect(extended.weeks.filter((w) => w.index >= 1)).toHaveLength(16);
    expect(extended.weeks.slice(0, plan.weeks.length)).toEqual(plan.weeks);
    expect(extended.phases).toEqual([{ name: 'base', startWeek: 1, endWeek: 16 }]);
    expect(extendPlan(extended).proposed.weeks.filter((w) => w.index >= 1)).toHaveLength(20);
  });

  it('proposes the added weeks as a diff for the runner to confirm', () => {
    const plan = generatePlan(baseRequest());
    const { proposed, diff } = extendPlan(plan);
    const firstAdded = week(proposed, 13).startDate;
    expect(diff).toEqual(diffPlans(plan, proposed));
    expect(diff.days.length).toBeGreaterThan(0);
    expect(diff.days.every((d) => d.date >= firstAdded && d.before.length === 0)).toBe(true);
  });

  it('keeps the warnings of the kept weeks and takes those of the added weeks', () => {
    // Strength the day after the long run is downgraded in every week
    const request: PlanRequest = {
      ...baseRequest(),
      runner: { ...bench.runner, runsPerWeek: 2, availableDays: ['tue', 'thu'], longRunDay: 'thu' },
      strength: {
        enabled: true,
        sessionsPerWeek: 1,
        availableDays: ['fri'],
        legDay: 'separate',
        focus: 'overall',
        minutes: 45,
        equipment: 'gym',
      },
    };
    const plan = generatePlan(request);
    const extended = extendPlan(plan).proposed;
    const longer = generatePlan({ ...request, base: { ceilingKm: 40, weeks: 16 } });
    const kept = (w: number) => w <= 12;
    const added = (w: number) => w > 12;
    expect(scopedWarnings(plan, kept).length).toBeGreaterThan(0);
    expect(scopedWarnings(longer, added).length).toBeGreaterThan(0);
    expect(scopedWarnings(extended, kept)).toEqual(scopedWarnings(plan, kept));
    expect(scopedWarnings(extended, added)).toEqual(scopedWarnings(longer, added));
  });

  it('goes by the request, not the openEnded flag', () => {
    const open = generatePlan(baseRequest());
    expect(extendPlan({ ...open, openEnded: false }).proposed.weeks.length).toBe(
      open.weeks.length + 4,
    );
    const fixed = generatePlan(baseRequest(8));
    const e = errorOf(() => extendPlan({ ...fixed, openEnded: true }));
    expect((e as InvalidRequestError).field).toBe('kind');
  });

  it('stops at the longest base plan', () => {
    let plan = generatePlan(baseRequest());
    for (let i = 0; i < 10; i++) plan = extendPlan(plan).proposed;
    expect(plan.weeks.filter((w) => w.index >= 1)).toHaveLength(52);
    const e = errorOf(() => extendPlan(plan));
    expect(e).toBeInstanceOf(InvalidRequestError);
    expect((e as InvalidRequestError).field).toBe('plan');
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

describe('moveSession', () => {
  // Week 2 of the benchmark: Mon long, Tue easy, Wed upper, Thu reps + lower, Sat easy
  const onDate = (plan: Plan, date: string): Session[] =>
    plan.weeks.flatMap((w) => w.sessions).filter((s) => s.date === date);
  const idOf = (plan: Plan, date: string, kind: Session['kind']): string => {
    const found = onDate(plan, date).find((s) => s.kind === kind);
    if (!found) throw new Error(`no ${kind} on ${date}`);
    return found.id;
  };
  const move = (plan: Plan, from: string, kind: Session['kind'], to: string, until?: IsoDate) =>
    moveSession(plan, idOf(plan, from, kind), to, until);
  const field = (fn: () => unknown): unknown => (errorOf(fn) as InvalidRequestError).field;

  it('moving a run swaps its whole day with the target day', () => {
    const { proposed, diff } = move(benchPlan, '2026-12-03', 'run', '2026-12-05');
    const thursday = onDate(benchPlan, '2026-12-03');
    const saturday = onDate(benchPlan, '2026-12-05');
    expect(onDate(proposed, '2026-12-05').map((s) => s.kind)).toEqual(['run', 'strength']);
    expect(onDate(proposed, '2026-12-05')).toEqual(
      thursday.map((s) => ({
        ...s,
        date: '2026-12-05',
        id: s.id.replace('12-03', '12-05'),
        movedFrom: '2026-12-03',
      })),
    );
    expect(onDate(proposed, '2026-12-03')).toEqual(
      saturday.map((s) => ({
        ...s,
        date: '2026-12-03',
        id: s.id.replace('12-05', '12-03'),
        movedFrom: '2026-12-05',
      })),
    );
    expect(diff.days.map((d) => d.date)).toEqual(['2026-12-03', '2026-12-05']);
  });

  it('moving a run onto a day with a run and a strength session swaps both and keeps run-before-strength order', () => {
    const { proposed } = move(benchPlan, '2026-12-01', 'run', '2026-12-03');
    expect(onDate(proposed, '2026-12-01').map((s) => s.kind)).toEqual(['run', 'strength']);
    expect(onDate(proposed, '2026-12-03').map((s) => s.kind)).toEqual(['run']);
    expect(week(proposed, 2).sessions.map((s) => s.date)).toEqual(
      [...week(proposed, 2).sessions.map((s) => s.date)].sort(),
    );
  });

  it('moving a strength session moves only it, and swaps with a strength session already on the target day', () => {
    const swapped = move(benchPlan, '2026-12-02', 'strength', '2026-12-03').proposed;
    expect(onDate(swapped, '2026-12-03').map((s) => s.kind)).toEqual(['run', 'strength']);
    const upper = onDate(swapped, '2026-12-03').find((s) => s.kind === 'strength');
    const lower = onDate(swapped, '2026-12-02').find((s) => s.kind === 'strength');
    expect([upper?.movedFrom, lower?.movedFrom]).toEqual(['2026-12-02', '2026-12-03']);
    expect(onDate(swapped, '2026-12-03').find((s) => s.kind === 'run')).toEqual(
      onDate(benchPlan, '2026-12-03').find((s) => s.kind === 'run'),
    );
    const joined = move(benchPlan, '2026-12-02', 'strength', '2026-12-05').proposed;
    expect(onDate(joined, '2026-12-05').map((s) => s.kind)).toEqual(['run', 'strength']);
    expect(onDate(joined, '2026-12-02')).toEqual([]);
  });

  const kinds = (plan: Plan, date: string) =>
    onDate(plan, date).map((s) => (s.kind === 'strength' ? s.type : s.kind));

  it('a run joins the strength session of a day without a run', () => {
    const { proposed, diff } = move(benchPlan, '2026-12-01', 'run', '2026-12-02');
    expect(kinds(proposed, '2026-12-02')).toEqual(['run', 'upper']);
    expect(onDate(proposed, '2026-12-01')).toEqual([]);
    expect(onDate(proposed, '2026-12-02').at(-1)).toEqual(onDate(benchPlan, '2026-12-02')[0]);
    expect(diff.days.map((d) => d.date)).toEqual(['2026-12-01', '2026-12-02']);
  });

  it('a run that joined a strength session leaves without it', () => {
    const joined = move(benchPlan, '2026-12-01', 'run', '2026-12-02').proposed;
    expect(move(joined, '2026-12-02', 'run', '2026-12-01').proposed).toEqual(benchPlan);
    const onward = move(joined, '2026-12-02', 'run', '2026-12-04').proposed;
    expect(kinds(onward, '2026-12-02')).toEqual(['upper']);
    expect(kinds(onward, '2026-12-04')).toEqual(['run']);
  });

  it('a run that swaps back leaves the strength session it had joined', () => {
    const joined = move(benchPlan, '2026-12-01', 'run', '2026-12-02').proposed;
    const { proposed } = move(joined, '2026-12-05', 'run', '2026-12-02');
    expect(kinds(proposed, '2026-12-02')).toEqual(['run', 'upper']);
    expect(kinds(proposed, '2026-12-05')).toEqual(['run']);
  });

  it('a run with its own strength session swaps that with the one on a day without a run', () => {
    const { proposed } = move(benchPlan, '2026-12-03', 'run', '2026-12-02');
    expect(kinds(proposed, '2026-12-02')).toEqual(['run', 'lower']);
    expect(kinds(proposed, '2026-12-03')).toEqual(['upper']);
  });

  it('a day never gets two strength sessions when a joined run swaps with a run and its strength', () => {
    const joined = move(benchPlan, '2026-12-01', 'run', '2026-12-02').proposed;
    const { proposed } = move(joined, '2026-12-02', 'run', '2026-12-03');
    expect(kinds(proposed, '2026-12-02')).toEqual(['run', 'lower']);
    expect(kinds(proposed, '2026-12-03')).toEqual(['run', 'upper']);
  });

  it('a hard run and its leg day that moved together keep moving together', () => {
    const moved = move(benchPlan, '2026-12-03', 'run', '2026-12-04').proposed;
    const { proposed } = move(moved, '2026-12-04', 'run', '2026-12-05');
    expect(kinds(proposed, '2026-12-05')).toEqual(['run', 'lower']);
  });

  describe('with a tune-up race', () => {
    const tuneUp: TuneUpSession = {
      kind: 'tuneUp',
      id: '2026-12-05-tuneUp-1',
      date: '2026-12-05',
      name: 'Parkrun',
      distanceM: 5000,
      targetTimeS: 1500,
      goal: false,
      effort: 5,
      why: [],
    };
    const tuned: Plan = {
      ...benchPlan,
      weeks: benchPlan.weeks.map((w) =>
        w.sessions.some((s) => s.date === tuneUp.date)
          ? rebuiltWeek(w, [...w.sessions.filter((s) => s.date !== tuneUp.date), tuneUp], 'tuneUp')
          : w,
      ),
    };

    it('refuses to move the tune-up', () => {
      const e = errorOf(() => moveSession(tuned, tuneUp.id, '2026-12-04')) as InvalidRequestError;
      expect([e.field, e.message]).toEqual(['sessionId', 'a tune-up race cannot move']);
    });

    it('refuses to move a run onto the tune-up date', () => {
      expect(field(() => move(tuned, '2026-12-01', 'run', '2026-12-05'))).toBe('toDate');
    });
  });

  it('moves a session onto the last day given', () => {
    const { proposed } = move(benchPlan, '2026-12-03', 'run', '2026-12-05', '2026-12-05');
    expect(onDate(proposed, '2026-12-05')[0]).toMatchObject({ movedFrom: '2026-12-03' });
  });

  it('moving a session back to its original date clears movedFrom', () => {
    const first = move(benchPlan, '2026-12-03', 'run', '2026-12-05').proposed;
    const back = move(first, '2026-12-05', 'run', '2026-12-03').proposed;
    expect(back).toEqual(benchPlan);
  });

  it('keeps the first planned date across repeated moves', () => {
    const first = move(benchPlan, '2026-12-01', 'run', '2026-12-02').proposed;
    const second = move(first, '2026-12-02', 'run', '2026-12-04').proposed;
    expect(onDate(second, '2026-12-04').find((s) => s.kind === 'run')).toMatchObject({
      movedFrom: '2026-12-01',
    });
  });

  it('a move that breaks a coaching rule returns the warning it introduced, and none it did not', () => {
    const first = move(benchPlan, '2026-12-03', 'run', '2026-12-04');
    expect(first.warnings).toEqual([
      { code: 'MOVED_RUN_UNAVAILABLE', params: { week: 2, date: '2026-12-04' } },
    ]);
    const second = move(first.proposed, '2026-12-01', 'run', '2026-12-02');
    expect(second.warnings).toEqual([
      { code: 'MOVED_RUN_UNAVAILABLE', params: { week: 2, date: '2026-12-02' } },
    ]);
  });

  it('existing operations return no warnings', () => {
    const result = { distanceM: 5000, timeS: 1500, date: '2026-12-03' };
    expect(recalibrate(benchPlan, result).warnings).toEqual([]);
  });

  it('allows a lead-in week session onto the week start day', () => {
    const leadIn = generatePlan({ ...bench, startDate: '2026-11-25' });
    const { proposed } = move(leadIn, '2026-11-26', 'run', '2026-11-25');
    expect(onDate(proposed, '2026-11-25').map((s) => s.kind)).toEqual(['run']);
  });

  describe('rejects', () => {
    const leadIn = generatePlan({ ...bench, startDate: '2026-11-25' });
    const raceWeek = benchPlan.weeks.at(-1) as Week;
    const thursdayRace = generatePlan({
      ...bench,
      startDate: '2026-11-25',
      race: { ...(bench as RaceRequest).race, date: '2027-01-21' },
    });

    it('an unknown session id', () => {
      expect(field(() => moveSession(benchPlan, 'nope', '2026-12-04'))).toBe('sessionId');
    });

    it('a race session', () => {
      const race = raceWeek.sessions.find((s) => s.kind === 'race') as Session;
      expect(field(() => moveSession(benchPlan, race.id, '2027-01-23'))).toBe('sessionId');
    });

    it('a target after the last day given', () => {
      expect(field(() => move(benchPlan, '2026-12-03', 'run', '2026-12-05', '2026-12-04'))).toBe(
        'toDate',
      );
    });

    it('the race day as a target', () => {
      expect(field(() => move(benchPlan, '2027-01-18', 'run', '2027-01-24'))).toBe('toDate');
    });

    it('a day after the race in race week', () => {
      expect(field(() => move(thursdayRace, '2027-01-18', 'run', '2027-01-22'))).toBe('toDate');
    });

    it('a day two weeks away', () => {
      expect(field(() => move(benchPlan, '2026-12-01', 'run', '2026-12-15'))).toBe('toDate');
    });

    it('a day before the start of a lead-in week', () => {
      expect(field(() => move(leadIn, '2026-11-26', 'run', '2026-11-24'))).toBe('toDate');
    });

    it("the session's own date", () => {
      expect(field(() => move(benchPlan, '2026-12-01', 'run', '2026-12-01'))).toBe('toDate');
    });

    it.each(['2026-13-01', 'tomorrow', '', '2026-12-02T09:00', '2026-12-031'])(
      'a malformed date %j',
      (to) => {
        expect(field(() => move(benchPlan, '2026-12-01', 'run', to))).toBe('toDate');
      },
    );
  });

  // Done on a treadmill, its speeds still to be typed
  describe('with a waiting run', () => {
    const waits = idOf(benchPlan, '2026-12-05', 'run');
    const other = idOf(benchPlan, '2026-12-03', 'run');
    const code = (fn: () => unknown): string | undefined =>
      (errorOf(fn) as InvalidRequestError).problem?.code;

    it('does not move the run', () => {
      expect(
        code(() => moveSession(benchPlan, waits, '2026-12-04', undefined, { waiting: [waits] })),
      ).toBe('move-logged');
      expect(moveDays(benchPlan, waits, undefined, [waits])).toEqual([]);
    });

    it('does not swap the run away', () => {
      expect(
        code(() => moveSession(benchPlan, other, '2026-12-05', undefined, { waiting: [waits] })),
      ).toBe('move-on-logged');
      const free = moveDays(benchPlan, other);
      expect(free).toContain('2026-12-05');
      expect(moveDays(benchPlan, other, undefined, [waits])).toEqual(
        free.filter((day) => day !== '2026-12-05'),
      );
    });
  });

  describe('across weeks', () => {
    const problem = (fn: () => unknown): string | undefined =>
      (errorOf(fn) as InvalidRequestError).problem?.code;
    const runOn = (plan: Plan, date: string): RunSession => {
      const run = onDate(plan, date).find((s): s is RunSession => s.kind === 'run');
      if (!run) throw new Error(`no run on ${date}`);
      return run;
    };

    it("moves Monday's long run to the Sunday before", () => {
      const long = runOn(benchPlan, '2026-12-07');
      const { proposed, weekChanges, diff } = move(benchPlan, '2026-12-07', 'run', '2026-12-06');
      expect(week(proposed, 2).sessions.at(-1)).toEqual({
        ...long,
        id: '2026-12-06-run-1',
        date: '2026-12-06',
        movedFrom: '2026-12-07',
      });
      expect(onDate(proposed, '2026-12-07')).toEqual([]);
      for (const [index, sign] of [
        [2, 1],
        [3, -1],
      ] as const) {
        const before = week(benchPlan, index);
        expect(totals(week(proposed, index))).toEqual({
          plannedDurationS: before.plannedDurationS + sign * long.estimatedDurationS,
          plannedDistanceM:
            (before.plannedDistanceM ?? NaN) + sign * (long.estimatedDistanceM ?? NaN),
        });
      }
      expect(weekChanges).toEqual(
        [2, 3].map((index) => ({
          index,
          before: totals(week(benchPlan, index)),
          after: totals(week(proposed, index)),
        })),
      );
      expect(diff.days.map((d) => d.date)).toEqual(['2026-12-06', '2026-12-07']);
    });

    it('moves a session to the week after', () => {
      const { proposed, weekChanges } = move(benchPlan, '2026-12-05', 'run', '2026-12-13');
      expect(week(proposed, 3).sessions.at(-1)).toMatchObject({
        date: '2026-12-13',
        movedFrom: '2026-12-05',
      });
      expect(onDate(proposed, '2026-12-05')).toEqual([]);
      expect(weekChanges?.map((c) => c.index)).toEqual([2, 3]);
    });

    it('takes its planned strength along', () => {
      const { proposed } = move(benchPlan, '2026-12-03', 'run', '2026-12-13');
      expect(kinds(proposed, '2026-12-13')).toEqual(['run', 'lower']);
      expect(onDate(proposed, '2026-12-03')).toEqual([]);
    });

    it('swaps two runs across weeks', () => {
      const { proposed } = move(benchPlan, '2026-12-07', 'run', '2026-12-05');
      expect(week(proposed, 2).sessions).toContainEqual({
        ...runOn(benchPlan, '2026-12-07'),
        id: '2026-12-05-run-1',
        date: '2026-12-05',
        movedFrom: '2026-12-07',
      });
      expect(week(proposed, 3).sessions[0]).toEqual({
        ...runOn(benchPlan, '2026-12-05'),
        id: '2026-12-07-run-1',
        date: '2026-12-07',
        movedFrom: '2026-12-05',
      });
    });

    it.each([
      ['run', '2026-12-07', '2026-12-06'],
      ['run', '2026-12-07', '2026-12-05'],
      ['strength', '2026-12-02', '2026-12-08'],
    ] as const)('moving a %s of %s to %s and back gives the plan from before', (kind, from, to) => {
      const there = move(benchPlan, from, kind, to).proposed;
      expect(there).not.toEqual(benchPlan);
      expect(move(there, to, kind, from).proposed).toEqual(benchPlan);
    });

    it('counts the range from the planned week', () => {
      const there = move(benchPlan, '2026-12-07', 'run', '2026-12-06').proposed;
      expect(problem(() => move(there, '2026-12-06', 'run', '2026-11-29'))).toBe('move-other-week');
      const onward = move(there, '2026-12-06', 'run', '2026-12-20').proposed;
      expect(runOn(onward, '2026-12-20')).toMatchObject({ movedFrom: '2026-12-07' });
    });

    it('refuses a swap that takes the other run out of its range', () => {
      const there = move(benchPlan, '2026-12-05', 'run', '2026-12-11').proposed;
      expect(problem(() => move(there, '2026-12-14', 'run', '2026-12-11'))).toBe('move-other-week');
    });

    it('refuses a swap that takes the other strength session out of its range', () => {
      const there = move(benchPlan, '2026-12-02', 'strength', '2026-12-11').proposed;
      expect(problem(() => move(there, '2026-12-16', 'strength', '2026-12-11'))).toBe(
        'move-other-week',
      );
    });

    it.each(['2027-01-18', '2027-01-19', '2027-01-20'])(
      'refuses the week of a race on %s, Monday to Wednesday',
      (date) => {
        const plan = generatePlan({ ...bench, race: { ...(bench as RaceRequest).race, date } });
        const run = plan.weeks.at(-2)?.sessions.find((s) => s.kind === 'run') as Session;
        for (const day of ['2027-01-18', '2027-01-20', '2027-01-22']) {
          expect(problem(() => moveSession(plan, run.id, day))).toBe('move-race-week');
        }
      },
    );

    it('allows race week before a race at its end, and refuses the days from the race on', () => {
      const { proposed } = move(benchPlan, '2027-01-14', 'run', '2027-01-20');
      expect(runOn(proposed, '2027-01-20')).toMatchObject({ movedFrom: '2027-01-14' });
      expect(problem(() => move(benchPlan, '2027-01-14', 'run', '2027-01-24'))).toBe(
        'move-past-race',
      );
    });

    it('refuses days before a mid-week start and after until', () => {
      const leadIn = generatePlan({ ...bench, startDate: '2026-11-25' });
      expect(problem(() => move(leadIn, '2026-11-30', 'run', '2026-11-24'))).toBe(
        'move-other-week',
      );
      expect(
        week(move(leadIn, '2026-11-30', 'run', '2026-11-25').proposed, 0).sessions[0]?.date,
      ).toBe('2026-11-25');
      expect(problem(() => move(benchPlan, '2026-12-05', 'run', '2026-12-09', '2026-12-08'))).toBe(
        'move-after-plan',
      );
    });

    it("warns about hard days next to each other across a week's edge", () => {
      expect(move(benchPlan, '2026-12-10', 'run', '2026-12-06').warnings).toContainEqual({
        code: 'MOVED_HARD_ADJACENT',
        params: { week: 3, first: '2026-12-06', second: '2026-12-07' },
      });
    });

    it('a move that changes no week total has no weekChanges', () => {
      expect(move(benchPlan, '2026-12-03', 'run', '2026-12-05')).not.toHaveProperty('weekChanges');
      expect(move(benchPlan, '2026-12-02', 'strength', '2026-12-08')).not.toHaveProperty(
        'weekChanges',
      );
    });
  });

  describe('inMoveRange', () => {
    const run = onDate(benchPlan, '2026-12-07')[0] as Session;

    it('is the planned week, the one before and the one after', () => {
      const moved = move(benchPlan, '2026-12-07', 'run', '2026-12-06').proposed;
      for (const [plan, session] of [
        [benchPlan, run],
        [moved, onDate(moved, '2026-12-06')[0] as Session],
      ] as const) {
        const days = ['2026-11-29', '2026-11-30', '2026-12-10', '2026-12-20', '2026-12-21'];
        expect(days.filter((d) => inMoveRange(plan, session, d))).toEqual([
          '2026-11-30',
          '2026-12-10',
          '2026-12-20',
        ]);
      }
    });

    it('ends with the plan', () => {
      const first = benchPlan.weeks[0]?.sessions[0] as Session;
      const last = benchPlan.weeks.at(-1)?.sessions[0] as Session;
      expect(inMoveRange(benchPlan, first, '2026-11-22')).toBe(false);
      expect(inMoveRange(benchPlan, last, '2027-01-24')).toBe(true);
      expect(inMoveRange(benchPlan, last, '2027-01-25')).toBe(false);
    });
  });

  describe('moveDays', () => {
    // Tries `reach` days to each side: past the range of a session on its planned day
    const acceptedDays = (plan: Plan, s: Session, reach = 15): IsoDate[] =>
      Array.from({ length: 2 * reach + 1 }, (_, i) => addDays(s.date, i - reach)).filter((day) => {
        try {
          moveSession(plan, s.id, day);
          return true;
        } catch (e) {
          if (!(e instanceof InvalidRequestError)) throw e;
          return false;
        }
      });

    it('stops at the last day given', () => {
      const id = idOf(benchPlan, '2026-12-05', 'run');
      expect(moveDays(benchPlan, id, '2026-12-08').at(-1)).toBe('2026-12-08');
    });

    it('has no day for a session that cannot move', () => {
      const race = benchPlan.weeks.at(-1)?.sessions.find((s) => s.kind === 'race') as Session;
      expect(moveDays(benchPlan, race.id)).toEqual([]);
      expect(moveDays(benchPlan, 'nope')).toEqual([]);
    });

    it.each(Object.entries(RUNNERS))('lists exactly the days moveSession accepts: %s', (_, req) => {
      const plan = generatePlan(req);
      // All weeks of the eight plans take over 15 seconds, so a long plan gives some and its last,
      // the longest its first, middle and last
      const { length } = plan.weeks;
      const step = length > 16 ? 9 : length > 12 ? 4 : 2;
      const weeks = plan.weeks.filter((_, i) => i % step === 0 || i === length - 1);
      const sample = weeks.flatMap((w) => w.sessions);
      const kindsIn = (sessions: readonly Session[]) => new Set(sessions.map((s) => s.kind));
      expect(kindsIn(sample)).toEqual(kindsIn(plan.weeks.flatMap((w) => w.sessions)));
      for (const s of sample) expect(moveDays(plan, s.id), s.id).toEqual(acceptedDays(plan, s));
    });

    it('lists exactly the days moveSession accepts once sessions crossed a week', () => {
      const moves = [
        ['2026-12-07', 'run', '2026-12-06'],
        ['2026-12-05', 'run', '2026-12-11'],
        ['2026-12-16', 'strength', '2026-12-08'],
        ['2026-12-21', 'run', '2026-12-19'],
      ] as const;
      const plan = moves.reduce(
        (p, [from, kind, to]) => move(p, from, kind, to).proposed,
        benchPlan,
      );
      const near = [2, 3, 4, 5].flatMap((index) => week(plan, index).sessions);
      expect(near.filter((s) => 'movedFrom' in s)).toHaveLength(5);
      for (const s of near) expect(moveDays(plan, s.id), s.id).toEqual(acceptedDays(plan, s, 21));
    });
  });

  it("repeatWeek keeps a moved session's movedFrom in step with its date", () => {
    const plan = generatePlan(runWalkRequest());
    const run = week(plan, 2).sessions.find((s) => s.kind === 'run') as Session;
    const to = addDays(run.date, run.date === week(plan, 2).startDate ? 1 : -1);
    const moved = moveSession(plan, run.id, to).proposed;
    const copy = week(repeatWeek(moved, 2).proposed, 3).sessions.find(
      (s) => s.kind === 'run' && s.date === addDays(to, 7),
    );
    expect(copy).toMatchObject({ movedFrom: addDays(run.date, 7) });
  });
});

describe('plannedId', () => {
  const sessions = (plan: Plan): Session[] => plan.weeks.flatMap((w) => w.sessions);
  const runOn = (plan: Plan, date: string): Session => {
    const found = sessions(plan).find((s) => s.kind === 'run' && s.date === date);
    if (!found) throw new Error(`no run on ${date}`);
    return found;
  };

  it('is the id of a session that has not moved', () => {
    const run = runOn(benchPlan, '2026-12-03');
    expect(plannedId(run)).toBe(run.id);
  });

  it('is the id of a race', () => {
    const race = sessions(benchPlan).find((s) => s.kind === 'race') as Session;
    expect(plannedId(race)).toBe(race.id);
  });

  it('keeps the id on the planned day for a moved and a swapped-back run', () => {
    const thursday = runOn(benchPlan, '2026-12-03');
    const saturday = runOn(benchPlan, '2026-12-05');
    const { proposed } = moveSession(benchPlan, thursday.id, '2026-12-05');
    expect(plannedId(runOn(proposed, '2026-12-05'))).toBe(thursday.id);
    expect(plannedId(runOn(proposed, '2026-12-03'))).toBe(saturday.id);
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
            ...common,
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
    if (plan.request.kind === 'runWalk') {
      const e = errorOf(() =>
        recalibrate(plan, { distanceM: 5000, timeS: 1900, date: resultDate }),
      );
      expect((e as InvalidRequestError).field, name).toBe('kind');
      for (const w of plan.weeks.filter((x) => x.index >= 1)) {
        assertOk(name, `repeatWeek ${w.index}`, () => repeatWeek(plan, w.index).proposed);
      }
      return;
    }
    for (const timeS of [1200, 1500, 1900]) {
      assertOk(
        name,
        `recalibrate ${timeS}`,
        () => recalibrate(plan, { distanceM: 5000, timeS, date: resultDate }).proposed,
      );
    }
    for (const w of plan.weeks) {
      const regenerated = regenerateFrom(plan, w.startDate, {
        fitness: {
          ...plan.request.fitness,
          results: [{ distanceM: 5000, timeS: 1500, date: resultDate }],
        },
      });
      expect(() => checkPlan(regenerated), `${name}: regenerateFrom ${w.startDate}`).not.toThrow();
      const kept = (i: number) => i < w.index;
      expect(scopedWarnings(regenerated, kept), name).toEqual(scopedWarnings(plan, kept));
    }
    const volumeChange = { ...plan.request.fitness, weeklyVolumeKm: 60 };
    const refused = errorOf(() => regenerateFrom(plan, mid.startDate, { fitness: volumeChange }));
    expect(refused, name).toBeInstanceOf(InvalidRequestError);
    expect((refused as InvalidRequestError).field, name).toBe('fitness');
    if (plan.openEnded) {
      assertOk(name, 'extendPlan', () => extendPlan(extendPlan(plan).proposed).proposed);
    }
  });
});

describe('regenerating weeks after a trip or easing was recorded', () => {
  const result = { distanceM: 5000, timeS: 1410, date: '2026-12-17' };
  const today = '2026-12-01';
  const runsOn = (p: Plan, from: IsoDate, to: IsoDate): RunSession[] =>
    p.weeks
      .flatMap((w) => w.sessions)
      .filter((s): s is RunSession => s.kind === 'run' && s.date >= from && s.date <= to);
  const paceless = (s: RunSession): boolean =>
    [s.warmup, s.cooldown, ...s.blocks.flatMap((b) => b.steps)].every(
      (st) => st === undefined || st.target.pace === undefined,
    );

  it('recalibrate keeps a future trip', () => {
    const trip = { start: '2026-12-28', end: '2027-01-01', running: 'none' } as const;
    const tripped = goAway(benchPlan, trip, today).proposed;
    const { proposed } = recalibrate(tripped, result, today);
    expect(runsOn(proposed, trip.start, trip.end)).toEqual([]);
    expect(week(proposed, 7).adjustment).toBe('return');
    expect(proposed.adjustments).toEqual([{ kind: 'away', trip }]);
  });

  it('recalibrate keeps a future easing', () => {
    const hard = runsOn(benchPlan, '2026-12-28', '2027-01-03').find((r) => r.quality);
    if (!hard) throw new Error('no hard run in week 6');
    expect(paceless(hard)).toBe(false);
    const eased = easeOff(benchPlan, { start: hard.date, days: 3 }, today).proposed;
    const { proposed } = recalibrate(eased, result, today);
    expect(runsOn(proposed, hard.date, hard.date).every(paceless)).toBe(true);
    expect(proposed.adjustments).toEqual(eased.adjustments);
  });

  it('a trip just before the regenerated weeks has its return ramp re-applied inside them', () => {
    const tripped = goAway(
      benchPlan,
      { start: '2026-12-07', end: '2026-12-13', running: 'none' },
      today,
    ).proposed;
    expect(week(tripped, 4).adjustment).toBe('return');
    const plan = regenerateFrom(tripped, '2026-12-14', {});
    expect(week(plan, 4).adjustment).toBe('return');
    expect(week(plan, 3)).toBe(week(tripped, 3));
  });

  it('recalibrate keeps a realign ramp and the days before it', () => {
    const realign = { kind: 'realign', from: '2026-12-23', daysOff: 10 } as const;
    const realigned: Plan = { ...applyRealign(benchPlan, realign), adjustments: [realign] };
    const { proposed } = recalibrate(realigned, result, today);
    const plain = recalibrate(benchPlan, result, today).proposed;
    const before = (p: Plan) =>
      p.weeks.flatMap((w) => w.sessions).filter((s) => s.date < realign.from);
    expect(before(proposed)).toEqual(before(plain));
    expect([5, 6, 7].map((i) => week(proposed, i).adjustment)).toEqual([
      'return',
      'return',
      'return',
    ]);
    expect(week(proposed, 8).adjustment).toBeUndefined();
    expect(proposed.adjustments).toEqual([realign]);
  });

  it('repeatWeek moves a realign record after the repeated week and keeps an earlier one', () => {
    const runWalk = generatePlan(runWalkRequest());
    const realign = (week: Week) =>
      ({ kind: 'realign', from: addDays(week.startDate, 2), daysOff: 6 }) as const;
    const early = realign(week(runWalk, 2));
    const late = realign(week(runWalk, 5));
    const { proposed } = repeatWeek({ ...runWalk, adjustments: [early, late] }, 3);
    expect(proposed.adjustments).toEqual([early, realign(week(runWalk, 6))]);
  });
});

describe('regenerating weeks with the days in effect', () => {
  const half: PlanRequest = {
    ...bench,
    race: { date: '2027-03-21', distance: 'half', elevation: 'flat' },
  } as RaceRequest;
  const days = (availableDays: Weekday[], longRunDay: Weekday): RunDays => ({
    availableDays,
    longRunDay,
    runsPerWeek: availableDays.length,
  });
  const onDays = (request: PlanRequest, d: RunDays): PlanRequest => ({
    ...request,
    runner: { ...request.runner, ...d },
  });
  const runs = (w: Week): RunSession[] =>
    w.sessions.filter((s): s is RunSession => s.kind === 'run');
  const roleOf = (s: RunSession) => getTemplate(s.templateId).role;
  const isHard = (s: Session): boolean =>
    s.kind === 'run' && (roleOf(s) === 'long' || roleOf(s) === 'quality');
  const loaded = (w: Week): boolean =>
    LOADED_PHASES.includes(w.phase) && !w.isCutback && w.adjustment === undefined;

  const three = days(['tue', 'thu', 'sun'], 'sun');
  const four = days(['mon', 'tue', 'thu', 'sat'], 'sat');
  const five = days(['mon', 'tue', 'thu', 'fri', 'sun'], 'sun');
  const threeRuns = generatePlan(onDays(half, three));
  const from = week(threeRuns, 9).startDate;

  it('regenerated weeks use the days in effect', () => {
    const plan = regenerateFrom(threeRuns, from, { days: four });
    for (const w of plan.weeks.filter((x) => x.startDate >= from)) {
      for (const r of runs(w)) expect(four.availableDays).toContain(weekdayOf(r.date));
    }
    plan.weeks
      .filter((w) => w.startDate < from)
      .forEach((w, i) => expect(w).toBe(threeRuns.weeks[i]));
    expect(plan.adjustments).toEqual([{ kind: 'days', from, days: four }]);
  });

  it('long runs land on the new long-run day', () => {
    const plan = regenerateFrom(threeRuns, from, { days: four });
    const longs = plan.weeks
      .filter((w) => w.startDate >= from)
      .flatMap(runs)
      .filter((r) => roleOf(r) === 'long');
    expect(longs.length).toBeGreaterThan(0);
    for (const r of longs) expect(weekdayOf(r.date)).toBe('sat');
  });

  it('more runs never grow volume past maxGrowth over the last kept week', () => {
    expect(threeRuns.warnings).toContainEqual(
      expect.objectContaining({ code: 'VOLUME_LIMITED_BY_RUNS' }),
    );
    const plan = regenerateFrom(threeRuns, from, { days: five });
    expect(() => checkPlan(plan)).not.toThrow();
    const { maxGrowth } = LEVEL_LIMITS[half.runner.level];
    const loadedWeeks = plan.weeks.filter(loaded);
    loadedWeeks.forEach((w, i) => {
      const previous = loadedWeeks[i - 1];
      if (previous && w.startDate >= from) {
        expect(w.plannedDurationS).toBeLessThanOrEqual(
          previous.plannedDurationS * (1 + maxGrowth) + 60,
        );
      }
    });
    // The extra runs still lift the volume over the weeks
    expect(week(plan, 15).plannedDurationS).toBeGreaterThan(week(threeRuns, 15).plannedDurationS);
  });

  // The three-run plan falls behind the five-run curve from week 11, so a change at week 13 has
  // ground to catch up. From the last loaded week before `start`, each loaded week may grow by
  // `rate`; 1 % covers sessions rounding to half kilometres.
  const late = week(threeRuns, 13).startDate;
  const expectCatchUpAt = (plan: Plan, start: IsoDate, rate: (w: Week) => number) => {
    const loadedWeeks = plan.weeks.filter(loaded);
    const reference = loadedWeeks.filter((w) => w.startDate < start).at(-1) as Week;
    let boundS = reference.plannedDurationS;
    const later = loadedWeeks.filter((w) => w.startDate >= start);
    expect(later.length).toBeGreaterThan(1);
    for (const w of later) {
      boundS *= 1 + rate(w);
      expect(w.plannedDurationS).toBeLessThanOrEqual(boundS * 1.01);
    }
  };
  const steadyRequest = { ...half, style: { ...half.style, volume: 'steady' } } as PlanRequest;

  it('more runs on a Steady plan catch up at the steady rate', () => {
    const plan = regenerateFrom(generatePlan(onDays(steadyRequest, three)), late, { days: five });
    expectCatchUpAt(plan, late, () => GROWTH.steady);
  });

  it('more runs with injury history catch up at the reduced progressive rate', () => {
    const injured = { ...half, runner: { ...half.runner, injuryHistory: true } } as PlanRequest;
    const plan = regenerateFrom(generatePlan(onDays(injured, three)), late, { days: five });
    expectCatchUpAt(plan, late, () => GROWTH.progressive - INJURY_GROWTH_REDUCTION);
  });

  it('a style change inside a days change switches the catch-up rate', () => {
    const changed = regenerateFrom(generatePlan(onDays(steadyRequest, three)), late, {
      days: five,
    });
    const progressiveFrom = week(changed, 14).startDate;
    const plan = regenerateFrom(changed, progressiveFrom, { style: half.style });
    expectCatchUpAt(plan, late, (w) =>
      w.startDate >= progressiveFrom ? GROWTH.progressive : GROWTH.steady,
    );
    // From the switch the catch-up grows faster than it did on Steady
    expect(week(plan, 15).plannedDurationS).toBeGreaterThan(week(changed, 15).plannedDurationS);
  });

  it('a kept Sunday long run is not followed by a Monday quality session', () => {
    const sunday = addDays(from, -1);
    expect(week(threeRuns, 8).sessions.some((s) => s.date === sunday && isHard(s))).toBe(true);
    const plan = regenerateFrom(threeRuns, from, { days: four });
    expect(week(plan, 9).sessions.some((s) => s.date === from && isHard(s))).toBe(false);
  });

  it('a Monday long-run day after a kept Sunday long run moves that long run to the next open day', () => {
    const mondayLong = days(['mon', 'wed', 'fri', 'sat'], 'mon');
    const plan = regenerateFrom(threeRuns, from, { days: mondayLong });
    expect(() => checkPlan(plan)).not.toThrow();
    const longs = runs(week(plan, 9)).filter((r) => roleOf(r) === 'long');
    expect(longs.map((r) => weekdayOf(r.date))).toEqual(['wed']);
    expect(week(plan, 9).sessions.some((s) => s.date === from && isHard(s))).toBe(false);
    expect(
      runs(week(plan, 10))
        .filter((r) => roleOf(r) === 'long')
        .map((r) => weekdayOf(r.date)),
    ).toEqual(['mon']);
  });

  it('fewer runs lowers volume and passes checkPlan', () => {
    const fiveRuns = generatePlan(onDays(half, five));
    const plan = regenerateFrom(fiveRuns, from, { days: three });
    expect(() => checkPlan(plan)).not.toThrow();
    expect(week(plan, 9).plannedDurationS).toBeLessThan(week(fiveRuns, 9).plannedDurationS);
    for (const r of plan.weeks.filter((w) => w.startDate >= from).flatMap(runs)) {
      expect(three.availableDays).toContain(weekdayOf(r.date));
    }
  });

  it('chains groups of weeks with different days', () => {
    const later = week(threeRuns, 11).startDate;
    const first = regenerateFrom(threeRuns, from, { days: five });
    const plan = regenerateFrom(first, later, { days: four });
    for (const w of plan.weeks.filter((x) => x.startDate >= from)) {
      const inEffect = w.startDate >= later ? four : five;
      for (const r of runs(w)) expect(inEffect.availableDays).toContain(weekdayOf(r.date));
    }
  });

  it('regenerates a run/walk plan on new days', () => {
    const runWalk = generatePlan(runWalkRequest());
    const start = week(runWalk, 3).startDate;
    const plan = regenerateFrom(runWalk, start, { days: four });
    for (const r of plan.weeks.filter((w) => w.startDate >= start).flatMap(runs)) {
      expect(four.availableDays).toContain(weekdayOf(r.date));
    }
  });

  it('without days records reproduces the plan', () => {
    for (const plan of [benchPlan, threeRuns, generatePlan(baseRequest())]) {
      const again = regenerateFrom(plan, week(plan, 5).startDate, {});
      expect(again.weeks).toEqual(plan.weeks);
      expect(again.warnings).toEqual(plan.warnings);
    }
  });

  it('extendPlan generates new weeks on the latest days', () => {
    const base = generatePlan(baseRequest());
    const start = week(base, 9).startDate;
    for (const d of [three, five]) {
      const changed = regenerateFrom(base, start, { days: d });
      const extended = extendPlan(changed).proposed;
      for (const r of extended.weeks.filter((w) => w.index > 12).flatMap(runs)) {
        expect(d.availableDays).toContain(weekdayOf(r.date));
      }
    }
  });

  it('extendPlan keeps growth in bounds after more runs lift a cap', () => {
    const twoRuns = generatePlan(
      onDays({ ...common, kind: 'base', base: { ceilingKm: 90 } }, days(['thu', 'sun'], 'sun')),
    );
    const start = week(twoRuns, 10).startDate;
    const changed = regenerateFrom(twoRuns, start, { days: five });
    const extended = extendPlan(changed).proposed;
    const { maxGrowth } = LEVEL_LIMITS[bench.runner.level];
    expect(week(extended, 13).plannedDurationS).toBeLessThanOrEqual(
      week(extended, 11).plannedDurationS * (1 + maxGrowth) + 60,
    );
  });

  it('recalibrates after the runner went back to the requested days', () => {
    const fiveRuns = generatePlan(onDays(half, five));
    const fewer = week(fiveRuns, 5).startDate;
    const back = week(fiveRuns, 7).startDate;
    const changed = regenerateFrom(fiveRuns, fewer, { days: three });
    const reverted = regenerateFrom(changed, back, { days: five });
    for (const k of [9, 10, 11, 12]) {
      expect(() =>
        checkPlan(regenerateFrom(reverted, week(reverted, k).startDate, {})),
      ).not.toThrow();
    }
  });

  it('extension weeks keep growing below the ceiling after a days change', () => {
    const threeBase = generatePlan(
      onDays({ ...common, kind: 'base', base: { ceilingKm: 90 } }, three),
    );
    const start = week(threeBase, 5).startDate;
    const changed = regenerateFrom(threeBase, start, { days: five });
    const extended = extendPlan(extendPlan(changed).proposed).proposed;
    const added = extended.weeks.filter((w) => w.index > 12 && loaded(w));
    expect(added.length).toBeGreaterThan(2);
    added.slice(1).forEach((w, i) => {
      expect(w.plannedDurationS).toBeGreaterThan((added[i] as Week).plannedDurationS);
    });
  });

  it('rejects days that break the run-days rules, naming changes.days', () => {
    const e = errorOf(() => regenerateFrom(threeRuns, from, { days: { ...four, runsPerWeek: 9 } }));
    expect(e).toBeInstanceOf(InvalidRequestError);
    expect((e as InvalidRequestError).field).toBe('changes.days.runsPerWeek');
  });

  it('rejects a malformed record as a bad plan before regenerating', () => {
    const bad = {
      ...threeRuns,
      adjustments: [{ kind: 'days', from: from, days: { ...four, runsPerWeek: 0 } }],
    } as Plan;
    const e = errorOf(() => regenerateFrom(bad, from, {}));
    expect(e).toBeInstanceOf(InvalidRequestError);
    expect((e as InvalidRequestError).field).toBe('plan');
  });

  it('repeatWeek shifts later records by a week', () => {
    const runWalk = generatePlan(runWalkRequest());
    const { runner } = runWalk.request;
    const same = days([...runner.availableDays], runner.longRunDay);
    const trip = (start: IsoDate) =>
      ({ kind: 'away', trip: { start, end: addDays(start, 2), running: 'none' } }) as const;
    const records: Plan['adjustments'] = [
      trip(week(runWalk, 1).startDate),
      { kind: 'days', from: week(runWalk, 2).startDate, days: same },
      { kind: 'days', from: week(runWalk, 4).startDate, days: same },
      trip(week(runWalk, 5).startDate),
      { kind: 'easing', window: { start: addDays(week(runWalk, 3).startDate, 1), days: 3 } },
      { kind: 'easing', window: { start: week(runWalk, 6).startDate, days: 3 } },
    ];
    const { proposed } = repeatWeek({ ...runWalk, adjustments: records }, 3);
    expect(proposed.adjustments).toEqual([
      records[0],
      records[1],
      { kind: 'days', from: week(runWalk, 5).startDate, days: same },
      trip(week(runWalk, 6).startDate),
      records[4],
      { kind: 'easing', window: { start: week(runWalk, 7).startDate, days: 3 } },
    ]);
  });
});

describe('planned activities', () => {
  const hike: Session = {
    kind: 'activity',
    id: '2026-12-05-activity-0',
    date: '2026-12-05',
    type: 'hike',
    minutes: 180,
    why: [],
  };
  const withHike: Plan = {
    ...benchPlan,
    weeks: benchPlan.weeks.map((w) =>
      w.sessions.some((s) => s.date === hike.date)
        ? { ...w, sessions: sortSessions([...w.sessions, hike]) }
        : w,
    ),
    adjustments: [{ kind: 'activity', date: hike.date, type: 'hike', minutes: 180 }],
  };
  const onSaturday = (plan: Plan) =>
    plan.weeks.flatMap((w) => w.sessions).filter((s) => s.date === hike.date);

  it('moveSession rejects an activity', () => {
    const e = errorOf(() => moveSession(withHike, hike.id, '2026-12-04')) as InvalidRequestError;
    expect([e.field, e.message]).toEqual([
      'sessionId',
      'a planned activity cannot move; remove it and add it again',
    ]);
  });

  it('a run can move onto a day with an activity and the activity stays', () => {
    const thursdayRun = withHike.weeks
      .flatMap((w) => w.sessions)
      .find((s) => s.date === '2026-12-03' && s.kind === 'run') as Session;
    const { proposed } = moveSession(withHike, thursdayRun.id, hike.date);
    expect(onSaturday(proposed).map((s) => s.kind)).toEqual(['run', 'strength', 'activity']);
    expect(onSaturday(proposed).at(-1)).toEqual(hike);
  });

  it('plannedId of an activity is its own id', () => {
    expect(plannedId(hike)).toBe(hike.id);
  });

  it('a repeated run/walk week does not repeat its activity', () => {
    const runWalk = generatePlan(runWalkRequest());
    const first = week(runWalk, 2);
    const date = addDays(first.startDate, 5);
    const planned: Session = { ...hike, id: `${date}-activity-0`, date };
    const record = { kind: 'activity', date, type: 'hike', minutes: 180 } as const;
    const withIt: Plan = {
      ...runWalk,
      weeks: runWalk.weeks.map((w) =>
        w.index === 2 ? { ...w, sessions: sortSessions([...w.sessions, planned]) } : w,
      ),
      adjustments: [record],
    };
    const { proposed } = repeatWeek(withIt, 2);
    const activities = proposed.weeks
      .flatMap((w) => w.sessions)
      .filter((s) => s.kind === 'activity');
    expect(activities.map((s) => s.date)).toEqual([date]);
  });

  it('a repeated run/walk week leaves later planned activities on their dates', () => {
    const runWalk = generatePlan(runWalkRequest());
    const date = addDays(week(runWalk, 4).startDate, 5);
    const planned: Session = { ...hike, id: `${date}-activity-0`, date };
    const record = { kind: 'activity', date, type: 'hike', minutes: 180 } as const;
    const withIt: Plan = {
      ...runWalk,
      weeks: runWalk.weeks.map((w) =>
        w.index === 4 ? { ...w, sessions: sortSessions([...w.sessions, planned]) } : w,
      ),
      adjustments: [record],
    };
    const { proposed } = repeatWeek(withIt, 2);
    const held = proposed.weeks.filter((w) => w.sessions.some((s) => s.kind === 'activity'));
    expect(held).toHaveLength(1);
    expect(held[0]?.sessions.find((s) => s.kind === 'activity')).toEqual(planned);
    const start = held[0]?.startDate ?? '';
    expect(start <= date && date <= addDays(start, 6)).toBe(true);
    expect(proposed.adjustments).toEqual([record]);
  });
});
