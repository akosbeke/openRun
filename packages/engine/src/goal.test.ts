import { InvalidRequestError } from './errors.js';
import { benchmarkRequest } from './fixtures/requests.js';
import { RUNNERS } from './fixtures/runners.js';
import { generatePlan } from './generate.js';
import { setGoalTime } from './goal.js';
import { recalibrate } from './operations.js';
import { validateRequest } from './validate.js';
import type { Plan, PlanRequest, RaceSession } from './types.js';

const withGoal = (goalTimeS: number): PlanRequest => {
  const req = benchmarkRequest();
  if (req.kind !== 'race') throw new Error('benchmark is a race plan');
  return { ...req, race: { ...req.race, goalTimeS } };
};
const raceOf = (p: Plan): RaceSession => {
  const race = p.weeks.flatMap((w) => w.sessions).find((s) => s.kind === 'race');
  if (race?.kind !== 'race') throw new Error('no race session');
  return race;
};
const raceDate = (p: Plan): string => raceOf(p).date;
const failure = (fn: () => unknown): InvalidRequestError => {
  try {
    fn();
  } catch (e) {
    if (e instanceof InvalidRequestError) return e;
    throw e;
  }
  throw new Error('did not throw');
};

const base = generatePlan(benchmarkRequest());
const goaled = generatePlan(withGoal(3000));

describe('goal time', () => {
  it('a goal time shows on the race session', () => {
    expect(raceOf(goaled).goalTimeS).toBe(3000);
    expect(goaled.profile.paces).toEqual(base.profile.paces);
  });

  it('rejects a goal pace outside 2:30-15:00 per km', () => {
    expect(failure(() => validateRequest(withGoal(1400))).field).toBe('race.goalTimeS');
  });

  it('a goal time survives recalibration', () => {
    const { proposed } = recalibrate(goaled, {
      distanceM: 5000,
      timeS: 1500,
      date: '2026-12-05',
    });
    expect(raceOf(proposed).goalTimeS).toBe(3000);
  });
});

describe('setGoalTime', () => {
  it('sets the goal and changes only race day', () => {
    const { proposed, diff } = setGoalTime(base, 3000);
    expect(diff.days.map((d) => d.date)).toEqual([raceDate(base)]);
    expect(proposed.request.kind === 'race' && proposed.request.race.goalTimeS).toBe(3000);
    expect(raceOf(proposed).goalTimeS).toBe(3000);
    proposed.weeks.forEach((w, i) => {
      if (w.sessions.some((s) => s.kind === 'race')) return;
      expect(w).toEqual(base.weeks[i]);
    });
  });

  it('clears the goal', () => {
    const { proposed } = setGoalTime(goaled, undefined);
    expect(proposed.request.kind === 'race' && 'goalTimeS' in proposed.request.race).toBe(false);
    expect('goalTimeS' in raceOf(proposed)).toBe(false);
  });

  it('refuses to clear a missing goal', () => {
    const e = failure(() => setGoalTime(base, undefined));
    expect(e.field).toBe('goalTimeS');
    expect(e.message).toContain('has no goal time to clear');
  });

  it('refuses a goal pace outside 2:30-15:00 per km', () => {
    expect(failure(() => setGoalTime(base, 1400)).field).toBe('goalTimeS');
  });

  it('refuses non-race plans', () => {
    const plan = generatePlan(RUNNERS.runWalkFirstTimer as PlanRequest);
    expect(failure(() => setGoalTime(plan, 3000)).field).toBe('plan');
  });
});
