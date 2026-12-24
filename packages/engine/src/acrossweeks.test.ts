import { homeWeek, plannedWeeks } from './acrossweeks.js';
import { rebuiltWeek } from './adjust.js';
import { followOn } from './chain.js';
import { checkPlan } from './checks.js';
import { addDays, mondayOf } from './dates.js';
import { PlanInvariantError } from './errors.js';
import { benchmarkRequest } from './fixtures/requests.js';
import { RUNNERS } from './fixtures/runners.js';
import { runsOf } from './fixtures/weeks.js';
import { generatePlan } from './generate.js';
import { getTemplate } from './library.js';
import { extendPlan, regenerateFrom, relocated } from './operations.js';
import type { IsoDate, Plan, PlanRequest, RunSession, Session, Week } from './types.js';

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
});
