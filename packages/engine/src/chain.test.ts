import { describe, expect, it } from 'vitest';
import { chainEnd, checkChain, extendIfDue, followOn } from './chain.js';
import { addDays, mondayOf } from './dates.js';
import { PlanInvariantError } from './errors.js';
import { benchmarkRequest } from './fixtures/requests.js';
import { RUNNERS } from './fixtures/runners.js';
import { generatePlan } from './generate.js';
import { extendPlan, lastDay } from './operations.js';
import {
  BASE_EXTEND_WEEKS,
  BASE_EXTEND_WHEN_WEEKS_LEFT,
  MAX_BASE_WEEKS,
  MAX_RESULTS,
  RECOVERY_LAST_WEEK_STRIDES,
  RECOVERY_MAX_EFFORT,
} from './tables.js';
import type { Plan, PlanRequest, RaceResult, RaceSession } from './types.js';

const RACE_DATE = '2027-01-24';
const raceResult: RaceResult = { distanceM: 10000, timeS: 3000, date: RACE_DATE };

function racePlan(raceDate = RACE_DATE): Plan {
  const req = benchmarkRequest();
  if (req.kind !== 'race') throw new Error('benchmark is a race request');
  return generatePlan({ ...req, race: { ...req.race, date: raceDate } });
}

function raceSession(plan: Plan): RaceSession {
  const race = plan.weeks.flatMap((w) => w.sessions).find((s) => s.kind === 'race');
  if (race?.kind !== 'race') throw new Error('no race session');
  return race;
}

function linedRequest(startDate = '2027-03-01'): PlanRequest {
  const req = benchmarkRequest();
  if (req.kind !== 'race') throw new Error('benchmark is a race request');
  return { ...req, startDate, race: { ...req.race, date: '2027-05-02' } };
}

const weekKm = (plan: Plan, index: number): number =>
  (plan.weeks.find((w) => w.index === index)?.plannedDistanceM ?? NaN) / 1000;

const mondayAfter = (d: string): string => addDays(mondayOf(d), 7);

function baseOf(req: PlanRequest): Extract<PlanRequest, { kind: 'base' }>['base'] {
  if (req.kind !== 'base') throw new Error(`expected a base request, got ${req.kind}`);
  return req.base;
}

describe('chainEnd', () => {
  it('chainEnd of a race plan is its race day, not the Sunday of race week', () => {
    const plan = racePlan('2027-01-20');
    expect(chainEnd(plan)).toBe('2027-01-20');
    expect(lastDay(plan)).toBe('2027-01-24');
  });

  it('a plan without a race ends on its last day', () => {
    const plan = generatePlan(RUNNERS.runWalkFirstTimer);
    expect(chainEnd(plan)).toBe(lastDay(plan));
  });

  it('an open-ended base plan ends the day before its follower starts', () => {
    const base = generatePlan(RUNNERS.baseOpenEnded);
    const next = generatePlan(linedRequest('2027-01-13'));
    expect(chainEnd(base, next)).toBe('2027-01-12');
    expect(chainEnd(base)).toBe(lastDay(base));
  });
});

describe('followOn', () => {
  it('a race plan is followed by its recovery starting the day after the race', () => {
    const next = followOn(racePlan());
    expect(next.kind).toBe('recovery');
    expect(next.startDate).toBe(addDays(RACE_DATE, 1));
  });

  it('a race result goes into the recovery fitness', () => {
    const plan = racePlan();
    const next = followOn(plan, { raceResult });
    expect(next.fitness.results.at(-1)).toEqual(raceResult);
    expect(next.fitness.results).toHaveLength(plan.request.fitness.results.length + 1);
  });

  it('a race result keeps only the newest MAX_RESULTS results', () => {
    const req = benchmarkRequest();
    const older: RaceResult = { distanceM: 5000, timeS: 1500, date: '2026-10-04' };
    const newer: RaceResult = { distanceM: 10000, timeS: 3120, date: '2026-11-15' };
    const plan = generatePlan({ ...req, fitness: { ...req.fitness, results: [newer, older] } });
    expect(MAX_RESULTS).toBe(2);
    expect(followOn(plan, { raceResult }).fitness.results).toEqual([newer, raceResult]);
  });

  it('a race plan ignores the lined-up plan until its recovery is over', () => {
    expect(followOn(racePlan(), { lined: linedRequest() }).kind).toBe('recovery');
  });

  it('a recovery plan is followed by the lined-up plan starting the Monday after it ends', () => {
    const recovery = generatePlan(followOn(racePlan()));
    const next = followOn(recovery, { lined: linedRequest('2027-03-01') });
    expect(next.kind).toBe('race');
    expect(next.startDate).toBe(mondayAfter(lastDay(recovery)));
  });

  it('a race plan sizes its recovery from the pre-race volume', () => {
    const plan = racePlan();
    const volume = plan.nextPlan?.fitness.weeklyVolumeKm;
    // the last loaded week of the benchmark is peak week 7
    expect(volume).toBe(42);
    expect(volume).toBe(Math.round(weekKm(plan, 7)));
    expect(weekKm(generatePlan(followOn(plan)), 1)).toBeCloseTo(13.6, 1);
  });

  it('without a lined-up plan, a recovery plan is followed by an open-ended base at the pre-race volume', () => {
    const recovery = generatePlan(followOn(racePlan()));
    const next = followOn(recovery);
    expect(next.startDate).toBe(mondayAfter(lastDay(recovery)));
    const base = baseOf(next);
    expect(base.weeks).toBeUndefined();
    expect(base.ceilingKm).toBe(42);
  });

  it('a hand-made recovery is followed by a base at the weekly volume it was given', () => {
    const recovery = generatePlan(RUNNERS.recoveryAfterMarathon);
    expect(baseOf(followOn(recovery)).ceilingKm).toBe(60);
  });

  it('a run/walk plan keeps its fixed 12-week base follower', () => {
    const plan = generatePlan(RUNNERS.runWalkFirstTimer);
    const next = followOn(plan);
    expect(next).toEqual(plan.nextPlan);
    expect(baseOf(next).weeks).toBe(12);
  });

  it('a fixed base plan and a hand-made recovery plan are followed by open-ended base', () => {
    const runWalk = generatePlan(RUNNERS.runWalkFirstTimer);
    const fixedBase = generatePlan(followOn(runWalk));
    const recovery = generatePlan(RUNNERS.recoveryAfterMarathon);
    for (const plan of [fixedBase, recovery]) {
      const next = followOn(plan);
      expect(baseOf(next).weeks).toBeUndefined();
      expect(next.startDate).toBe(mondayAfter(lastDay(plan)));
    }
  });

  it('the base after a base plan holds its last loaded week, not the cutback after it', () => {
    const plan = generatePlan(RUNNERS.baseOpenEnded);
    expect(plan.weeks.at(-1)?.isCutback).toBe(true);
    expect(baseOf(followOn(plan)).ceilingKm).toBe(Math.round(weekKm(plan, 11)));
  });

  it('a lined-up plan replaces an open-ended base on its own start date', () => {
    const base = generatePlan(RUNNERS.baseOpenEnded);
    expect(followOn(base, { lined: linedRequest('2027-01-13') }).startDate).toBe('2027-01-13');
  });

  it('rejects an invalid lined-up request', () => {
    const lined = { ...linedRequest(), startDate: 'soon' };
    expect(() => followOn(racePlan(), { lined })).toThrow(/date/);
  });
});

describe('checkChain', () => {
  const plan = racePlan();
  const recovery = generatePlan(followOn(plan));

  it('accepts a race plan and its recovery', () => {
    expect(() => checkChain(plan, recovery)).not.toThrow();
  });

  it('rejects a follower that starts on or before chainEnd', () => {
    const [first, ...rest] = recovery.weeks;
    if (!first) throw new Error('recovery has no weeks');
    const early = {
      ...recovery,
      weeks: [{ ...first, sessions: [{ ...raceSession(plan), id: 'early' }] }, ...rest],
    };
    expect(() => checkChain(plan, early)).toThrow(PlanInvariantError);
  });

  it('rejects a shared planned id', () => {
    const [first, ...rest] = recovery.weeks;
    if (!first) throw new Error('recovery has no weeks');
    const shared = plan.weeks.flatMap((w) => w.sessions).find((s) => s.kind === 'run');
    if (!shared) throw new Error('no run');
    const clash = {
      ...recovery,
      weeks: [
        { ...first, sessions: [...first.sessions, { ...shared, date: addDays(RACE_DATE, 3) }] },
        ...rest,
      ],
    };
    expect(() => checkChain(plan, clash)).toThrow(PlanInvariantError);
  });

  it('ignores open-ended base sessions after the day before its follower starts', () => {
    const base = generatePlan(RUNNERS.baseOpenEnded);
    const next = generatePlan({ ...RUNNERS.baseOpenEnded, startDate: '2027-01-11' });
    const nextIds = new Set(next.weeks.flatMap((w) => w.sessions).map((s) => s.id));
    expect(base.weeks.flatMap((w) => w.sessions).some((s) => nextIds.has(s.id))).toBe(true);
    expect(() => checkChain(base, next)).not.toThrow();
  });
});

describe('benchmark chain', () => {
  it('runs race, then a one-week recovery, then an open-ended base under its ceiling', () => {
    const race = racePlan();
    const recovery = generatePlan(followOn(race));
    const baseRequest = followOn(recovery);
    const base = generatePlan(baseRequest);

    expect(recovery.weeks.filter((w) => w.index >= 1)).toHaveLength(1);
    const runs = recovery.weeks.flatMap((w) => w.sessions).filter((s) => s.kind === 'run');
    expect(runs.length).toBeGreaterThan(0);
    for (const run of runs) {
      if (run.templateId !== RECOVERY_LAST_WEEK_STRIDES) {
        expect(run.effort).toBeLessThanOrEqual(RECOVERY_MAX_EFFORT);
      }
    }
    expect(weekKm(base, 1)).toBeLessThanOrEqual(baseOf(baseRequest).ceilingKm);
    expect(() => checkChain(race, recovery)).not.toThrow();
    expect(() => checkChain(recovery, base)).not.toThrow();
  });
});

describe('extendIfDue', () => {
  const weekCount = (plan: Plan): number => plan.weeks.filter((w) => w.index >= 1).length;
  const startOf = (plan: Plan, index: number): string =>
    plan.weeks.find((w) => w.index === index)?.startDate ?? '';

  it('an open-ended base with enough weeks left is not extended', () => {
    const base = generatePlan(RUNNERS.baseOpenEnded);
    expect(extendIfDue(base, base.request.startDate)).toEqual({ kind: 'notDue' });
  });

  it('an open-ended base near its end gains BASE_EXTEND_WEEKS weeks', () => {
    const base = generatePlan(RUNNERS.baseOpenEnded);
    const count = weekCount(base);
    const today = startOf(base, count - BASE_EXTEND_WHEN_WEEKS_LEFT + 1);
    const result = extendIfDue(base, today);
    if (result.kind !== 'extended') throw new Error(`expected extended, got ${result.kind}`);
    expect(weekCount(result.plan)).toBe(count + BASE_EXTEND_WEEKS);
  });

  it('a base at 52 weeks reports full instead of throwing', () => {
    let base = generatePlan(RUNNERS.baseOpenEnded);
    while (weekCount(base) < MAX_BASE_WEEKS) base = extendPlan(base).proposed;
    expect(extendIfDue(base, startOf(base, MAX_BASE_WEEKS))).toEqual({ kind: 'full' });
  });

  it('a fixed base or race plan is never extended', () => {
    const fixed = generatePlan({ ...RUNNERS.baseOpenEnded, base: { ceilingKm: 40, weeks: 8 } });
    const race = racePlan();
    expect(extendIfDue(fixed, startOf(fixed, 8))).toEqual({ kind: 'notDue' });
    expect(extendIfDue(race, RACE_DATE)).toEqual({ kind: 'notDue' });
  });
});
