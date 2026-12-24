import {
  homeWeek,
  plannedWeeks,
  renamedSessions,
  sessionsLeftOut,
  weeksWithOldRuns,
} from './acrossweeks.js';
import { easeOff, goAway, rebuiltWeek } from './adjust.js';
import { followOn } from './chain.js';
import { checkPlan } from './checks.js';
import { WEEKDAYS, addDays, mondayOf } from './dates.js';
import { changeDays } from './days.js';
import { PlanInvariantError } from './errors.js';
import { benchmarkRequest } from './fixtures/requests.js';
import { RUNNERS } from './fixtures/runners.js';
import { marksOf, runsOf, totals } from './fixtures/weeks.js';
import { generatePlan } from './generate.js';
import { getTemplate } from './library.js';
import { logSession } from './log.js';
import {
  extendPlan,
  moveDays,
  moveSession,
  plannedId,
  recalibrate,
  regenerateFrom,
  relocated,
  repeatWeek,
} from './operations.js';
import { runDaysOn } from './records.js';
import { changeStyle } from './restyle.js';
import { changeUnit } from './reunit.js';
import { addActivity } from './plannedactivity.js';
import { easeSession, shortenSession } from './shorten.js';
import { addTuneUp } from './tuneup.js';
import { undoPlan } from './undo.js';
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
  Weekday,
} from './types.js';

const plan = generatePlan(benchmarkRequest());

const week = (p: Pick<Plan, 'weeks'>, index: number): Week => {
  const w = p.weeks.find((x) => x.index === index);
  if (!w) throw new Error(`no week ${index}`);
  return w;
};
const sundayOf = (w: Week): IsoDate => addDays(mondayOf(w.startDate), 6);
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

  it('names the new planned id of a moved run, and the old one after an undo', () => {
    const after = changeDays(longOnSunday, { from: monday, days: saturdays }, today).proposed;
    const [was, now] = ['2026-12-07-run-1', '2026-12-12-run-1'];
    expect([...renamedSessions(longOnSunday, after)]).toEqual([[was, now]]);
    const undone = undoPlan(longOnSunday, after);
    expect([...renamedSessions(after, undone)]).toEqual([[now, was]]);
  });

  it('names no new planned id after a move, also one that swaps two like runs', () => {
    const like = { ...(runOn(plan, monday) as RunSession), id: '2026-12-08-run-1' };
    const twins: Plan = {
      ...plan,
      weeks: plan.weeks.map((w) =>
        w.index === 3
          ? {
              ...w,
              sessions: [
                ...w.sessions.filter((s) => s.kind !== 'run' || s.date === monday),
                { ...like, date: '2026-12-08' },
              ],
            }
          : w,
      ),
    };
    const first = crossedTo(twins, runOn(twins, monday), '2026-12-06');
    const second = crossedTo(twins, runOn(twins, '2026-12-08'), '2026-12-06');
    expect(renamedSessions(plan, longOnSunday).size).toBe(0);
    expect(renamedSessions(first, second).size).toBe(0);
  });

  it('gives the sessions a plan that takes over would leave out', () => {
    const later = moved(plan, '2026-12-05', '2026-12-11');
    expect(sessionsLeftOut(later, monday)).toEqual([runOn(later, '2026-12-11')]);
    expect(sessionsLeftOut(later, '2026-12-14')).toEqual([]);
    expect(sessionsLeftOut(longOnSunday, monday)).toEqual([]);
    const within = moved(plan, monday, '2026-12-09');
    expect(sessionsLeftOut(within, '2026-12-08')).toEqual([runOn(within, '2026-12-09')]);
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

  it('the run that moved out makes room on its own day, not the other run like it', () => {
    const later = moved(plan, '2026-12-12', '2026-12-06');
    expect(roles(week(plan, 3))).toEqual(['long', 'easy', 'quality', 'quality']);
    const after = recalibrate(later, result).proposed;
    expect(runOn(after, '2026-12-06').movedFrom).toBe('2026-12-12');
    expect(runsOf(week(after, 3)).map((s) => s.date)).toEqual([monday, '2026-12-08', '2026-12-10']);
  });

  it('keeps strength moved into a rebuilt week', () => {
    const later = moveSession(plan, '2026-12-02-strength-1', '2026-12-11').proposed;
    const after = recalibrate(later, result).proposed;
    const strength = week(after, 3).sessions.find((s) => s.date === '2026-12-11');
    expect(strength).toMatchObject({ kind: 'strength', movedFrom: '2026-12-02' });
  });

  it('gives a run moved into a rebuilt week no tune-up day', () => {
    const request = RUNNERS.firstMarathonInjury as PlanRequest;
    const [from, to, race] = ['2027-02-14', '2027-02-18', '2027-02-19'] as const;
    const raced = addTuneUp(generatePlan(request), { date: race, distanceM: 5000 }, today).proposed;
    const later = moved(raced, from, to);
    const { longRunDay, runsPerWeek } = request.runner;
    const days: RunDays = { availableDays: WEEKDAYS, longRunDay, runsPerWeek: runsPerWeek + 1 };
    const after = changeDays(later, { from: '2027-02-15', days }, from).proposed;
    expect(crossedFrom(after, from)?.date).toBe('2027-02-20');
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

  describe('when the number of runs changes', () => {
    const daysOf = (request: PlanRequest, runsPerWeek: number): RunDays => ({
      availableDays: [...WEEKDAYS],
      longRunDay: request.runner.longRunDay,
      runsPerWeek,
    });
    const onAvailable = (request: PlanRequest, runsPerWeek: number): RunDays => ({
      ...daysOf(request, runsPerWeek),
      availableDays: request.runner.availableDays,
    });
    const half = RUNNERS.half205Hilly as PlanRequest;
    const marathon = RUNNERS.marathon315 as PlanRequest;
    const bench = benchmarkRequest();
    const threeRuns: RunDays = {
      availableDays: ['tue', 'thu', 'sat'],
      longRunDay: 'sat',
      runsPerWeek: 3,
    };
    // [request, planned day, day it is run, days from the Monday of the planned week on]
    type Case = [string, PlanRequest, IsoDate, IsoDate, RunDays];
    const cases: Case[] = [
      ['4 to 3 runs, a long run', bench, '2027-01-04', '2027-01-03', onAvailable(bench, 3)],
      ['4 to 5 runs, an easy run', bench, '2026-12-08', '2026-12-06', daysOf(bench, 5)],
      ['3 to 4 runs, a hard run', half, '2027-02-04', '2027-01-31', daysOf(half, 4)],
      ['6 to 3 runs, a long run', marathon, '2027-04-11', '2027-04-04', threeRuns],
    ];
    const setUp = ([, request, from, to, days]: Case) => {
      const start = mondayOf(from);
      const before = moved(generatePlan(request), from, to);
      const { proposed: after } = changeDays(before, { from: start, days }, to);
      const run = runOn(after, to);
      const home = after.weeks.find((w) => w.startDate === start) as Week;
      return { start, before, after, run, home, days };
    };

    it.each(cases)('the change applies after a move: %s', (...c) => {
      const { after, run, home, days } = setUp(c);
      expect(() => checkPlan(after)).not.toThrow();
      expect(weeksWithOldRuns(after)).toEqual(new Set([home.index]));
      expect(mondayOf(run.movedFrom as IsoDate)).toBe(home.startDate);
      const planned = plannedWeeks(after).find((w) => w.index === home.index) as Week;
      expect(runsOf(planned)).toHaveLength(days.runsPerWeek);
    });

    it.each(cases)('without a move no week is exempt: %s', (_, request, from, __, days) => {
      const start = mondayOf(from);
      const { proposed } = changeDays(generatePlan(request), { from: start, days }, start);
      expect(weeksWithOldRuns(proposed)).toEqual(new Set());
    });

    it('strength that goes back home is what its week now plans', () => {
      const request = RUNNERS.firstMarathonInjury as PlanRequest;
      const swapped = moved(generatePlan(request), '2026-12-22', '2026-12-20');
      const change = { from: '2026-12-21', days: onAvailable(request, 3) };
      const after = changeDays(swapped, change, '2026-12-20').proposed;
      const back = moved(after, '2026-12-20', '2026-12-22');
      const [strength] = week(back, 2).sessions.filter((s) => s.kind === 'strength');
      // Lower-body work would sit the day before the new tempo run
      expect(strength).toMatchObject({ date: '2026-12-22', type: 'upper' });
    });

    it('a run goes back home as it is in a run/walk plan with a repeated week', () => {
      const request = RUNNERS.runWalkFirstTimer as PlanRequest;
      const runWalk = moved(generatePlan(request), '2027-01-25', '2027-01-24');
      const days: RunDays = { availableDays: ['wed', 'sat'], longRunDay: 'sat', runsPerWeek: 2 };
      const after = changeDays(runWalk, { from: '2027-01-25', days }, today).proposed;
      const repeated = repeatWeek(after, 1).proposed;
      const run = runOn(repeated, '2027-01-31');
      const back = moveSession(repeated, run.id, run.movedFrom as IsoDate).proposed;
      expect(runOn(back, run.movedFrom as IsoDate).blocks).toEqual(run.blocks);
    });

    it('new days exempt the week whatever the number of runs', () => {
      const after = changeDays(longOnSunday, { from: monday, days: saturdays }, today).proposed;
      expect(weeksWithOldRuns(after)).toEqual(new Set([3]));
    });

    it('a week without new days, or that only strength left, is judged', () => {
      expect(weeksWithOldRuns(longOnSunday)).toEqual(new Set());
      const later = { from: '2026-12-14', days: saturdays };
      expect(weeksWithOldRuns(changeDays(longOnSunday, later, today).proposed)).toEqual(new Set());
      const strength = moveSession(plan, '2026-12-09-strength-1', '2026-12-06').proposed;
      const change = { from: monday, days: { ...saturdays, runsPerWeek: 3 } };
      expect(weeksWithOldRuns(changeDays(strength, change, today).proposed)).toEqual(new Set());
    });

    it.each<[string, PlanRequest, IsoDate, IsoDate, number]>([
      ['4 to 5 and back to 4', bench, '2026-12-03', '2026-11-29', 5],
      ['3 to 4 and back to 3', half, '2027-02-22', '2027-02-21', 4],
    ])('the number of runs can change back: %s', (_, request, from, to, runs) => {
      const start = mondayOf(from);
      const once = changeDays(
        generatePlan(request),
        { from: start, days: daysOf(request, runs) },
        to,
      );
      const out = moved(once.proposed, from, to);
      const back = { from: start, days: daysOf(request, request.runner.runsPerWeek) };
      expect(() => changeDays(out, back, to)).not.toThrow();
    });

    describe('after more runs moved out than the new number', () => {
      const start = '2026-11-30';
      const allOut = (
        [
          ['2026-11-30', '2026-11-25'],
          ['2026-12-01', '2026-11-27'],
          ['2026-12-05', '2026-11-29'],
          ['2026-12-03', '2026-11-24'],
        ] as const
      ).reduce((p, [from, to]) => moved(p, from, to), plan);
      const days: RunDays = { ...saturdays, runsPerWeek: 3 };
      const change = (p: Plan, from: IsoDate) => changeDays(p, { from, days }, '2026-11-23');

      it('refuses the change', () => {
        expect(() => change(allOut, start)).toThrow(
          expect.objectContaining({
            field: 'change.days.runsPerWeek',
            problem: { code: 'days-moved-runs' },
          }),
        );
      });

      it('takes it after one run moved back', () => {
        const out = runsOf(week(allOut, 1)).filter((s) => s.movedFrom && s.movedFrom >= start);
        expect(out).toHaveLength(4);
        for (const run of out) {
          const back = moveSession(allOut, run.id, run.movedFrom as IsoDate).proposed;
          expect(() => change(back, start)).not.toThrow();
        }
      });

      it('takes it a week later', () => {
        expect(() => change(allOut, '2026-12-07')).not.toThrow();
      });
    });

    it('a run moved out of a week after the change week exempts nothing', () => {
      const { after } = setUp(cases[1] as Case);
      const later = moved(after, '2026-12-15', '2026-12-13');
      expect(weeksWithOldRuns(later)).toEqual(weeksWithOldRuns(after));
    });

    it('the week after an exempt one is still judged', () => {
      const { after, home } = setUp(cases[1] as Case);
      const next = after.weeks.find((w) => w.index > home.index + 1 && !w.isCutback) as Week;
      const [run] = runsOf(next) as [RunSession];
      const heavier = { ...run, estimatedDurationS: run.estimatedDurationS + 9000 };
      const weeks = after.weeks.map((w) =>
        w === next
          ? rebuiltWeek(
              w,
              w.sessions.map((s) => (s === run ? heavier : s)),
              undefined,
            )
          : w,
      );
      expect(() => checkPlan({ ...after, weeks })).toThrow(/"growth" violated/);
    });

    it('sessions moved out of one week never share a planned day', () => {
      // The long run takes over Saturday, the planned day of the easy run that finds no easy run left
      const three = (
        [
          ['2026-11-30', '2026-11-25'],
          ['2026-12-01', '2026-11-27'],
          ['2026-12-05', '2026-11-29'],
        ] as const
      ).reduce((p, [from, to]) => moved(p, from, to), plan);
      const change = { from: '2026-11-30', days: { ...saturdays, runsPerWeek: 3 } };
      const after = changeDays(three, change, '2026-11-24').proposed;
      const planned = runsOf(week(after, 1)).flatMap((s) => s.movedFrom ?? []);
      expect(new Set(planned).size).toBe(3);
      expect(runsOf(week(after, 2))).toEqual([]);
    });

    it('strength sessions never share one when the new week has fewer', () => {
      const request = RUNNERS.half205Hilly as PlanRequest;
      const start = '2027-01-11';
      const both = (
        [
          ['2027-01-12-strength-1', '2027-01-06'],
          ['2027-01-14-strength-1', '2027-01-08'],
        ] as const
      ).reduce((p, [id, to]) => moveSession(p, id, to).proposed, generatePlan(request));
      const days: RunDays = { ...request.runner, longRunDay: 'tue' };
      const { availableDays, longRunDay, runsPerWeek } = days;
      const change = { from: start, days: { availableDays, longRunDay, runsPerWeek } };
      const after = changeDays(both, change, start).proposed;
      const planned = after.weeks
        .flatMap((w) => w.sessions)
        .flatMap((s) => (s.kind === 'strength' && s.movedFrom ? [s.movedFrom] : []));
      expect(new Set(planned).size).toBe(2);
      expect(planned.map((d) => mondayOf(d))).toEqual([start, start]);
    });

    describe.each(cases)('later changes still work: %s', (...c) => {
      const set = () => setUp(c);

      it('moving another session', () => {
        const { after, home } = set();
        const other = runsOf(home)[0] as RunSession;
        const day = moveDays(after, other.id).find((d) => d >= home.startDate) as IsoDate;
        expect(() => moveSession(after, other.id, day)).not.toThrow();
      });

      it('moving the run back home', () => {
        const { after, run } = set();
        const back = moveSession(after, run.id, run.movedFrom as IsoDate).proposed;
        expect(runOn(back, run.movedFrom as IsoDate).movedFrom).toBeUndefined();
        expect(weeksWithOldRuns(back)).toEqual(new Set());
      });

      it('moving the run to the week after its own', () => {
        const { after, run, home } = set();
        const end = addDays(home.startDate, 6);
        const day = moveDays(after, run.id).find((d) => d > end);
        expect(day).toBeDefined();
        expect(() => moveSession(after, run.id, day as IsoDate)).not.toThrow();
      });

      it('a trip', () => {
        const { after, start } = set();
        const trip: Trip = { start: addDays(start, 1), end: addDays(start, 2), running: 'none' };
        expect(() => goAway(after, trip, start)).not.toThrow();
      });

      it('other days from the same week', () => {
        const { after, start, days } = set();
        const [first, , ...rest] = days.availableDays;
        const again: RunDays = {
          availableDays:
            rest.length + 1 < days.runsPerWeek ? WEEKDAYS : [first as Weekday, ...rest],
          longRunDay: 'sat',
          runsPerWeek: days.runsPerWeek,
        };
        const available = [...new Set<Weekday>([...again.availableDays, 'sat'])];
        const change = { from: start, days: { ...again, availableDays: available } };
        expect(() => changeDays(after, change, start)).not.toThrow();
      });

      it('undoing the change', () => {
        const { before, after } = set();
        expect(undoPlan(before, after).weeks).toEqual(before.weeks);
      });
    });

    it.each(cases.slice(0, 3))('other days from a later week: %s', (...c) => {
      const { after, start, days, home } = setUp(c);
      const from = addDays(start, 7);
      const later = { ...days, availableDays: [...WEEKDAYS], runsPerWeek: days.runsPerWeek + 1 };
      const { proposed } = changeDays(after, { from, days: later }, start);
      expect(weeksWithOldRuns(proposed)).toEqual(new Set([home.index]));
    });

    describe('and changes again a week later', () => {
      const twice = (request: PlanRequest, p: Plan, from: IsoDate, runs: [number, number]): Plan =>
        runs.reduce((q, n, i) => {
          const change = { from: addDays(mondayOf(from), 7 * i), days: daysOf(request, n) };
          return changeDays(q, change, '2026-12-06').proposed;
        }, p);

      it('the later weeks grow as without the move', () => {
        const from = '2026-12-10';
        const later = (p: Plan) =>
          twice(bench, p, from, [6, 7])
            .weeks.filter((w) => w.startDate > mondayOf(from))
            .map((w) => ({ roles: roles(w), ...totals(w) }));
        expect(later(moved(plan, from, '2026-12-06'))).toEqual(later(plan));
      });

      it('the later weeks do not grow from a week that counts a run of the old days', () => {
        const request = RUNNERS.beginner5k as PlanRequest;
        const out = moved(generatePlan(request), '2027-01-05', '2027-01-02');
        expect(() => twice(request, out, '2027-01-05', [4, 5])).not.toThrow();
      });
    });

    it.each(cases)('undoing the change once the moved run is done: %s', (...c) => {
      const { before, after, run } = setUp(c);
      const entry = {
        sessionId: run.id,
        date: run.date,
        status: 'done',
        effort: 3,
      } as const;
      const undone = undoPlan(before, logSession(after, entry, run.date));
      expect(() => checkPlan(undone)).not.toThrow();
      expect(undone.log).toHaveLength(1);
    });
  });
});

describe('moving a run back after the plan changed', () => {
  const today = '2026-12-01';
  const all = (p: Plan): Session[] => p.weeks.flatMap((w) => w.sessions);
  const runOn = (p: Plan, date: IsoDate): RunSession => {
    const run = p.weeks.flatMap(runsOf).find((s) => s.date === date);
    if (!run) throw new Error(`no run on ${date}`);
    return run;
  };
  const roleOn = (p: Plan, date: IsoDate) => getTemplate(runOn(p, date).templateId).role;
  const move = (p: Plan, from: IsoDate, to: IsoDate): Plan =>
    moveSession(p, runOn(p, from).id, to).proposed;

  // The long run of week 5 is on Sunday 17 January
  const marathon = generatePlan(RUNNERS.marathon315);
  const longRunOn = (longRunDay: RunDays['longRunDay'], p: Plan): Plan => {
    const days = { ...runDaysOn(p, '2027-01-18'), longRunDay };
    return changeDays(p, { from: '2027-01-18', days }, '2027-01-04').proposed;
  };

  it.each<RunDays['longRunDay']>(['mon', 'thu'])(
    'gives the plan of an unmoved run when the long run day became %s',
    (day) => {
      const changed = longRunOn(day, move(marathon, '2027-01-17', '2027-01-13'));
      expect(roleOn(changed, '2027-01-17')).toBe('easy');
      const back = move(changed, '2027-01-13', '2027-01-17');
      expect(back.weeks).toEqual(longRunOn(day, marathon).weeks);
    },
  );

  it('keeps Monday easy while the long run of the Sunday before is on another day', () => {
    const changed = longRunOn('mon', move(marathon, '2027-01-17', '2027-01-16'));
    expect(roleOn(changed, '2027-01-18')).toBe('easy');
  });

  it('eases a hard run that comes back to the day before a tune-up race', () => {
    const race = { date: '2026-12-13', distanceM: 5000 };
    const swapped = move(plan, '2026-12-12', '2026-11-30');
    const raced = addTuneUp(swapped, race, today).proposed;
    expect(runOn(raced, '2026-11-30').quality).toBe(true);

    const back = move(raced, '2026-11-30', '2026-12-12');
    const expected = addTuneUp(plan, race, today).proposed;
    expect(runOn(back, '2026-12-12')).toEqual(runOn(expected, '2026-12-12'));
    expect(all(back).filter((s) => s.kind === 'tuneUp')).toEqual(
      all(expected).filter((s) => s.kind === 'tuneUp'),
    );
  });

  describe('beside a tune-up race', () => {
    const strengthOn = (p: Plan, date: IsoDate) =>
      all(p).find((s) => s.kind === 'strength' && s.date === date);
    const race = (p: Plan, date: IsoDate): Plan =>
      addTuneUp(p, { date, distanceM: 5000 }, today).proposed;

    it.each(['run', 'strength'] as const)(
      'a %s moved away and back gives the same plan',
      (kind) => {
        const raced = race(plan, '2026-12-08');
        const beside = all(raced).filter(
          (s) => s.kind === kind && s.date >= '2026-12-07' && s.date <= '2026-12-12',
        );
        expect(beside.length).toBeGreaterThan(0);
        for (const s of beside) {
          for (const to of moveDays(raced, s.id)) {
            const away = moveSession(raced, s.id, to).proposed;
            const there = all(away).find((x) => x.kind === kind && plannedId(x) === plannedId(s));
            if (!there) throw new Error(`${s.id} is gone on ${to}`);
            expect(moveSession(away, there.id, s.date).proposed.weeks).toEqual(raced.weeks);
          }
        }
      },
    );

    it('keeps a strength session that comes back, and leaves a done run on its day alone', () => {
      const lower = strengthOn(plan, '2026-12-10') as Session;
      const raced = race(moveSession(plan, lower.id, '2026-11-30').proposed, '2026-12-09');
      const run = runOn(raced, '2026-12-10');
      const done = logSession(
        raced,
        { sessionId: run.id, date: run.date, status: 'done', effort: 5 },
        '2026-12-10',
      );
      const away = strengthOn(done, '2026-11-30') as Session;
      const back = moveSession(done, away.id, '2026-12-10').proposed;
      expect(strengthOn(back, '2026-12-10')).toEqual(lower);
      expect(runOn(back, '2026-12-10')).toEqual(runOn(done, '2026-12-10'));
    });

    it('makes heavy lower strength light when it comes back to the day before', () => {
      const lower = strengthOn(plan, '2026-12-10') as Session;
      const raced = race(moveSession(plan, lower.id, '2026-11-30').proposed, '2026-12-11');
      const away = strengthOn(raced, '2026-11-30') as Session;
      const back = moveSession(raced, away.id, '2026-12-10').proposed;
      expect(strengthOn(back, '2026-12-10')).toMatchObject({ type: 'core', intensity: 'light' });
    });

    it('eases a long run that the race had shortened on another day', () => {
      const raced = race(move(plan, '2026-12-07', '2026-12-10'), '2026-12-08');
      expect(roleOn(raced, '2026-12-10')).toBe('long');
      const back = move(raced, '2026-12-10', '2026-12-07');
      expect(roleOn(back, '2026-12-07')).toBe('easy');
      const codes = runOn(back, '2026-12-07').why.map((r) => r.code);
      expect(codes).toContain('TUNE_UP_BEFORE');
      expect(codes).not.toContain('TUNE_UP_AFTER');
    });
  });
});
