import { checkPlan } from './checks.js';
import { addDays, weekdayOf } from './dates.js';
import { changeDays } from './days.js';
import { InvalidRequestError } from './errors.js';
import { RUNNERS } from './fixtures/runners.js';
import { benchmarkRequest } from './fixtures/requests.js';
import { easeOff, goAway } from './adjust.js';
import { generatePlan } from './generate.js';
import { getTemplate } from './library.js';
import { addActivity } from './plannedactivity.js';
import { moveSession, recalibrate, repeatWeek } from './operations.js';
import { runDaysOn } from './records.js';
import { addTuneUp } from './tuneup.js';
import type { IsoDate, Plan, PlanRequest, RunDays, RunSession, Weekday } from './types.js';

const today = '2026-12-11';
const bench = generatePlan(benchmarkRequest());
const days = (availableDays: Weekday[], longRunDay: Weekday, runsPerWeek?: number): RunDays => ({
  availableDays,
  longRunDay,
  runsPerWeek: runsPerWeek ?? availableDays.length,
});
const four = days(['tue', 'wed', 'fri', 'sat'], 'sat');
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
const from4 = mondayOfWeek(bench, 4);

describe('changeDays validation', () => {
  const change = (c: unknown, plan: Plan = bench, now: IsoDate = today) =>
    failure(() => changeDays(plan, c as never, now));

  it('refuses a change that is not an object or has unknown fields', () => {
    expect(change(null)).toMatchObject({ field: 'change', message: 'must be an object' });
    expect(change({ from: from4, days: four, extra: 1 }).field).toBe('change.extra');
  });

  it('refuses a start that is not an ISO date, a Monday, today or later, or in the plan', () => {
    expect(change({ from: 'soon', days: four }).field).toBe('change.from');
    expect(change({ from: '2026-12-16', days: four })).toMatchObject({
      field: 'change.from',
      message: 'must be a Monday',
    });
    expect(change({ from: '2026-12-14', days: four }, bench, '2026-12-15')).toMatchObject({
      field: 'change.from',
      message: 'must be today or later',
    });
    expect(change({ from: '2020-01-06', days: four }, bench, '2020-01-01')).toMatchObject({
      field: 'change.from',
      message: 'must fall within the plan',
    });
    expect(change({ from: '2030-01-07', days: four })).toMatchObject({
      field: 'change.from',
      message: 'must fall within the plan',
    });
  });

  it('refuses days that break the run-days rules, with the field', () => {
    expect(change({ from: from4, days: { ...four, runsPerWeek: 5 } }).field).toBe(
      'change.days.runsPerWeek',
    );
    expect(change({ from: from4, days: { ...four, longRunDay: 'sun' } }).field).toBe(
      'change.days.longRunDay',
    );
    expect(change({ from: from4, days: { ...four, runsPerWeek: 1 } }).field).toBe(
      'change.days.runsPerWeek',
    );
    expect(change({ from: from4, days: { ...four, extra: 1 } }).field).toBe('change.days.extra');
  });

  it('refuses days equal to those in effect, in any order', () => {
    const { availableDays, longRunDay, runsPerWeek } = runDaysOn(bench, from4);
    const same = { availableDays: [...availableDays].reverse(), longRunDay, runsPerWeek };
    expect(change({ from: from4, days: same })).toMatchObject({
      field: 'change',
      message: 'changes nothing',
    });
  });

  it('refuses a run/walk plan with a repeated week', () => {
    const walk = generatePlan(RUNNERS.runWalkFirstTimer as PlanRequest);
    const repeated = repeatWeek(walk, 3).proposed;
    expect(
      change(
        { from: mondayOfWeek(repeated, 5), days: days(['tue', 'thu', 'sun'], 'sun') },
        repeated,
      ),
    ).toMatchObject({
      field: 'plan.weeks',
      message: 'a plan with a repeated week cannot change its days',
    });
  });

  it('refuses a stored plan that fails its own checks', () => {
    const broken = { ...bench, adjustments: [{ kind: 'days', from: '2026-12-15' }] } as never;
    expect(change({ from: from4, days: four }, broken).field).toBe('plan');
  });
});

describe('changeDays on the benchmark plan', () => {
  it('changes days from the given Monday and keeps earlier weeks', () => {
    const { proposed, diff } = changeDays(bench, { from: from4, days: four }, today);
    expect(diff.days.length).toBeGreaterThan(0);
    expect(diff.days.every((d) => d.date >= from4)).toBe(true);
    proposed.weeks
      .filter((w) => w.startDate < from4)
      .forEach((w, i) => expect(w).toBe(bench.weeks[i]));
    for (const r of runs(proposed, from4)) expect(four.availableDays).toContain(weekdayOf(r.date));
    expect(proposed.adjustments).toEqual([{ kind: 'days', from: from4, days: four }]);
    expect(runDaysOn(proposed, from4)).toEqual(four);
  });

  it('accepts a start on today when today is a Monday', () => {
    const { proposed } = changeDays(bench, { from: from4, days: four }, from4);
    expect(proposed.adjustments).toHaveLength(1);
  });

  it('keeps a trip, an easing and a tune-up in the changed weeks', () => {
    const trip = { start: addDays(from4, 7), end: addDays(from4, 9), running: 'none' } as const;
    const window = { start: addDays(from4, 14), days: 3 };
    const raceDay = bench.request.kind === 'race' ? bench.request.race.date : today;
    const tuneUp = { date: addDays(from4, 25), distanceM: 5000, name: 'Parkrun' };
    expect(addDays(tuneUp.date, 14) <= raceDay).toBe(true);
    let plan = goAway(bench, trip, today).proposed;
    plan = easeOff(plan, window, today).proposed;
    plan = addTuneUp(plan, tuneUp, today).proposed;
    const { proposed } = changeDays(plan, { from: from4, days: four }, today);
    expect(runs(proposed, trip.start, trip.end)).toEqual([]);
    expect(proposed.adjustments).toEqual([
      ...(plan.adjustments ?? []),
      { kind: 'days', from: from4, days: four },
    ]);
    const eased = proposed.weeks.find((w) => w.adjustment === 'easing');
    expect(eased).toBeDefined();
    expect(
      proposed.weeks
        .flatMap((w) => w.sessions)
        .some((s) => s.kind === 'tuneUp' && s.date === tuneUp.date),
    ).toBe(true);
  });

  it('keeps a trip that spans the change Monday, with a return ramp after it', () => {
    const trip = {
      start: addDays(from4, -2),
      end: addDays(from4, 4),
      running: 'none',
    } as const;
    const away = goAway(bench, trip, today).proposed;
    const { proposed } = changeDays(away, { from: from4, days: four }, today);
    expect(runs(proposed, from4, trip.end)).toEqual([]);
    expect(proposed.weeks.find((w) => w.startDate === addDays(from4, 7))?.adjustment).toBe(
      'return',
    );
  });

  it('a later change, then an earlier one, leaves only the earlier record', () => {
    const later = days(['mon', 'wed', 'fri', 'sun'], 'sun');
    const first = changeDays(bench, { from: mondayOfWeek(bench, 7), days: later }, today).proposed;
    expect(first.adjustments).toHaveLength(1);
    const { proposed } = changeDays(first, { from: from4, days: four }, today);
    expect(proposed.adjustments).toEqual([{ kind: 'days', from: from4, days: four }]);
  });

  it('keeps an earlier change when a later one is added', () => {
    const first = changeDays(bench, { from: from4, days: four }, today).proposed;
    const later = days(['mon', 'wed', 'fri', 'sun'], 'sun');
    const from7 = mondayOfWeek(bench, 7);
    const { proposed } = changeDays(first, { from: from7, days: later }, today);
    expect(proposed.adjustments).toEqual([
      { kind: 'days', from: from4, days: four },
      { kind: 'days', from: from7, days: later },
    ]);
  });

  it('places lower-body strength on the new hard-run days with legDay withHardRuns', () => {
    const request = benchmarkRequest();
    const strong = generatePlan({
      ...request,
      strength: { ...request.strength, availableDays: ['tue', 'wed', 'thu'] },
    });
    expect(strong.request.strength.legDay).toBe('withHardRuns');
    const { proposed } = changeDays(strong, { from: from4, days: four }, today);
    const lower = (p: Plan, from: IsoDate) =>
      p.weeks
        .filter((w) => w.startDate >= from)
        .flatMap((w) => w.sessions)
        .filter((s) => s.kind === 'strength' && (s.type === 'lower' || s.type === 'full'));
    const placed = lower(proposed, from4);
    expect(placed.length).toBeGreaterThan(0);
    for (const w of proposed.weeks.filter((x) => x.startDate >= from4)) {
      const hardDates = w.sessions
        .filter((s): s is RunSession => s.kind === 'run' && s.quality)
        .map((s) => s.date);
      if (hardDates.length === 0) continue;
      for (const s of w.sessions) {
        if (s.kind === 'strength' && (s.type === 'lower' || s.type === 'full')) {
          expect(hardDates).toContain(s.date);
        }
      }
    }
    expect(placed.map((s) => s.date)).not.toEqual(lower(strong, from4).map((s) => s.date));
    proposed.weeks
      .filter((w) => w.startDate < from4)
      .forEach((w, i) => expect(w).toBe(strong.weeks[i]));
  });

  it('gives the next plan the new days', () => {
    const { proposed } = changeDays(bench, { from: from4, days: four }, today);
    expect(proposed.nextPlan?.runner).toMatchObject(four);
  });
});

describe('changeDays on other plan kinds', () => {
  it.each(['runWalkFirstTimer', 'baseOpenEnded', 'recoveryAfterMarathon'])(
    'works for %s',
    (name) => {
      const plan = generatePlan(RUNNERS[name] as PlanRequest);
      const from = mondayOfWeek(plan, 2);
      const change = days(['tue', 'thu', 'sat', 'sun'], 'sun', 3);
      const { proposed } = changeDays(
        plan,
        { from, days: change },
        plan.weeks[0]?.startDate as IsoDate,
      );
      expect(() => checkPlan(proposed)).not.toThrow();
      for (const r of runs(proposed, from))
        expect(change.availableDays).toContain(weekdayOf(r.date));
    },
  );
});

describe('changeDays sweep', () => {
  const sets = (old: RunDays): RunDays[] => {
    const all: Weekday[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
    const other = all.find((d) => d !== old.longRunDay) as Weekday;
    return [
      days(['tue', 'thu', 'sun'], 'sun'),
      days(['mon', 'wed', 'fri', 'sat'], 'sat'),
      days(['mon', 'tue', 'thu', 'fri', 'sun'], 'sun'),
      days(['mon', 'tue', 'wed', 'thu', 'fri', 'sun'], 'sun'),
      days(all.filter((d) => d !== old.longRunDay).slice(0, 4), other),
    ];
  };

  it.each(Object.keys(RUNNERS))('never fails unexpectedly for %s', (name) => {
    const plan = generatePlan(RUNNERS[name] as PlanRequest);
    const first = plan.weeks[0]?.startDate as IsoDate;
    let proposals = 0;
    for (const w of plan.weeks.filter((x) => x.startDate > first)) {
      for (const change of sets(runDaysOn(plan, w.startDate))) {
        try {
          const { proposed } = changeDays(plan, { from: w.startDate, days: change }, first);
          expect(() => checkPlan(proposed)).not.toThrow();
          proposals++;
        } catch (e) {
          const refused =
            e instanceof InvalidRequestError &&
            (e.field === 'change' || e.field.startsWith('change.days'));
          if (!refused) {
            throw new Error(`${name} ${w.startDate} ${JSON.stringify(change)}`, { cause: e });
          }
        }
      }
    }
    expect(proposals).toBeGreaterThan(0);
  });

  // Every second start week, to keep the sweep fast
  it.each(Object.keys(RUNNERS))(
    'keeps a trip, an easing and a tune-up when changing days for %s',
    (name) => {
      const base = generatePlan(RUNNERS[name] as PlanRequest);
      const first = base.weeks[0]?.startDate as IsoDate;
      const mid = Math.floor(base.weeks.length / 2);
      const monday = (offset: number): IsoDate =>
        base.weeks[Math.min(mid + offset, base.weeks.length - 1)]?.startDate as IsoDate;
      const trip = {
        start: addDays(monday(0), 1),
        end: addDays(monday(0), 3),
        running: 'none',
      } as const;
      let tuneUp = { date: addDays(monday(3), 5), distanceM: 5000, name: 'Parkrun' };
      let plan = base;
      let tuned = false;
      const attempt = (apply: (p: Plan) => Plan): boolean => {
        try {
          plan = apply(plan);
          return true;
        } catch (e) {
          if (e instanceof InvalidRequestError) return false;
          throw e;
        }
      };
      const tripped = attempt((p) => goAway(p, trip, first).proposed);
      attempt((p) => easeOff(p, { start: monday(2), days: 3 }, first).proposed);
      if (base.request.kind === 'race') {
        // The first Saturday from the middle of the plan that the engine accepts
        for (let k = 0; k < 6 && !tuned; k++) {
          tuneUp = { ...tuneUp, date: addDays(monday(k), 5) };
          tuned = attempt((p) => addTuneUp(p, tuneUp, first).proposed);
        }
      }
      if (plan === base) return;
      let proposals = 0;
      for (const w of plan.weeks.filter((x, i) => x.startDate > first && i % 2 === 0)) {
        for (const change of sets(runDaysOn(plan, w.startDate))) {
          try {
            const { proposed } = changeDays(plan, { from: w.startDate, days: change }, first);
            expect(() => checkPlan(proposed)).not.toThrow();
            if (tripped) expect(runs(proposed, trip.start, trip.end)).toEqual([]);
            if (tuned) {
              const dates = proposed.weeks.flatMap((x) => x.sessions);
              expect(dates.some((s) => s.kind === 'tuneUp' && s.date === tuneUp.date)).toBe(true);
            }
            proposals++;
          } catch (e) {
            const refused =
              e instanceof InvalidRequestError &&
              (e.field === 'change' || e.field.startsWith('change.days'));
            if (!refused) {
              throw new Error(`${name} ${w.startDate} ${JSON.stringify(change)}`, { cause: e });
            }
          }
        }
      }
      expect(proposals).toBeGreaterThan(0);
    },
  );
});

describe('changeDays with a planned activity', () => {
  const hike = (date: IsoDate) => ({ date, type: 'hike', minutes: 240 }) as const;
  const activitiesOf = (plan: Plan) =>
    plan.weeks.flatMap((w) => w.sessions).filter((s) => s.kind === 'activity');
  const hard = (plan: Plan, from: IsoDate, to: IsoDate) =>
    runs(plan, from, to).filter((r) => {
      const { role } = getTemplate(r.templateId);
      return role === 'long' || role === 'quality';
    });
  const mon = mondayOfWeek(bench, 5);

  it('changing run days keeps a planned hike and re-runs the clash check', () => {
    const planned = addActivity(bench, hike('2026-12-25'), today).proposed;
    const { proposed } = changeDays(planned, { from: mon, days: four }, today);
    expect(activitiesOf(proposed).map((s) => s.id)).toEqual(['2026-12-25-activity-0']);
    expect(proposed.adjustments?.filter((r) => r.kind === 'activity')).toEqual([
      { kind: 'activity', date: '2026-12-25', type: 'hike', minutes: 240 },
    ]);
    for (const r of hard(proposed, '2026-12-24', '2026-12-26')) {
      expect.soft(r.date, `${r.id} sits next to the hike`).toBe('never');
    }
    expect(() => checkPlan(proposed)).not.toThrow();
  });

  it('an activity on the Sunday before the regeneration Monday still clears the runs after it', () => {
    const planned = addActivity(bench, hike('2026-12-20'), '2026-12-18').proposed;
    expect(runs(planned, '2026-12-21').find((r) => r.movedFrom === '2026-12-21')?.date).toBe(
      '2026-12-22',
    );
    const { proposed } = changeDays(
      planned,
      { from: '2026-12-21', days: days(['mon', 'tue', 'thu', 'sat', 'sun'], 'mon', 4) },
      '2026-12-18',
    );
    for (const r of hard(proposed, '2026-12-19', '2026-12-21')) {
      expect(r.why.map((w) => w.code)).toContain('SHORTENED_FOR_ACTIVITY');
    }
    expect(activitiesOf(proposed)).toEqual(activitiesOf(planned));
    expect(() => checkPlan(proposed)).not.toThrow();
  });

  it('recalibrating keeps the runs clear of an activity on the Sunday before', () => {
    const planned = addActivity(bench, hike('2026-12-20'), '2026-12-18').proposed;
    const { proposed } = recalibrate(
      planned,
      { distanceM: 5000, timeS: 1380, date: '2026-12-14' },
      '2026-12-18',
    );
    for (const r of hard(proposed, '2026-12-19', '2026-12-21')) {
      expect(r.why.map((w) => w.code)).toContain('SHORTENED_FOR_ACTIVITY');
    }
    expect(() => checkPlan(proposed)).not.toThrow();
  });

  it('changes the days when a trip, a run moved into the week before and an activity meet', () => {
    const now = '2026-12-07';
    const steps: ((plan: Plan) => Plan)[] = [
      (p) =>
        addActivity(p, { date: '2026-12-20', type: 'walk', minutes: 246, effort: 4 }, today)
          .proposed,
      (p) =>
        changeDays(p, { from: '2026-12-14', days: days(['mon', 'thu', 'sat'], 'mon', 3) }, now)
          .proposed,
      (p) => goAway(p, { start: '2026-12-12', end: '2026-12-18', running: 'none' }, now).proposed,
      (p) => moveSession(p, '2026-12-26-run-1', '2026-12-19').proposed,
    ];
    const plan = steps.reduce((p, step) => step(p), bench);
    const { proposed } = changeDays(
      plan,
      { from: '2026-12-21', days: days(['mon', 'tue', 'thu', 'fri', 'sat'], 'mon', 4) },
      '2026-12-15',
    );
    expect(runDaysOn(proposed, '2026-12-21').longRunDay).toBe('mon');
    // The moved run stays where the runner put it
    expect(runs(proposed, '2026-12-19', '2026-12-19')).toEqual(
      runs(plan, '2026-12-19', '2026-12-19').map((r) => ({ ...r, movedFrom: expect.anything() })),
    );
    expect(() => checkPlan(proposed)).not.toThrow();
  });

  it('an activity before the regeneration Monday is left as it was', () => {
    const planned = addActivity(bench, hike('2026-12-19'), today).proposed;
    const { proposed } = changeDays(planned, { from: mon, days: four }, today);
    const week = (p: Plan) => p.weeks.find((w) => w.startDate === mondayOfWeek(bench, 4));
    expect(week(proposed)).toEqual(week(planned));
    expect(activitiesOf(proposed)).toEqual(activitiesOf(planned));
    expect(() => checkPlan(proposed)).not.toThrow();
  });
});

// The weeks before the change are thrown away when the plan is made again, so they must not matter
describe('changing the days after a tune-up race the week before', () => {
  const from = '2027-02-22';
  const now = '2027-02-15';
  const raced = addTuneUp(
    generatePlan(RUNNERS.marathon315 as PlanRequest),
    { date: '2027-02-20', distanceM: 21097 },
    now,
  ).proposed;
  const longRunOn = (plan: Plan, longRunDay: Weekday): Plan =>
    changeDays(plan, { from, days: { ...runDaysOn(plan, from), longRunDay } }, now).proposed;

  it('works twice, and gives what the last change alone gives', () => {
    const twice = longRunOn(longRunOn(raced, 'tue'), 'wed');
    expect(() => checkPlan(twice)).not.toThrow();
    expect(twice).toEqual(longRunOn(raced, 'wed'));
  });
});
