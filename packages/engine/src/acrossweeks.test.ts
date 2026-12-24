import { homeWeek, plannedWeeks } from './acrossweeks.js';
import { easeOff, goAway, rebuiltWeek } from './adjust.js';
import { followOn } from './chain.js';
import { checkPlan } from './checks.js';
import { WEEKDAYS, addDays, mondayOf } from './dates.js';
import { changeDays } from './days.js';
import { PlanInvariantError } from './errors.js';
import { benchmarkRequest } from './fixtures/requests.js';
import { RUNNERS } from './fixtures/runners.js';
import { marksOf, runsOf } from './fixtures/weeks.js';
import { generatePlan } from './generate.js';
import { getTemplate } from './library.js';
import { logSession } from './log.js';
import { extendPlan, moveSession, recalibrate, regenerateFrom, relocated } from './operations.js';
import { changeStyle } from './restyle.js';
import { changeUnit } from './reunit.js';
import { addActivity } from './plannedactivity.js';
import { easeSession, shortenSession } from './shorten.js';
import { addTuneUp } from './tuneup.js';
import type {
  Adjustment,
  IsoDate,
  Plan,
  PlanRequest,
  RunDays,
  RunSession,
  Session,
  Trip,
  Week,
} from './types.js';

const plan = generatePlan(benchmarkRequest());

const week = (p: Pick<Plan, 'weeks'>, index: number): Week => {
  const w = p.weeks.find((x) => x.index === index);
  if (!w) throw new Error(`no week ${index}`);
  return w;
};
const sundayOf = (w: Week): IsoDate => addDays(mondayOf(w.startDate), 6);
const totals = ({ plannedDurationS, plannedDistanceM }: Week) => ({
  plannedDurationS,
  plannedDistanceM,
});
const longRun = (w: Week): RunSession => {
  const long = runsOf(w).find((s) => getTemplate(s.templateId).role === 'long');
  if (!long) throw new Error(`no long run in week ${w.index}`);
  return long;
};

// The plan with `run` on a day of another week, in that week's list
function crossedTo(p: Plan, run: RunSession, date: IsoDate): Plan {
  const moved: Session = { ...(relocated(run, date) as RunSession), movedFrom: run.date };
  return {
    ...p,
    weeks: p.weeks.map((w) => {
      const kept = w.sessions.filter((s) => s !== run);
      if (w.startDate === mondayOf(date)) return rebuiltWeek(w, [...kept, moved], undefined);
      return kept.length === w.sessions.length ? w : rebuiltWeek(w, kept, undefined);
    }),
  };
}

const long = longRun(week(plan, 3));
const crossed = crossedTo(plan, long, '2026-12-06');

describe('homeWeek', () => {
  it('is the week a moved run was planned in', () => {
    const moved = week(crossed, 2).sessions.find((s) => s.date === '2026-12-06') as Session;
    expect(homeWeek(crossed, moved)).toBe(week(crossed, 3));
  });

  it('is the week of its date for a session that did not move', () => {
    expect(homeWeek(plan, long)).toBe(week(plan, 3));
  });

  it('fails for a session planned outside the plan', () => {
    const outside: Session = { ...long, movedFrom: '2026-11-22' };
    expect(() => homeWeek(plan, outside)).toThrow(PlanInvariantError);
    expect(() => homeWeek(plan, outside)).toThrow(/"dates"/);
  });
});

describe('plannedWeeks', () => {
  it('gives the same weeks for a plan without a move across weeks', () => {
    expect(plannedWeeks(plan)).toBe(plan.weeks);
  });

  it('counts a run moved to Sunday in the week it was planned in', () => {
    const planned = { weeks: plannedWeeks(crossed) };
    for (const [index, sign] of [
      [2, 1],
      [3, -1],
    ] as const) {
      const before = totals(week(plan, index));
      expect(totals(week(planned, index))).toEqual(before);
      expect(totals(week(crossed, index))).toEqual({
        plannedDurationS: before.plannedDurationS + sign * long.estimatedDurationS,
        plannedDistanceM:
          (before.plannedDistanceM ?? NaN) + sign * (long.estimatedDistanceM ?? NaN),
      });
    }
  });

  it('keeps the weeks a move does not touch', () => {
    const planned = plannedWeeks(crossed);
    for (const [i, w] of crossed.weeks.entries()) {
      if (w.index !== 2 && w.index !== 3) expect(planned[i]).toBe(w);
    }
  });
});

describe('the limits', () => {
  const heavier = (p: Plan): Plan => ({
    ...p,
    weeks: p.weeks.map((w) => {
      if (w.index !== 2) return w;
      const easy = runsOf(w).find((s) => s.templateId === 'easy') as RunSession;
      const longer = { ...easy, estimatedDurationS: easy.estimatedDurationS + 3000 };
      return rebuiltWeek(
        w,
        w.sessions.map((s) => (s === easy ? longer : s)),
        undefined,
      );
    }),
  });

  it('accepts a long run moved to the week before', () => {
    expect(() => checkPlan(crossed)).not.toThrow();
  });

  it('accepts a long run moved to the week after', () => {
    const later = crossedTo(plan, longRun(week(plan, 2)), '2026-12-09');
    expect(() => checkPlan(later)).not.toThrow();
  });

  it('still fails a week that grows too much without a move', () => {
    expect(() => checkPlan(heavier(plan))).toThrow(/"growth" violated in week 2/);
    expect(() => checkPlan(heavier(crossed))).toThrow(/"growth" violated in week 2/);
  });

  it('accepts a run moved between the last build week and the taper', () => {
    const taper = plan.weeks.find((w) => w.phase === 'taper') as Week;
    const run = runsOf(taper)[0] as RunSession;
    const before = week(plan, taper.index - 1);
    expect(() => checkPlan(crossedTo(plan, run, sundayOf(before)))).not.toThrow();
  });

  it('accepts the strides of the last recovery week moved to the week before', () => {
    const recovery = generatePlan(RUNNERS.recoveryAfterMarathon);
    const lastWeek = recovery.weeks.at(-1) as Week;
    const strides = runsOf(lastWeek).find((s) => s.templateId === 'easy-strides') as RunSession;
    const before = recovery.weeks.at(-2) as Week;
    const restDay = [6, 5, 4]
      .map((n) => addDays(before.startDate, n))
      .find((d) => !before.sessions.some((s) => s.date === d)) as IsoDate;
    expect(() => checkPlan(crossedTo(recovery, strides, restDay))).not.toThrow();
  });

  it('fails a run moved into the week of a Monday-to-Wednesday race', () => {
    const request = benchmarkRequest();
    if (request.kind !== 'race') throw new Error('not a race request');
    const early = generatePlan({ ...request, race: { ...request.race, date: '2027-01-26' } });
    const lastRun = runsOf(early.weeks.at(-2) as Week).at(-1) as RunSession;
    expect(() => checkPlan(crossedTo(early, lastRun, '2027-01-25'))).toThrow(/"taper"/);
  });
});

describe('the volume a plan built up to', () => {
  const request = RUNNERS.baseOpenEnded as PlanRequest;
  const base = generatePlan(request);
  const { availableDays, longRunDay, runsPerWeek } = request.runner;
  const last = base.weeks.filter((w) => !w.isCutback).at(-1) as Week;

  // The last loaded week without its Monday run, which is run the Saturday before
  const withoutMonday = (p: Plan): Plan =>
    crossedTo(p, runsOf(week(p, last.index))[0] as RunSession, addDays(last.startDate, -2));

  it('sizes the base after it from the planned weeks', () => {
    expect(followOn(withoutMonday(base))).toEqual(followOn(base));
  });

  it('extends a base on new days from the planned weeks', () => {
    const days = { availableDays, longRunDay, runsPerWeek: runsPerWeek - 1 };
    const onDays = regenerateFrom(base, week(base, 2).startDate, { days });
    const added = (p: Plan) => extendPlan(p).proposed.weeks.slice(p.weeks.length);
    expect(added(withoutMonday(onDays))).toEqual(added(onDays));
  });

  it('counts a run once when its week and the later week it is in are both rebuilt', () => {
    const start = (index: number) => week(base, index).startDate;
    const onDays = [
      [2, 3],
      [4, 4],
    ].reduce(
      (p, [from, runs]) =>
        regenerateFrom(p, start(from as number), {
          days: { availableDays, longRunDay, runsPerWeek: runs as number },
        }),
      base,
    );
    const run = runsOf(week(onDays, 3)).at(-1) as RunSession;
    const moved = crossedTo(onDays, run, addDays(start(4), 1));
    const rebuilt = (p: Plan) => regenerateFrom(p, start(2), { fitness: p.request.fitness });
    expect(week(rebuilt(moved), 5).plannedDurationS).toBe(11022);
    expect(rebuilt(moved).weeks).toEqual(rebuilt(onDays).weeks);
  });

  describe('on two groups of days', () => {
    const start = (index: number) => week(base, index).startDate;
    const withRuns = (p: Plan, from: number, runs: number): Plan =>
      regenerateFrom(p, start(from), {
        days: { availableDays, longRunDay, runsPerWeek: runs },
      });
    const onDays = withRuns(withRuns(base, 2, 3), 4, 4);

    // From week 3 on, both groups are rebuilt; from week 4 on, only the second one
    describe.each([3, 4])('rebuilt from week %i', (from) => {
      const planned = (run: RunSession, date: IsoDate) => {
        const after = regenerateFrom(crossedTo(onDays, run, date), start(from), {
          fitness: onDays.request.fitness,
        });
        return plannedWeeks(after).map(totals);
      };

      it('counts a run moved from a rebuilt week into a kept one once', () => {
        const run = runsOf(week(onDays, from))[0] as RunSession;
        expect(planned(run, addDays(start(from), -2))).toEqual(onDays.weeks.map(totals));
      });

      it('counts a run of a kept week that is in a rebuilt one once', () => {
        const run = runsOf(week(onDays, from - 1)).at(-1) as RunSession;
        expect(planned(run, addDays(start(from), 1))).toEqual(onDays.weeks.map(totals));
      });
    });
  });
});

describe('rebuilt weeks', () => {
  const today = '2026-12-01';
  const monday = '2026-12-07';
  const runOn = (p: Plan, date: IsoDate): RunSession => {
    const run = p.weeks.flatMap(runsOf).find((s) => s.date === date);
    if (!run) throw new Error(`no run on ${date}`);
    return run;
  };
  const moved = (p: Plan, from: IsoDate, to: IsoDate): Plan =>
    moveSession(p, runOn(p, from).id, to).proposed;
  const crossedFrom = (p: Plan, date: IsoDate): RunSession | undefined =>
    p.weeks.flatMap(runsOf).find((s) => s.movedFrom === date);
  const roles = (w: Week) => runsOf(w).map((s) => getTemplate(s.templateId).role);
  const longRuns = (w: Week) => roles(w).filter((r) => r === 'long').length;

  const onDays = (
    longRunDay: RunDays['longRunDay'],
    availableDays: RunDays['availableDays'],
  ): RunDays => ({
    availableDays,
    longRunDay,
    runsPerWeek: 4,
  });
  const result = { distanceM: 10000, timeS: 2990, date: '2026-12-01' } as const;
  const mondays = onDays('mon', ['mon', 'tue', 'wed', 'sat']);
  const saturdays = onDays('sat', ['mon', 'tue', 'thu', 'sat']);

  // Week 3's long run on the Sunday of week 2
  const longOnSunday = moved(plan, monday, '2026-12-06');

  it.each<[string, (p: Plan) => Plan]>([
    ['changing the days', (p) => changeDays(p, { from: monday, days: mondays }, today).proposed],
    [
      'changing the style',
      (p) =>
        changeStyle(
          p,
          { from: monday, style: { volume: 'steady', difficulty: 'comfortable' } },
          today,
        ).proposed,
    ],
    ['changing the unit', (p) => changeUnit(p, { from: monday, unit: 'mi' }, today).proposed],
    ['a new result', (p) => recalibrate(p, result).proposed],
  ])('%s does not plan the moved long run again', (_, change) => {
    const after = change(longOnSunday);
    expect(() => checkPlan(after)).not.toThrow();
    const run = runOn(after, '2026-12-06');
    expect({ ...run, movedFrom: monday }).toEqual(runOn(longOnSunday, '2026-12-06'));
    expect(mondayOf(run.movedFrom as IsoDate)).toBe(monday);
    expect(longRuns(week(after, 2))).toBe(2);
    expect(longRuns(week(after, 3))).toBe(0);
    expect(runsOf(week(after, 3))).toHaveLength(3);
    expect(week(after, 4)).toEqual(week(change(plan), 4));
  });

  it('changing the long run day does not plan the moved long run again', () => {
    const after = changeDays(longOnSunday, { from: monday, days: saturdays }, today).proposed;
    expect(crossedFrom(after, monday)).toBeUndefined();
    expect(runOn(after, '2026-12-06')).toEqual({
      ...runOn(longOnSunday, '2026-12-06'),
      movedFrom: '2026-12-12',
    });
    expect(longRuns(week(after, 3))).toBe(0);
    expect(runOn(after, monday).templateId).toBe('easy');
    expect(week(after, 3).sessions.some((s) => s.date === '2026-12-12' && s.kind === 'run')).toBe(
      false,
    );
  });

  it('keeps a run moved into a rebuilt week on its day', () => {
    const later = moved(plan, '2026-12-05', '2026-12-11');
    const after = recalibrate(later, result).proposed;
    expect(crossedFrom(after, '2026-12-05')).toEqual(crossedFrom(later, '2026-12-05'));
    expect(runsOf(week(after, 3))).toHaveLength(5);
    expect(runsOf(week(after, 2))).toHaveLength(3);
  });

  it('gives a run moved into a rebuilt week the nearest free day', () => {
    const later = moved(plan, '2026-12-05', '2026-12-11');
    const days = onDays('mon', ['mon', 'tue', 'fri', 'sat']);
    const after = changeDays(later, { from: monday, days }, today).proposed;
    expect(crossedFrom(after, '2026-12-05')?.date).toBe('2026-12-10');
    expect(runsOf(week(after, 3))).toHaveLength(5);
  });

  it('drops a run moved into a rebuilt week when no day is free, and the diff shows it', () => {
    const marathon = generatePlan(RUNNERS.marathon315 as PlanRequest);
    const [from, to] = ['2026-12-25', '2027-01-02'] as const;
    const crossedLater = moved(marathon, from, to);
    const days: RunDays = { availableDays: [...WEEKDAYS], longRunDay: 'sun', runsPerWeek: 7 };
    const { proposed, diff } = changeDays(crossedLater, { from: '2026-12-28', days }, today);
    expect(crossedFrom(proposed, from)).toBeUndefined();
    expect(runsOf(week(proposed, 3))).toHaveLength(7);
    // Week 2 lost a run, so its smaller total is nothing to grow from
    expect(marksOf(proposed)).toEqual({ 2: 'shortened' });
    const day = diff.days.find((d) => d.date === to);
    expect(day?.before).toContainEqual(crossedFrom(crossedLater, from));
    expect(day?.after).not.toContainEqual(crossedFrom(crossedLater, from));
  });

  it('keeps the log and the recorded run of a run done on Sunday', () => {
    const { id, date } = runOn(longOnSunday, '2026-12-06');
    const entry = { sessionId: id, date, status: 'done', runId: 'watch-1' } as const;
    const logged = logSession(longOnSunday, entry, date);
    const after = changeDays(logged, { from: monday, days: saturdays }, date).proposed;
    expect(after.log).toEqual(logged.log);
    expect(longRuns(week(after, 3))).toBe(0);
  });

  it('two sessions moved across weeks keep their own planned days', () => {
    const both = moved(moved(plan, monday, '2026-12-04'), '2026-12-08', '2026-12-06');
    const after = recalibrate(both, result).proposed;
    for (const date of [monday, '2026-12-08']) {
      expect(crossedFrom(after, date)).toEqual(crossedFrom(both, date));
    }
    expect(roles(week(after, 3))).toEqual(['quality', 'quality']);
  });

  it('a repeated change gives the same plan', () => {
    const later = moved(longOnSunday, '2026-12-05', '2026-12-11');
    const apply = (p: Plan) => regenerateFrom(p, monday, { days: saturdays });
    const once = apply(later);
    expect(apply(once)).toEqual(once);
  });

  describe('after a run that crossed a week was adjusted', () => {
    const rebuilt = (p: Plan) => regenerateFrom(p, monday, { fitness: p.request.fitness });
    const sunday = '2026-12-06';
    const trip = (running: Trip['running']): Trip => ({ start: sunday, end: sunday, running });
    const { id } = runOn(longOnSunday, sunday);

    it.each<[string, Plan, Adjustment]>([
      [
        'shortened',
        shortenSession(longOnSunday, id, { seconds: 2600 }, today).proposed,
        'shortened',
      ],
      ['eased', easeOff(longOnSunday, { start: '2026-12-04', days: 3 }, today).proposed, 'easing'],
      ['eased by a trip', goAway(longOnSunday, trip('easy'), today).proposed, 'away'],
    ])('its week stays marked when it was %s', (_, adjusted, mark) => {
      const after = rebuilt(adjusted);
      expect(marksOf(after)).toEqual({ 2: mark, 3: mark });
      expect(runOn(after, sunday).estimatedDurationS).toBe(
        runOn(adjusted, sunday).estimatedDurationS,
      );
      expect(longRuns(week(after, 3))).toBe(0);
      expect(rebuilt(after)).toEqual(after);
    });

    it.each<[string, Plan, Adjustment]>([
      ['a trip', goAway(longOnSunday, trip('none'), today).proposed, 'away'],
      [
        'a tune-up race',
        addTuneUp(longOnSunday, { date: sunday, distanceM: 5000 }, today).proposed,
        'tuneUp',
      ],
    ])('it is not planned again when %s removed it', (_, removed, mark) => {
      const after = rebuilt(removed);
      expect(longRuns(week(after, 3))).toBe(0);
      expect(runsOf(week(after, 3))).toHaveLength(3);
      expect(marksOf(after)).toEqual({ 2: mark, 3: mark });
      expect(rebuilt(after)).toEqual(after);
      const onSaturdays = changeDays(removed, { from: monday, days: saturdays }, today).proposed;
      expect(longRuns(week(onSaturdays, 3))).toBe(0);
    });

    // Week 3's tempo run on the Sunday of week 2
    const tempoOnSunday = moved(plan, '2026-12-10', sunday);

    it('a hard run eased to an easy one is not planned again as a hard run', () => {
      const eased = easeSession(tempoOnSunday, runOn(tempoOnSunday, sunday).id, today).proposed;
      const after = rebuilt(eased);
      expect(crossedFrom(after, '2026-12-10')).toEqual(crossedFrom(eased, '2026-12-10'));
      expect(roles(week(after, 3))).toEqual(['long', 'easy', 'quality']);
    });

    it('a hard run that a long trip removed is not planned again as an easy one', () => {
      const away: Trip = { start: '2026-11-25', end: sunday, running: 'none' };
      const removed = goAway(tempoOnSunday, away, '2026-11-25').proposed;
      const days = (p: Plan) => runsOf(week(p, 3)).map((s) => s.date);
      expect(days(rebuilt(removed))).toEqual(days(removed));
    });

    it('a run moved for an activity says so once', () => {
      const long = moved(plan, monday, '2026-12-04');
      const hike = { date: sunday, type: 'hike', minutes: 300 } as const;
      const withHike = addActivity(moved(long, '2026-12-03', monday), hike, today).proposed;
      const after = rebuilt(withHike);
      const reasons = crossedFrom(after, '2026-12-03')?.why.map((r) => r.code) ?? [];
      expect(reasons.filter((c) => c === 'MOVED_FOR_ACTIVITY')).toHaveLength(1);
    });

    it.each<Trip['running']>(['none', 'easy'])(
      'a strength session that a trip removed is not planned again (running: %s)',
      (running) => {
        const strength = week(plan, 3).sessions.find((s) => s.date === '2026-12-09') as Session;
        const crossedStrength = moveSession(plan, strength.id, sunday).proposed;
        const removed = goAway(crossedStrength, trip(running), today).proposed;
        const strengths = (w: Week) => w.sessions.filter((s) => s.kind === 'strength');
        expect(strengths(week(rebuilt(removed), 3))).toEqual(strengths(week(removed, 3)));
      },
    );

    it('a trip that removed only runs of its own week leaves nothing out of the next one', () => {
      const away: Trip = { start: '2026-12-03', end: '2026-12-07', running: 'none' };
      const removed = goAway(plan, away, today).proposed;
      expect(marksOf(removed)).toMatchObject({ 2: 'away', 3: 'away' });
      expect(rebuilt(removed).weeks).toEqual(removed.weeks);
    });

    it.each<[string, (p: Plan) => Plan]>([
      [
        'a trip',
        (p) =>
          goAway(p, { start: '2026-12-09', end: '2026-12-10', running: 'easy' }, today).proposed,
      ],
      ['an easing', (p) => easeOff(p, { start: '2026-12-09', days: 3 }, today).proposed],
    ])('%s eases a run moved into a rebuilt week only once', (_, adjust) => {
      const later = adjust(moved(plan, '2026-11-30', '2026-12-09'));
      const after = rebuilt(later);
      expect(crossedFrom(after, '2026-11-30')).toEqual(crossedFrom(later, '2026-11-30'));
      expect(week(after, 3).plannedDurationS).toBe(week(later, 3).plannedDurationS);
    });
  });
});
