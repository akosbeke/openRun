import { easeOff, goAway } from './adjust.js';
import { addDays } from './dates.js';
import { changeDays } from './days.js';
import { InvalidRequestError } from './errors.js';
import { benchmarkRequest } from './fixtures/requests.js';
import { RUNNERS } from './fixtures/runners.js';
import { inHalfMiles, isWhole, runsOf, sizedMetres } from './fixtures/weeks.js';
import { generatePlan } from './generate.js';
import { logSession } from './log.js';
import { getTemplate } from './library.js';
import { addActivity } from './plannedactivity.js';
import { easeBackIn } from './missed.js';
import { extendPlan, recalibrate, regenerateFrom, repeatWeek } from './operations.js';
import { unitOn } from './records.js';
import { changeStyle } from './restyle.js';
import { adoptUnit, changeUnit, withUnit } from './reunit.js';
import { GOAL_ROUNDING, WARMUP } from './tables.js';
import { addTuneUp } from './tuneup.js';
import type { IsoDate, Plan, PlanRequest, RunDays, Week } from './types.js';

type RaceRequest = Extract<PlanRequest, { kind: 'race' }>;

const today = '2026-12-11';
const bench = generatePlan(benchmarkRequest());
const mondayOfWeek = (plan: Plan, index: number): IsoDate =>
  plan.weeks.find((w) => w.index === index)?.startDate as IsoDate;
const monday = mondayOfWeek(bench, 5);
const since = (plan: Plan, from: IsoDate): Week[] => plan.weeks.filter((w) => w.startDate >= from);
const until = (plan: Plan, from: IsoDate): Week[] => plan.weeks.filter((w) => w.startDate < from);
const milesFrom = (plan: Plan, from: IsoDate): Plan =>
  changeUnit(plan, { from, unit: 'mi' }, today).proposed;

function expectMiles(weeks: readonly Week[]): void {
  expect(weeks.flatMap(sizedMetres).length).toBeGreaterThan(0);
  expect(weeks.filter((w) => !inHalfMiles(w)).map((w) => w.index)).toEqual([]);
}

describe('changeUnit validation', () => {
  const failure = (c: unknown, plan: Plan = bench, now: IsoDate = today): InvalidRequestError => {
    try {
      changeUnit(plan, c as never, now);
    } catch (e) {
      expect(e).toBeInstanceOf(InvalidRequestError);
      return e as InvalidRequestError;
    }
    throw new Error('did not throw');
  };

  it('refuses a change that is not an object, has unknown fields or an unknown unit', () => {
    expect(failure(null)).toMatchObject({ field: 'change', message: 'must be an object' });
    expect(failure({ from: monday, unit: 'mi', extra: 1 }).field).toBe('change.extra');
    expect(failure({ from: monday, unit: 'm' }).field).toBe('change.unit');
  });

  it('refuses a start that is not a Monday, or is in the past', () => {
    expect(failure({ from: addDays(monday, 1), unit: 'mi' })).toMatchObject({
      field: 'change.from',
      message: 'must be a Monday',
    });
    expect(failure({ from: '2026-12-07', unit: 'mi' })).toMatchObject({
      field: 'change.from',
      message: 'must be today or later',
    });
  });

  it('refuses the unit already in effect', () => {
    const nothing = { field: 'change', message: 'changes nothing' };
    expect(failure({ from: monday, unit: 'km' })).toMatchObject(nothing);
    const later = mondayOfWeek(bench, 7);
    expect(failure({ from: later, unit: 'mi' }, milesFrom(bench, monday))).toMatchObject(nothing);
  });

  it.each(['runWalkFirstTimer', 'beginner5k'])('refuses a plan by time: %s', (name) => {
    const plan = generatePlan(RUNNERS[name] as PlanRequest);
    expect(failure({ from: mondayOfWeek(plan, 2), unit: 'mi' }, plan)).toMatchObject({
      field: 'change',
      message: 'changes nothing to the plan',
    });
  });

  it('refuses a plan by time with a race of another length', () => {
    const request = RUNNERS.beginner5k as RaceRequest;
    const plan = generatePlan({
      ...request,
      race: { ...request.race, distance: { customM: 8000 } },
    });
    expect(failure({ from: mondayOfWeek(plan, 2), unit: 'mi' }, plan)).toMatchObject({
      field: 'change',
      message: 'changes nothing to the plan',
    });
  });

  it('refuses a run/walk plan with a repeated week', () => {
    const walk = generatePlan(RUNNERS.runWalkFirstTimer as PlanRequest);
    const repeated = repeatWeek(walk, 3).proposed;
    expect(failure({ from: mondayOfWeek(repeated, 5), unit: 'mi' }, repeated)).toMatchObject({
      field: 'plan.weeks',
      message: 'a plan with a repeated week cannot change its unit',
    });
  });
});

describe('changeUnit', () => {
  it('re-plans the weeks from the Monday in miles and keeps the earlier ones', () => {
    const { proposed, diff } = changeUnit(bench, { from: monday, unit: 'mi' }, today);
    expect(until(proposed, monday)).toEqual(until(bench, monday));
    expectMiles(since(proposed, monday));
    expect(proposed.adjustments).toEqual([{ kind: 'unit', from: monday, unit: 'mi' }]);
    expect(diff.days.length).toBeGreaterThan(0);
    expect(diff.days.every((d) => d.date >= monday)).toBe(true);
  });

  it('keeps the logs of earlier weeks', () => {
    const run = runsOf(bench.weeks[0] as Week)[0];
    const logged = logSession(
      bench,
      { sessionId: run?.id as string, date: run?.date as IsoDate, status: 'done', effort: 3 },
      today,
    );
    expect(logged.log).toHaveLength(1);
    expect(milesFrom(logged, monday).log).toEqual(logged.log);
  });

  it('gives back the original weeks when changed back to km', () => {
    const back = changeUnit(milesFrom(bench, monday), { from: monday, unit: 'km' }, today).proposed;
    expect(back.weeks).toEqual(bench.weeks);
    expect(back.adjustments).toEqual([{ kind: 'unit', from: monday, unit: 'km' }]);
  });

  it('keeps the names of the weeks before a switch from miles to km', () => {
    const miles = generatePlan(withUnit(benchmarkRequest(), 'mi'));
    const { proposed } = changeUnit(miles, { from: monday, unit: 'km' }, today);
    const cruises = (weeks: readonly Week[]) =>
      weeks
        .flatMap(runsOf)
        .filter((s) => s.templateId === 'cruise-1k')
        .map((s) => s.nameId);
    expect(new Set(cruises(until(proposed, monday)))).toEqual(new Set(['cruise-1mi']));
    expect(cruises(since(proposed, monday))).not.toContain('cruise-1mi');
  });

  it('changes a plan made in miles to km', () => {
    const miles = generatePlan(withUnit(benchmarkRequest(), 'mi'));
    const { proposed } = changeUnit(miles, { from: monday, unit: 'km' }, today);
    expect(until(proposed, monday)).toEqual(until(miles, monday));
    const weeks = since(proposed, monday);
    const offStep = (quality: boolean, stepM: number): number[] => {
      const metres = weeks.flatMap((w) =>
        sizedMetres({ ...w, sessions: runsOf(w).filter((s) => s.quality === quality) }),
      );
      expect(metres.length).toBeGreaterThan(0);
      return metres.filter((m) => !isWhole(m, stepM));
    };
    expect(offStep(false, GOAL_ROUNDING.distanceM.km)).toEqual([]);
    expect(offStep(true, WARMUP.distance.km.roundM)).toEqual([]);
  });

  it.each(['2026-11-23', '2026-11-30', '2026-12-07'])(
    'takes back a later switch to miles from %s',
    (from) => {
      const start = bench.request.startDate;
      const miles = changeUnit(bench, { from: '2026-12-14', unit: 'mi' }, start).proposed;
      const { proposed } = changeUnit(miles, { from, unit: 'km' }, start);
      expect(proposed.weeks).toEqual(bench.weeks);
      expect(proposed.weeks.filter((w) => unitOn(proposed, w.startDate) === 'mi')).toEqual([]);
    },
  );

  it('replaces later unit records and keeps earlier ones', () => {
    const from7 = mondayOfWeek(bench, 7);
    const later = milesFrom(bench, from7);
    expect(milesFrom(later, monday).adjustments).toEqual([
      { kind: 'unit', from: monday, unit: 'mi' },
    ]);
    const { proposed } = changeUnit(milesFrom(bench, monday), { from: from7, unit: 'km' }, today);
    expect(proposed.adjustments).toEqual([
      { kind: 'unit', from: monday, unit: 'mi' },
      { kind: 'unit', from: from7, unit: 'km' },
    ]);
  });
});

describe('a later adjustment keeps the miles', () => {
  const miles = milesFrom(bench, monday);
  const from6 = mondayOfWeek(bench, 6);
  const days: RunDays = {
    availableDays: ['tue', 'wed', 'fri', 'sat'],
    longRunDay: 'sat',
    runsPerWeek: 4,
  };
  const adjustments: [string, () => Plan][] = [
    [
      'recalibrate',
      () => recalibrate(miles, { distanceM: 5000, timeS: 1410, date: addDays(monday, 2) }).proposed,
    ],
    ['changeDays', () => changeDays(miles, { from: from6, days }, today).proposed],
    [
      'changeStyle',
      () =>
        changeStyle(
          miles,
          { from: from6, style: { volume: 'steady', difficulty: 'comfortable' } },
          today,
        ).proposed,
    ],
    [
      'goAway',
      () =>
        goAway(miles, { start: from6, end: addDays(from6, 4), running: 'easy' }, today).proposed,
    ],
    ['easeOff', () => easeOff(miles, { start: from6, days: 7 }, today).proposed],
    ['easeBackIn', () => easeBackIn(miles, from6).proposed],
    [
      'addTuneUp',
      () =>
        addTuneUp(miles, { date: addDays(from6, 5), distanceM: 5000, name: 'Parkrun' }, today)
          .proposed,
    ],
  ];

  it.each(adjustments)('%s', (_name, adjust) => {
    const plan = adjust();
    expect(plan.weeks).not.toEqual(miles.weeks);
    expect(plan.adjustments).toContainEqual({ kind: 'unit', from: monday, unit: 'mi' });
    expect(until(plan, monday)).toEqual(until(bench, monday));
    expectMiles(since(plan, monday));
  });

  it('extendPlan', () => {
    const base = generatePlan(RUNNERS.baseOpenEnded as PlanRequest);
    const { proposed } = extendPlan(milesFrom(base, mondayOfWeek(base, 5)));
    const added = proposed.weeks.slice(base.weeks.length);
    expect(added.length).toBeGreaterThan(0);
    expectMiles(added);
  });
});

describe('an adjustment across the Monday of the switch', () => {
  const start = addDays(monday, -4);
  const trip = { start, end: addDays(monday, 4), running: 'easy' } as const;
  it.each<[string, 'AWAY_EASY' | 'EASING', (plan: Plan) => Plan]>([
    ['a trip', 'AWAY_EASY', (plan) => goAway(plan, trip, today).proposed],
    ['an ease-off', 'EASING', (plan) => easeOff(plan, { start, days: 9 }, today).proposed],
  ])('%s keeps km before it and is in half miles from it', (_name, code, adjust) => {
    const inKm = adjust(bench);
    const touched = (weeks: Week[]) =>
      weeks.flatMap(runsOf).filter((s) => s.why.some((r) => r.code === code));
    for (const plan of [adjust(milesFrom(bench, monday)), milesFrom(inKm, monday)]) {
      expect(until(plan, monday)).toEqual(until(inKm, monday));
      expectMiles(since(plan, monday));
      expect(touched(until(plan, monday)).length).toBeGreaterThan(0);
      expect(touched(since(plan, monday)).length).toBeGreaterThan(0);
    }
  });
});

describe('regenerateFrom with a unit', () => {
  it('refuses an unknown unit and a Monday before the plan', () => {
    expect(() => regenerateFrom(bench, monday, { unit: 'm' as never })).toThrow(
      expect.objectContaining({ field: 'changes.unit' }),
    );
    expect(() => regenerateFrom(bench, '2026-11-16', { unit: 'mi' })).toThrow(
      expect.objectContaining({ field: 'fromDate', message: 'must fall within the plan' }),
    );
  });
});

describe('adoptUnit', () => {
  const beginner = generatePlan(RUNNERS.beginner5k as PlanRequest);

  it('puts the unit on the request of a plan by time and leaves the rest', () => {
    const adopted = adoptUnit(beginner, 'mi');
    expect(adopted).toEqual({ ...beginner, request: { ...beginner.request, unit: 'mi' } });
    expect(adoptUnit(adopted, 'mi')).toBe(adopted);
    expect(adoptUnit(adopted, 'km')).toEqual(beginner);
  });

  it('returns the same plan when it is already in the unit', () => {
    expect(adoptUnit(beginner, 'km')).toBe(beginner);
  });

  it('refuses an unknown unit', () => {
    for (const plan of [beginner, bench]) {
      expect(() => adoptUnit(plan, 'm' as never)).toThrow(
        expect.objectContaining({ name: 'InvalidRequestError', field: 'unit' }),
      );
    }
  });

  it('removes unit records and keeps the others', () => {
    const from = mondayOfWeek(beginner, 3);
    const unit = { kind: 'unit', from, unit: 'mi' } as const;
    const easing = { kind: 'easing', window: { start: from, days: 3 } } as const;
    const adopted = adoptUnit({ ...beginner, adjustments: [unit, easing] }, 'km');
    expect(adopted).toEqual({ ...beginner, adjustments: [easing] });
    expect(adoptUnit({ ...beginner, adjustments: [unit] }, 'km')).toEqual(beginner);
  });

  it('returns a plan by distance as it is', () => {
    expect(adoptUnit(bench, 'mi')).toBe(bench);
    const switched = milesFrom(bench, monday);
    expect(adoptUnit(switched, 'km')).toBe(switched);
  });

  it('plans in miles once a result turns the plan into one by distance', () => {
    const slow = generatePlan({
      ...(RUNNERS.half205Hilly as RaceRequest),
      fitness: { results: [{ distanceM: 5000, timeS: 2400, date: '2026-11-22' }] },
    });
    expect(slow.profile.planBy).toBe('time');
    const result = { distanceM: 5000, timeS: 1500, date: addDays(slow.request.startDate, 9) };
    const { proposed } = recalibrate(adoptUnit(slow, 'mi'), result);
    expect(proposed.profile.planBy).toBe('distance');
    expect(unitOn(proposed, proposed.request.startDate)).toBe('mi');
    expectMiles(proposed.weeks);
  });
});

describe('withUnit', () => {
  it('states miles, and leaves km unstated', () => {
    const request = benchmarkRequest();
    const miles = withUnit(request, 'mi');
    expect(miles).toEqual({ ...request, unit: 'mi' });
    expect('unit' in withUnit(miles, 'km')).toBe(false);
    expect(withUnit(miles, 'km')).toEqual(request);
  });
});

describe('changeUnit after an activity was planned over an adjustment', () => {
  const hike = { date: '2027-01-01', type: 'hike', minutes: 240 } as const;
  const allRuns = (plan: Plan) => plan.weeks.flatMap(runsOf);
  const runOn = (plan: Plan, date: IsoDate) =>
    allRuns(plan).find((r) => r.date === date && getTemplate(r.templateId).role !== 'long');
  const adjusted: [string, (p: Plan) => Plan][] = [
    ['an easing', (p) => easeOff(p, { start: '2026-12-28', days: 7 }, today).proposed],
    [
      'an easy trip',
      (p) => goAway(p, { start: '2026-12-29', end: '2026-12-31', running: 'easy' }, today).proposed,
    ],
  ];

  it.each(adjusted)('a planned activity added after %s is placed the same', (_, adjust) => {
    const planned = addActivity(adjust(bench), hike, today).proposed;
    const changed = changeUnit(planned, { from: '2026-12-21', unit: 'mi' }, today).proposed;
    const strip = (plan: Plan) =>
      allRuns(plan).map(({ id, date, movedFrom, templateId }) => ({
        id,
        date,
        movedFrom,
        templateId,
      }));
    expect(strip(changed)).toEqual(strip(planned));
    expect(runOn(changed, '2026-12-31')).toEqual(
      expect.objectContaining({ id: runOn(planned, '2026-12-31')?.id }),
    );
    const why = allRuns(changed).flatMap((r) => r.why.map((x) => x.code));
    expect(why).not.toContain('MOVED_FOR_ACTIVITY');
  });
});
