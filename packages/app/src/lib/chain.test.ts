import {
  InvalidRequestError,
  PlanInvariantError,
  extendIfDue,
  extendPlan,
  generatePlan,
  logFor,
  logSession,
  repeatWeek,
} from '@openrun/engine';
import type { Plan, PlanRequest, RaceResult } from '@openrun/engine';
import { describe, expect, it, vi } from 'vitest';
import { fixturePlans } from '../test/plans';
import { archivePlan, loadArchive } from './archiveStore';
import type { ArchivedPlan } from './archiveStore';
import {
  LinedStartError,
  NoGoalRaceError,
  advance,
  dismissGoal,
  followerStart,
  lineUp,
  rebuildNext,
  removeLined,
  replaceCurrent,
  setRaceResult,
  withCurrent,
  withNext,
} from './chain';
import { addDays } from './dates';
import { newChainState, recordChange, updatePlan } from './planStore';
import type { ChainState } from './planStore';

// The fresh base after a full one builds from a valid plan, and so does a base extended, so they
// are made to fail
vi.mock('@openrun/engine', async (importOriginal) => {
  const engine = await importOriginal<typeof import('@openrun/engine')>();
  return {
    ...engine,
    generatePlan: vi.fn(engine.generatePlan),
    extendIfDue: vi.fn(engine.extendIfDue),
  };
});

const NOW = new Date('2027-01-25T08:00:00Z');
// The day plans are lined up on, before every plan here starts
const LINE_UP_DAY = '2026-12-01';
const RACE_DATE = '2027-01-24';
const raceResult: RaceResult = { distanceM: 10000, timeS: 3000, date: RACE_DATE };

const chainOf = (plan: Plan): ChainState => rebuildNext(newChainState(plan));

function recorder(ok = true) {
  const entries: ArchivedPlan[] = [];
  const archive = vi.fn((entry: ArchivedPlan) => {
    entries.push(entry);
    return ok;
  });
  return { entries, archive };
}

function linedRequest(raceDate = '2027-05-02'): PlanRequest {
  const req = fixturePlans.benchmark.request;
  if (req.kind !== 'race') throw new Error('benchmark is a race request');
  return { ...req, startDate: '2026-12-28', race: { ...req.race, date: raceDate } };
}

const startOf = (plan: Plan, index: number): string =>
  plan.weeks.find((w) => w.index === index)?.startDate ?? '';
const weekCount = (plan: Plan): number => plan.weeks.filter((w) => w.index >= 1).length;
const lastDay = (plan: Plan): string => {
  const last = plan.weeks.at(-1)?.sessions.at(-1)?.date;
  if (last === undefined) throw new Error('empty plan');
  return last;
};

const memoryStorage = () => {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => {
      data.set(k, v);
      return true;
    },
    removeItem: (k: string) => void data.delete(k),
  };
};

describe('lineUp', () => {
  it('rejects a plan starting today or earlier behind an open-ended base', () => {
    const state = chainOf(fixturePlans.baseOpenEnded);
    const today = '2027-01-04';
    expect(() => lineUp(state, { ...linedRequest(), startDate: today }, today)).toThrow(
      LinedStartError,
    );
    expect(() => lineUp(state, { ...linedRequest(), startDate: '2027-01-03' }, today)).toThrow(
      LinedStartError,
    );
    expect(lineUp(state, { ...linedRequest(), startDate: '2027-01-05' }, today).next).toBeDefined();
  });
});

describe('rebuildNext', () => {
  it('a race plan is followed by its recovery', () => {
    const state = chainOf(fixturePlans.benchmark);
    expect(state.next?.plan.request.kind).toBe('recovery');
    expect(state.next?.lined).toBe(false);
    expect(state.nextError).toBeUndefined();
  });

  it('an open-ended base has no follower until a plan is lined up', () => {
    const state = chainOf(fixturePlans.baseOpenEnded);
    expect(state.next).toBeUndefined();
    const lined = lineUp(state, { ...linedRequest(), startDate: '2027-01-04' }, LINE_UP_DAY);
    expect(lined.next?.lined).toBe(true);
    expect(lined.next?.plan.request.startDate).toBe('2027-01-04');
    expect(removeLined(lined).next).toBeUndefined();
    expect(removeLined(lined).lined).toBeUndefined();
  });

  it('a follower that cannot be built leaves a reason and no follower', () => {
    const recovery = advance(
      chainOf(fixturePlans.benchmark),
      '2027-01-25',
      recorder().archive,
      NOW,
    );
    const state = lineUp(recovery, linedRequest('2027-02-07'), LINE_UP_DAY);
    expect(state.next).toBeUndefined();
    expect(state.nextError).toMatch(/at least/);
    expect(state.lined).toBeDefined();
  });

  it('a follower that builds again clears the earlier reason', () => {
    const recovery = advance(
      chainOf(fixturePlans.benchmark),
      '2027-01-25',
      recorder().archive,
      NOW,
    );
    const failed = lineUp(recovery, linedRequest('2027-02-07'), LINE_UP_DAY);
    const fixed = lineUp(failed, linedRequest(), LINE_UP_DAY);
    expect(fixed.nextError).toBeUndefined();
    expect(fixed.next?.lined).toBe(true);
  });
});

describe('advance', () => {
  it('leaves the chain alone while today is inside the current plan', () => {
    const state = chainOf(fixturePlans.benchmark);
    const { archive } = recorder();
    expect(advance(state, RACE_DATE, archive, NOW)).toBe(state);
    expect(archive).not.toHaveBeenCalled();
  });

  it('past the race day the recovery becomes current and the race plan is archived completed', () => {
    const state = chainOf(fixturePlans.benchmark);
    const { entries, archive } = recorder();
    const next = advance(state, '2027-01-25', archive, NOW);
    expect(next.current.plan.request.kind).toBe('recovery');
    expect(next.current.history).toEqual([]);
    expect(next.currentId).not.toBe(state.currentId);
    expect(next.fallback).toBe(false);
    expect(next.next?.plan.request.kind).toBe('base');
    expect(entries).toEqual([
      {
        id: state.currentId,
        plan: state.current.plan,
        history: state.current.history,
        outcome: 'completed',
        archivedAt: NOW.toISOString(),
      },
    ]);
  });

  it('the race plan archive id stays on the chain while its recovery is current', () => {
    const state = chainOf(fixturePlans.benchmark);
    const recovery = advance(state, '2027-01-25', recorder().archive, NOW);
    expect(recovery.raceId).toBe(state.currentId);
    expect(lineUp(recovery, linedRequest('2027-06-06'), LINE_UP_DAY).raceId).toBe(state.currentId);
    const base = advance(recovery, '2027-02-03', recorder().archive, NOW);
    expect(base.current.plan.request.kind).toBe('base');
    expect(base.raceId).toBeUndefined();
  });

  it('a closed app walks race, recovery and into base in one advance', () => {
    const { entries, archive } = recorder();
    const next = advance(chainOf(fixturePlans.benchmark), '2027-02-03', archive, NOW);
    expect(entries.map((e) => e.plan.request.kind)).toEqual(['race', 'recovery']);
    expect(next.current.plan.request.kind).toBe('base');
    expect(next.current.plan.request.startDate).toBe('2027-02-01');
    expect(next.fallback).toBe(true);
    expect(next.goalDismissed).toBe(false);
    expect(next.next).toBeUndefined();
  });

  it('a failed archive write stops the switch', () => {
    const state = chainOf(fixturePlans.benchmark);
    expect(advance(state, '2027-02-03', recorder(false).archive, NOW)).toBe(state);

    const storage = memoryStorage();
    const archive = (e: ArchivedPlan) => archivePlan(storage, e);
    // The archive entry was written but the plan document was not, so the switch runs again
    advance(state, '2027-01-25', archive, NOW);
    const retried = advance(state, '2027-01-25', archive, NOW);
    expect(retried.current.plan.request.kind).toBe('recovery');
    expect(loadArchive(storage).entries.map((e) => e.id)).toEqual([state.currentId]);
  });

  it('a walk retried after a lost plan write archives each plan once', () => {
    const state = chainOf(fixturePlans.benchmark);
    const storage = memoryStorage();
    const archive = (e: ArchivedPlan) => archivePlan(storage, e);
    advance(state, '2027-02-03', archive, NOW);
    advance(state, '2027-02-03', archive, new Date('2027-02-03T09:00:00Z'));
    expect(
      loadArchive(storage)
        .entries.map((e) => e.plan.request.kind)
        .sort(),
    ).toEqual(['race', 'recovery']);
  });

  it('the promoted follower keeps the id it was built with', () => {
    const state = chainOf(fixturePlans.benchmark);
    expect(rebuildNext(state).next?.id).toBe(state.next?.id);
    expect(advance(state, '2027-01-25', recorder().archive, NOW).currentId).toBe(state.next?.id);
  });

  it('a failed archive write keeps the boundaries already passed', () => {
    let calls = 0;
    const archive = () => ++calls === 1;
    const next = advance(chainOf(fixturePlans.benchmark), '2027-02-03', archive, NOW);
    expect(next.current.plan.request.kind).toBe('recovery');
  });

  it('a lined-up plan waits behind the recovery and starts after it', () => {
    const state = lineUp(chainOf(fixturePlans.benchmark), linedRequest(), LINE_UP_DAY);
    expect(state.next?.plan.request.kind).toBe('recovery');
    expect(state.next?.lined).toBe(false);
    expect(followerStart(state.current.plan, state.next?.plan)).toBe('2027-02-01');

    const recovery = advance(state, '2027-01-25', recorder().archive, NOW);
    expect(recovery.next?.lined).toBe(true);
    expect(recovery.next?.plan.request.startDate).toBe('2027-02-01');
    expect(recovery.lined).toBeDefined();

    const lined = advance(recovery, '2027-02-01', recorder().archive, NOW);
    expect(lined.current.plan.request.kind).toBe('race');
    expect(lined.current.plan.request.startDate).toBe('2027-02-01');
    expect(lined.fallback).toBe(false);
    expect(lined.lined).toBeUndefined();
  });

  it('a lined-up plan replaces an open-ended base on its own start date', () => {
    const state = lineUp(
      chainOf(fixturePlans.baseOpenEnded),
      {
        ...linedRequest(),
        startDate: '2027-01-04',
      },
      LINE_UP_DAY,
    );
    expect(followerStart(state.current.plan, state.next?.plan)).toBeUndefined();
    const { entries, archive } = recorder();
    const next = advance(state, '2027-01-04', archive, NOW);
    expect(entries.map((e) => [e.plan.request.kind, e.outcome])).toEqual([['base', 'completed']]);
    expect(next.current.plan.request.startDate).toBe('2027-01-04');
  });

  it('an open-ended base replaced by a lined plan is archived up to the day before it', () => {
    const state = lineUp(
      chainOf(fixturePlans.baseOpenEnded),
      {
        ...linedRequest(),
        startDate: '2027-01-06',
      },
      LINE_UP_DAY,
    );
    const { entries, archive } = recorder();
    advance(state, '2027-01-06', archive, NOW);
    const [entry] = entries;
    if (!entry) throw new Error('expected an archived base');
    expect(entry.end).toBe('2027-01-05');
    const storage = memoryStorage();
    archivePlan(storage, entry);
    const [loaded] = loadArchive(storage).entries;
    const dates = loaded?.plan.weeks.flatMap((w) => w.sessions).map((s) => s.date) ?? [];
    expect(dates.length).toBeGreaterThan(0);
    expect(dates.every((d) => d <= '2027-01-05')).toBe(true);
    expect(loaded?.plan.weeks.at(-1)?.startDate).toBe('2027-01-04');
  });

  it('a base its lined plan takes over on its first day leaves nothing to archive', () => {
    const base = fixturePlans.baseOpenEnded;
    const start = base.request.startDate;
    const state = lineUp(
      chainOf(base),
      { ...linedRequest('2027-04-11'), startDate: start },
      LINE_UP_DAY,
    );
    const { archive } = recorder();
    const next = advance(state, start, archive, NOW);
    expect(archive).not.toHaveBeenCalled();
    expect(next.current.plan.request.kind).toBe('race');
  });

  it('an open-ended base its lined plan takes over before its end is not extended', () => {
    const base = fixturePlans.baseOpenEnded;
    const count = weekCount(base);
    const state = lineUp(
      chainOf(base),
      { ...linedRequest(), startDate: startOf(base, count) },
      LINE_UP_DAY,
    );
    const next = advance(state, startOf(base, count - 1), recorder().archive, NOW);
    expect(next.current.plan).toBe(state.current.plan);
  });

  it('an open-ended base near its end is extended without an undo entry', () => {
    const base = fixturePlans.baseOpenEnded;
    const count = weekCount(base);
    const state = chainOf(base);
    const { archive } = recorder();
    const next = advance(state, startOf(base, count - 1), archive, NOW);
    expect(weekCount(next.current.plan)).toBeGreaterThan(count);
    expect(next.current.history).toEqual([]);
    expect(next.currentId).toBe(state.currentId);
    expect(archive).not.toHaveBeenCalled();
  });

  it('a race plan whose recovery could not be built stays current past race day until it builds', () => {
    vi.mocked(generatePlan).mockImplementationOnce(() => {
      throw new InvalidRequestError('fitness', 'is out of range');
    });
    const state = chainOf(fixturePlans.benchmark);
    expect(state.next).toBeUndefined();
    const { archive } = recorder();
    const after = advance(state, addDays(RACE_DATE, 3), archive, NOW);
    expect(after).toBe(state);
    expect(after.nextError).toBe('is out of range');
    expect(archive).not.toHaveBeenCalled();
    const retried = rebuildNext(after);
    expect(retried.next?.plan.request.kind).toBe('recovery');
    expect(retried.nextError).toBeUndefined();
  });

  it('a base that cannot be extended leaves a reason and keeps the base', () => {
    const base = fixturePlans.baseOpenEnded;
    const state = chainOf(base);
    const { archive } = recorder();
    vi.mocked(extendIfDue).mockImplementationOnce(() => {
      throw new PlanInvariantError('weeks', 13, 'long run share');
    });
    const next = advance(state, startOf(base, weekCount(base) - 1), archive, NOW);
    expect(next.current).toBe(state.current);
    expect(next.extendError).toMatch(/long run share/);
    expect(next).not.toHaveProperty('nextError');
    expect(archive).not.toHaveBeenCalled();
    const retried = advance(next, startOf(base, weekCount(base) - 1), archive, NOW);
    expect(weekCount(retried.current.plan)).toBeGreaterThan(weekCount(base));
    expect(retried).not.toHaveProperty('extendError');
  });

  it('a reason a base could not be extended goes once no extension is due', () => {
    const base = fixturePlans.baseOpenEnded;
    const failed = { ...chainOf(base), extendError: 'long run share' };
    const { archive } = recorder();
    const next = advance(failed, startOf(base, 1), archive, NOW);
    expect(next).not.toHaveProperty('extendError');
  });

  it('at 52 weeks a fresh base takes over', () => {
    let base = fixturePlans.baseOpenEnded;
    while (weekCount(base) < 52) base = extendPlan(base).proposed;
    const state = chainOf(base);
    const { entries, archive } = recorder();
    expect(advance(state, lastDay(base), archive, NOW)).toBe(state);

    const next = advance(state, addDays(lastDay(base), 1), archive, NOW);
    expect(entries.map((e) => [e.id, e.outcome])).toEqual([[state.currentId, 'completed']]);
    expect(next.current.plan.request.kind).toBe('base');
    expect(next.current.plan.request.startDate).toBe(addDays(lastDay(base), 1));
    expect(next.fallback).toBe(true);
  });

  it('a fresh base that cannot be built after 52 weeks leaves a reason and keeps the base', () => {
    let base = fixturePlans.baseOpenEnded;
    while (weekCount(base) < 52) base = extendPlan(base).proposed;
    const state = chainOf(base);
    const { archive } = recorder();
    vi.mocked(generatePlan).mockImplementationOnce(() => {
      throw new InvalidRequestError('fitness', 'is out of range');
    });
    const next = advance(state, addDays(lastDay(base), 1), archive, NOW);
    expect(archive).not.toHaveBeenCalled();
    expect(next.current).toBe(state.current);
    expect(next.currentId).toBe(state.currentId);
    expect(next.nextError).toBe('is out of range');
  });
});

describe('replaceCurrent', () => {
  it('replacing a plan archives it as abandoned and clears the lined-up plan', () => {
    const state = lineUp(chainOf(fixturePlans.benchmark), linedRequest(), LINE_UP_DAY);
    const { entries, archive } = recorder();
    const next = replaceCurrent(state, fixturePlans.half205Hilly, archive, NOW);
    expect(entries.map((e) => [e.id, e.outcome])).toEqual([[state.currentId, 'abandoned']]);
    expect(next.current.plan).toBe(fixturePlans.half205Hilly);
    expect(next.current.history).toEqual([]);
    expect(next.currentId).not.toBe(state.currentId);
    expect(next.lined).toBeUndefined();
    expect(next.next?.plan.request.kind).toBe('recovery');
  });

  it('replacing the fallback base archives it as completed', () => {
    const base = advance(chainOf(fixturePlans.benchmark), '2027-02-03', recorder().archive, NOW);
    const { entries, archive } = recorder();
    const next = replaceCurrent(base, fixturePlans.half205Hilly, archive, NOW);
    expect(entries.map((e) => e.outcome)).toEqual(['completed']);
    expect(next.fallback).toBe(false);
  });

  it('a failed archive write keeps the current plan', () => {
    const state = chainOf(fixturePlans.benchmark);
    expect(replaceCurrent(state, fixturePlans.half205Hilly, recorder(false).archive, NOW)).toBe(
      state,
    );
  });
});

describe('goal-race result', () => {
  it('a result on race day goes into the recovery and onto the archived race plan', () => {
    const state = setRaceResult(chainOf(fixturePlans.benchmark), raceResult, RACE_DATE);
    expect(state.raceResult).toEqual(raceResult);
    expect(state.next?.plan.request.fitness.results).toContainEqual(raceResult);

    const { entries, archive } = recorder();
    const recovery = advance(state, '2027-01-25', archive, NOW);
    expect(entries[0]?.raceResult).toEqual(raceResult);
    expect(recovery.raceResult).toEqual(raceResult);

    const base = advance(recovery, '2027-02-01', archive, NOW);
    expect(entries[1]?.raceResult).toBeUndefined();
    expect(base.raceResult).toBeUndefined();
    expect(base.current.plan.request.fitness.results).toContainEqual(raceResult);
  });

  it('a result on race day reaches the plan lined up after the recovery once', () => {
    const state = setRaceResult(
      lineUp(chainOf(fixturePlans.benchmark), linedRequest(), LINE_UP_DAY),
      raceResult,
      RACE_DATE,
    );
    const recovery = advance(state, '2027-01-25', recorder().archive, NOW);
    const results = recovery.next?.plan.request.fitness.results ?? [];
    expect(results.filter((r) => r.date === RACE_DATE)).toEqual([raceResult]);
  });

  it('a race result after the switch updates the recovery and the base after it', () => {
    const marathon = fixturePlans.marathon315;
    const raceDay = '2027-04-18';
    const recovery = advance(chainOf(marathon), '2027-04-19', recorder().archive, NOW);
    expect(weekCount(recovery.current.plan)).toBeGreaterThan(1);
    const result: RaceResult = { distanceM: 42195, timeS: 11400, date: raceDay };
    const next = setRaceResult(recovery, result, '2027-04-19');
    expect(next.current.plan.request.fitness.results).toContainEqual(result);
    expect(next.current.history).toEqual(recovery.current.history);
    expect(next.next?.plan.request.fitness.results).toContainEqual(result);
  });

  it('a result with no recovery week left still reaches the base after it', () => {
    const recovery = advance(
      chainOf(fixturePlans.benchmark),
      '2027-01-25',
      recorder().archive,
      NOW,
    );
    const next = setRaceResult(recovery, raceResult, '2027-01-27');
    expect(next.current).toBe(recovery.current);
    expect(next.next?.plan.request.fitness.results).toContainEqual(raceResult);
  });

  it('a result dated after the last recovery week still reaches the base after it', () => {
    const recovery = advance(
      chainOf(fixturePlans.benchmark),
      '2027-01-25',
      recorder().archive,
      NOW,
    );
    const late: RaceResult = { ...raceResult, date: '2027-01-31' };
    const next = setRaceResult(recovery, late, '2027-01-25');
    expect(next.current).toBe(recovery.current);
    expect(next.next?.plan.request.fitness.results).toContainEqual(late);
  });

  it('rejects a race result on a plan that is not a race or its recovery', () => {
    expect(() => setRaceResult(chainOf(fixturePlans.baseOpenEnded), raceResult, RACE_DATE)).toThrow(
      NoGoalRaceError,
    );
  });

  it('a result with no recovery week left keeps the newest results in the base after it', () => {
    const req = fixturePlans.benchmark.request;
    const older: RaceResult = { distanceM: 5000, timeS: 1500, date: '2026-10-04' };
    const newer: RaceResult = { distanceM: 10000, timeS: 3120, date: '2026-11-15' };
    const race = generatePlan({ ...req, fitness: { ...req.fitness, results: [older, newer] } });
    const recovery = advance(chainOf(race), '2027-01-25', recorder().archive, NOW);
    const next = setRaceResult(recovery, raceResult, '2027-01-27');
    expect(next.current).toBe(recovery.current);
    expect(next.nextError).toBeUndefined();
    expect(next.next?.plan.request.fitness.results).toEqual([newer, raceResult]);
  });
});

describe('withCurrent and dismissGoal', () => {
  it('a change to the current plan rebuilds the follower', () => {
    const state = chainOf(fixturePlans.benchmark);
    const changed = generatePlan({
      ...fixturePlans.benchmark.request,
      runner: { ...fixturePlans.benchmark.request.runner, runsPerWeek: 3 },
    });
    const next = withCurrent(state, recordChange(state.current, changed, 'Fewer runs', NOW));
    expect(next.current.plan).toBe(changed);
    expect(next.next?.plan.request.runner.runsPerWeek).toBe(3);
  });

  it('a repeated week moves the follower a week later, with an id from its new start', () => {
    const state = chainOf(fixturePlans.runWalkFirstTimer);
    const before = state.next;
    if (before === undefined) throw new Error('expected a follower');
    const repeated = repeatWeek(state.current.plan, 2).proposed;
    const next = withCurrent(state, recordChange(state.current, repeated, 'Repeat week', NOW));
    const later = addDays(before.plan.request.startDate, 7);
    expect(next.next?.plan.request.startDate).toBe(later);
    expect(next.next?.plan.weeks[0]?.startDate).toBe(later);
    expect(next.next?.id).toMatch(new RegExp(`-${later}$`));
    expect(next.next?.id).not.toBe(before.id);
    expect(next.nextError).toBeUndefined();
  });

  it('a rebuilt follower keeps the runs logged in it', () => {
    const state = withNext(chainOf(fixturePlans.benchmark), loggedFollower());
    const run = firstRun(loggedFollower());
    const changed = generatePlan({
      ...fixturePlans.benchmark.request,
      runner: { ...fixturePlans.benchmark.request.runner, runsPerWeek: 3 },
    });
    const next = withCurrent(state, updatePlan(state.current, changed));
    expect(next.next?.plan).not.toBe(state.next?.plan);
    expect(logFor(next.next?.plan as Plan, run.id)).toMatchObject({ status: 'done' });
  });

  it('dismissing the goal card is kept on the chain', () => {
    expect(dismissGoal(chainOf(fixturePlans.baseOpenEnded)).goalDismissed).toBe(true);
  });
});

const firstRun = (plan: Plan) => {
  const run = plan.weeks.flatMap((w) => w.sessions).find((s) => s.kind === 'run');
  if (run === undefined) throw new Error('no run');
  return run;
};

// The benchmark's recovery with its first run logged
function loggedFollower(): Plan {
  const plan = chainOf(fixturePlans.benchmark).next?.plan;
  if (plan === undefined) throw new Error('no recovery');
  const run = firstRun(plan);
  return logSession(plan, { sessionId: run.id, date: run.date, status: 'done' }, run.date);
}

describe('withNext', () => {
  it('stores the follower an import changed, keeping its id and the current plan', () => {
    const state = chainOf(fixturePlans.benchmark);
    const logged = loggedFollower();
    const next = withNext(state, logged);
    expect(next.next).toEqual({ ...state.next, plan: logged });
    expect(next.current).toBe(state.current);
  });

  it('throws when the chain has no follower', () => {
    expect(() => withNext(chainOf(fixturePlans.baseOpenEnded), loggedFollower())).toThrow(
      'no follower',
    );
  });
});
