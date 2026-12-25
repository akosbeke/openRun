import {
  EngineError,
  InvalidRequestError,
  PlanInvariantError,
  changeDays,
  changeUnit,
  checkPlan,
  extendIfDue,
  extendPlan,
  generatePlan,
  logFor,
  logSession,
  moveSession,
  plannedId,
  repeatWeek,
} from '@plansays/engine';
import type {
  DaysChange,
  DistanceUnit,
  Plan,
  PlanRequest,
  Problem,
  RaceResult,
  Session,
} from '@plansays/engine';
import { vi } from 'vitest';
import { fixturePlans } from './plans.test-helpers.js';
import {
  LinedStartError,
  NoGoalRaceError,
  advance,
  dismissGoal,
  followerStart,
  lineUp,
  newChainState,
  newPlanState,
  rebuildNext,
  recordChange,
  removeLined,
  replaceCurrent,
  setRaceResult,
  undoTo,
  updatePlan,
  withCurrent,
  withNext,
} from './index.js';
import type { ChainState } from './index.js';

// The fresh base after a full one builds from a valid plan, and so does a base extended, so they
// are made to fail
vi.mock('@plansays/engine', async (importOriginal) => {
  const engine = await importOriginal<typeof import('@plansays/engine')>();
  return {
    ...engine,
    generatePlan: vi.fn(engine.generatePlan),
    extendIfDue: vi.fn(engine.extendIfDue),
  };
});

const addDays = (d: string, n: number): string =>
  new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

const AT = '2027-01-25T08:00:00.000Z';

let ids = 0;
const nextId = () => `id-${++ids}`;
// The day plans are lined up on, before every plan here starts
const LINE_UP_DAY = '2026-12-01';
const RACE_DATE = '2027-01-24';
const raceResult: RaceResult = { distanceM: 10000, timeS: 3000, date: RACE_DATE };

const chainOf = (plan: Plan, unit: DistanceUnit = 'km'): ChainState =>
  rebuildNext(newChainState(plan, nextId()), unit);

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

describe('lineUp', () => {
  it('says what is wrong with a start that has come', () => {
    const lineUpToday = () =>
      lineUp(chainOf(fixturePlans.baseOpenEnded), linedRequest(), linedRequest().startDate, 'km');
    expect(lineUpToday).toThrow(
      expect.objectContaining({ problem: { code: 'lined-start' } }) as Error,
    );
  });

  it('rejects a plan starting today or earlier behind an open-ended base', () => {
    const state = chainOf(fixturePlans.baseOpenEnded);
    const today = '2027-01-04';
    expect(() => lineUp(state, { ...linedRequest(), startDate: today }, today, 'km')).toThrow(
      LinedStartError,
    );
    expect(() =>
      lineUp(state, { ...linedRequest(), startDate: '2027-01-03' }, today, 'km'),
    ).toThrow(LinedStartError);
    expect(
      lineUp(state, { ...linedRequest(), startDate: '2027-01-05' }, today, 'km').next,
    ).toBeDefined();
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
    const lined = lineUp(state, { ...linedRequest(), startDate: '2027-01-04' }, LINE_UP_DAY, 'km');
    expect(lined.next?.lined).toBe(true);
    expect(lined.next?.plan.request.startDate).toBe('2027-01-04');
    expect(removeLined(lined, 'km').next).toBeUndefined();
    expect(removeLined(lined, 'km').lined).toBeUndefined();
  });

  it('a follower that cannot be built leaves a reason and no follower', () => {
    const recovery = advance(chainOf(fixturePlans.benchmark), '2027-01-25', AT, 'km').state;
    const state = lineUp(recovery, linedRequest('2027-02-07'), LINE_UP_DAY, 'km');
    expect(state.next).toBeUndefined();
    expect(state.nextError).toEqual({
      code: 'plan-too-short',
      params: { minWeeks: 4, availableWeeks: 1 },
    });
    expect(state.lined).toBeDefined();
  });

  describe('with a session moved out of the weeks the follower replaces', () => {
    const START = '2027-01-04';
    const { half205Hilly, baseOpenEnded } = fixturePlans;
    const lined = { ...half205Hilly.request, startDate: START };
    const moved = (plan: Plan, id: string, toDate: string): Plan =>
      moveSession(plan, id, toDate).proposed;
    const linedAfter = (plan: Plan): ChainState => lineUp(chainOf(plan), lined, LINE_UP_DAY, 'km');

    const all = (plan: Plan | undefined) => plan?.weeks.flatMap((w) => w.sessions) ?? [];
    const usual = generatePlan(lined);

    it.each(['2026-12-29', '2027-01-03'])('gives the follower an id of its own: %s', (day) => {
      const state = linedAfter(moved(baseOpenEnded, '2027-01-10-run-1', day));
      expect(state.nextError).toBeUndefined();
      const next = state.next?.plan;
      expect(all(next).filter((s) => s.date === '2027-01-10' && s.kind === 'run')).toEqual([
        { ...all(usual).find((s) => s.id === '2027-01-10-run-1'), id: '2027-01-10-run-2' },
      ]);
      expect(all(next).filter((s) => s.date !== '2027-01-10')).toEqual(
        all(usual).filter((s) => s.date !== '2027-01-10'),
      );
      expect(() => checkPlan(next as Plan)).not.toThrow();
    });

    it('builds the follower after the moved run is done, and takes it up on its day', () => {
      const away = moved(baseOpenEnded, '2027-01-10-run-1', '2026-12-29');
      const log = { sessionId: '2026-12-29-run-1', date: '2026-12-29', effort: 3 } as const;
      const done = logSession(away, { ...log, status: 'done' }, '2026-12-29');
      const lineUpDay = '2026-12-30';
      const state = lineUp(chainOf(done), lined, lineUpDay, 'km');
      const { state: after, archived } = advance(state, START, AT, 'km');
      expect(after.current.plan).toEqual(state.next?.plan);
      expect(archived[0]?.plan.log).toEqual(done.log);
    });

    it('keeps the id of its own when the weeks of the follower are made again', () => {
      const away = moved(baseOpenEnded, '2027-01-10-run-1', '2026-12-29');
      const next = linedAfter(away).next?.plan as Plan;
      const inMiles = changeUnit(next, { from: START, unit: 'mi' }, START).proposed;
      const ids = all(inMiles).filter((s) => s.date === '2027-01-10' && s.kind === 'run');
      expect(ids.map((s) => s.id)).toEqual(['2027-01-10-run-2']);
    });

    it('keeps that id when the run moves home after a change of days', () => {
      const away = moved(baseOpenEnded, '2027-01-10-run-1', '2026-12-29');
      const later = { ...lined, startDate: '2026-12-30' };
      const next = lineUp(chainOf(away), later, '2026-12-20', 'km').next?.plan as Plan;
      const session = all(next).find((s) => s.id.endsWith('-run-2'));
      if (session === undefined) throw new Error('expected a run with a later slot');
      const monday = START;
      const earlier = moved(next, session.id, '2026-12-31');
      const days = {
        availableDays: ['mon', 'wed', 'fri', 'sun'],
        longRunDay: 'sun',
        runsPerWeek: 4,
      };
      const change = { from: monday, days } as DaysChange;
      const changed = changeDays(earlier, change, '2026-12-30').proposed;
      const held = all(changed).find((s) => s.date === '2026-12-31' && s.kind === 'run') as Session;
      const home = plannedId(held);
      const back = moved(changed, held.id, home.slice(0, 10));
      expect(all(back).some((s) => s.id === home)).toBe(true);
      expect(home).toMatch(/-run-2$/);
    });

    it('gives the follower its usual ids once the run is moved back', () => {
      const away = moved(baseOpenEnded, '2027-01-10-run-1', '2026-12-29');
      const back = moved(away, '2026-12-29-run-1', '2027-01-10');
      const state = withCurrent(linedAfter(away), updatePlan(newPlanState(away), back), 'km');
      expect(state.next?.plan.weeks).toEqual(usual.weeks);
    });

    it('keeps a log of the follower on its run when the base changes', () => {
      const state = linedAfter(moved(baseOpenEnded, '2027-01-10-run-1', '2026-12-29'));
      const entry = { sessionId: '2027-01-10-run-2', date: '2027-01-10', effort: 3 } as const;
      const logged = logSession(state.next?.plan as Plan, { ...entry, status: 'done' }, entry.date);
      const rebuilt = rebuildNext(withNext(state, logged), 'km');
      expect(rebuilt.next?.plan.log).toEqual(logged.log);
    });

    it('builds a follower that does not have it', () => {
      const state = linedAfter(moved(baseOpenEnded, '2027-01-04-run-1', '2027-01-02'));
      expect(state.nextError).toBeUndefined();
      expect(state.next?.plan.request.startDate).toBe(START);
    });

    it('builds a follower after a move within the weeks it replaces', () => {
      const state = linedAfter(moved(baseOpenEnded, '2027-01-10-run-1', '2027-01-09'));
      expect(state.nextError).toBeUndefined();
      expect(state.next).toBeDefined();
    });
  });

  it('a follower that builds again clears the earlier reason', () => {
    const recovery = advance(chainOf(fixturePlans.benchmark), '2027-01-25', AT, 'km').state;
    const failed = lineUp(recovery, linedRequest('2027-02-07'), LINE_UP_DAY, 'km');
    const fixed = lineUp(failed, linedRequest(), LINE_UP_DAY, 'km');
    expect(fixed.nextError).toBeUndefined();
    expect(fixed.next?.lined).toBe(true);
  });
});

describe('advance', () => {
  it('leaves the chain alone while today is inside the current plan', () => {
    const state = chainOf(fixturePlans.benchmark);
    const result = advance(state, RACE_DATE, AT, 'km');
    expect(result).toEqual({ state, archived: [] });
    expect(result.state).toBe(state);
  });

  it('past the race day the recovery becomes current and the race plan is archived completed', () => {
    const state = chainOf(fixturePlans.benchmark);
    const { state: next, archived: entries } = advance(state, '2027-01-25', AT, 'km');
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
        archivedAt: AT,
      },
    ]);
  });

  it('the race plan archive id stays on the chain while its recovery is current', () => {
    const state = chainOf(fixturePlans.benchmark);
    const recovery = advance(state, '2027-01-25', AT, 'km').state;
    expect(recovery.raceId).toBe(state.currentId);
    expect(lineUp(recovery, linedRequest('2027-06-06'), LINE_UP_DAY, 'km').raceId).toBe(
      state.currentId,
    );
    const base = advance(recovery, '2027-02-03', AT, 'km').state;
    expect(base.current.plan.request.kind).toBe('base');
    expect(base.raceId).toBeUndefined();
  });

  it('a closed app walks race, recovery and into base in one advance', () => {
    const { state: next, archived: entries } = advance(
      chainOf(fixturePlans.benchmark),
      '2027-02-03',
      AT,
      'km',
    );
    expect(entries.map((e) => e.plan.request.kind)).toEqual(['race', 'recovery']);
    expect(next.current.plan.request.kind).toBe('base');
    expect(next.current.plan.request.startDate).toBe('2027-02-01');
    expect(next.fallback).toBe(true);
    expect(next.goalDismissed).toBe(false);
    expect(next.next).toBeUndefined();
  });

  it('the promoted follower keeps the id it was built with', () => {
    const state = chainOf(fixturePlans.benchmark);
    expect(rebuildNext(state, 'km').next?.id).toBe(state.next?.id);
    expect(advance(state, '2027-01-25', AT, 'km').state.currentId).toBe(state.next?.id);
  });

  it('a lined-up plan waits behind the recovery and starts after it', () => {
    const state = lineUp(chainOf(fixturePlans.benchmark), linedRequest(), LINE_UP_DAY, 'km');
    expect(state.next?.plan.request.kind).toBe('recovery');
    expect(state.next?.lined).toBe(false);
    expect(followerStart(state.current.plan, state.next?.plan)).toBe('2027-02-01');

    const recovery = advance(state, '2027-01-25', AT, 'km').state;
    expect(recovery.next?.lined).toBe(true);
    expect(recovery.next?.plan.request.startDate).toBe('2027-02-01');
    expect(recovery.lined).toBeDefined();

    const lined = advance(recovery, '2027-02-01', AT, 'km').state;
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
      'km',
    );
    expect(followerStart(state.current.plan, state.next?.plan)).toBeUndefined();
    const { state: next, archived: entries } = advance(state, '2027-01-04', AT, 'km');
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
      'km',
    );
    const [entry] = advance(state, '2027-01-06', AT, 'km').archived;
    if (!entry) throw new Error('expected an archived base');
    expect(entry.end).toBe('2027-01-05');
  });

  it('a base its lined plan takes over on its first day leaves nothing to archive', () => {
    const base = fixturePlans.baseOpenEnded;
    const start = base.request.startDate;
    const state = lineUp(
      chainOf(base),
      { ...linedRequest('2027-04-11'), startDate: start },
      LINE_UP_DAY,
      'km',
    );
    const { state: next, archived } = advance(state, start, AT, 'km');
    expect(archived).toEqual([]);
    expect(next.current.plan.request.kind).toBe('race');
  });

  it('an open-ended base its lined plan takes over before its end is not extended', () => {
    const base = fixturePlans.baseOpenEnded;
    const count = weekCount(base);
    const state = lineUp(
      chainOf(base),
      { ...linedRequest(), startDate: startOf(base, count) },
      LINE_UP_DAY,
      'km',
    );
    const next = advance(state, startOf(base, count - 1), AT, 'km').state;
    expect(next.current.plan).toBe(state.current.plan);
  });

  it('an open-ended base near its end is extended without an undo entry', () => {
    const base = fixturePlans.baseOpenEnded;
    const count = weekCount(base);
    const state = chainOf(base);
    const { state: next, archived } = advance(state, startOf(base, count - 1), AT, 'km');
    expect(weekCount(next.current.plan)).toBeGreaterThan(count);
    expect(next.current.history).toEqual([]);
    expect(next.currentId).toBe(state.currentId);
    expect(archived).toEqual([]);
  });

  it('a race plan whose recovery could not be built stays current past race day until it builds', () => {
    vi.mocked(generatePlan).mockImplementationOnce(() => {
      throw new InvalidRequestError('fitness', 'is out of range');
    });
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const state = chainOf(fixturePlans.benchmark);
    expect(state.next).toBeUndefined();
    const { state: after, archived } = advance(state, addDays(RACE_DATE, 3), AT, 'km');
    expect(after).toBe(state);
    expect(after.nextError).toEqual({ code: 'general' });
    expect(logged).toHaveBeenCalledExactlyOnceWith('No next plan: invalid fitness');
    logged.mockRestore();
    expect(archived).toEqual([]);
    const retried = rebuildNext(after, 'km');
    expect(retried.next?.plan.request.kind).toBe('recovery');
    expect(retried.nextError).toBeUndefined();
  });

  it('a base that cannot be extended leaves a reason and keeps the base', () => {
    const base = fixturePlans.baseOpenEnded;
    const state = chainOf(base);
    vi.mocked(extendIfDue).mockImplementationOnce(() => {
      throw new PlanInvariantError('weeks', 13, 'long run share');
    });
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { state: next, archived } = advance(state, startOf(base, weekCount(base) - 1), AT, 'km');
    expect(next.current).toBe(state.current);
    expect(next.extendError).toEqual({ code: 'general' });
    expect(logged).toHaveBeenCalledExactlyOnceWith(
      'The base was not extended: rule weeks broken in week 13',
    );
    logged.mockRestore();
    expect(next).not.toHaveProperty('nextError');
    expect(archived).toEqual([]);
    const retried = advance(next, startOf(base, weekCount(base) - 1), AT, 'km').state;
    expect(weekCount(retried.current.plan)).toBeGreaterThan(weekCount(base));
    expect(retried).not.toHaveProperty('extendError');
  });

  it('a base that fails again for the same reason keeps the state as it is, and is logged once', () => {
    const base = fixturePlans.baseOpenEnded;
    const failing = (problem?: Problem) =>
      vi.mocked(extendIfDue).mockImplementationOnce(() => {
        throw new EngineError('no', problem);
      });
    const today = startOf(base, weekCount(base) - 1);
    for (const problem of [
      undefined,
      { code: 'plan-too-short', params: { minWeeks: 4, availableWeeks: 1 } } as const,
    ]) {
      const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      failing(problem);
      const failed = advance(chainOf(base), today, AT, 'km').state;
      const stored = structuredClone(failed.extendError);
      failing(problem && structuredClone(problem));
      const again = { ...failed, ...(stored && { extendError: stored }) };
      expect(advance(again, today, AT, 'km').state).toBe(again);
      expect(logged).toHaveBeenCalledTimes(problem === undefined ? 1 : 0);
      logged.mockRestore();
    }
  });

  it('logs a stored fault again at the next launch, and each other fault once', async () => {
    const base = fixturePlans.baseOpenEnded;
    const today = startOf(base, weekCount(base) - 1);
    const stored = { ...chainOf(base), extendError: { code: 'general' } as const };
    vi.resetModules();
    const launched = await import('./chain.js');
    const engine = await import('@plansays/engine');
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    for (const fault of ['no-week-group', 'no-week-group', 'return-band'] as const) {
      vi.mocked(engine.extendIfDue).mockImplementationOnce(() => {
        throw new engine.EngineFaultError(fault, 'secret');
      });
      expect(launched.advance(stored, today, AT, 'km').state).toBe(stored);
    }
    expect(logged.mock.calls).toEqual([
      ['The base was not extended: fault no-week-group'],
      ['The base was not extended: fault return-band'],
    ]);
    logged.mockRestore();
  });

  it('a reason a base could not be extended goes once no extension is due', () => {
    const base = fixturePlans.baseOpenEnded;
    const failed = { ...chainOf(base), extendError: { code: 'general' } as const };
    const next = advance(failed, startOf(base, 1), AT, 'km').state;
    expect(next).not.toHaveProperty('extendError');
  });

  it('at 52 weeks a fresh base takes over', () => {
    let base = fixturePlans.baseOpenEnded;
    while (weekCount(base) < 52) base = extendPlan(base).proposed;
    const state = chainOf(base);
    expect(advance(state, lastDay(base), AT, 'km')).toEqual({ state, archived: [] });

    const { state: next, archived: entries } = advance(state, addDays(lastDay(base), 1), AT, 'km');
    expect(entries.map((e) => [e.id, e.outcome])).toEqual([[state.currentId, 'completed']]);
    expect(next.current.plan.request.kind).toBe('base');
    expect(next.current.plan.request.startDate).toBe(addDays(lastDay(base), 1));
    expect(next.fallback).toBe(true);
  });

  it('a fresh base that cannot be built after 52 weeks leaves a reason and keeps the base', () => {
    let base = fixturePlans.baseOpenEnded;
    while (weekCount(base) < 52) base = extendPlan(base).proposed;
    const state = chainOf(base);
    vi.mocked(generatePlan).mockImplementationOnce(() => {
      throw new InvalidRequestError('fitness', 'is out of range');
    });
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { state: next, archived } = advance(state, addDays(lastDay(base), 1), AT, 'km');
    expect(archived).toEqual([]);
    expect(next.current).toBe(state.current);
    expect(next.currentId).toBe(state.currentId);
    expect(next.nextError).toEqual({ code: 'general' });
    expect(logged).toHaveBeenCalledOnce();
    logged.mockRestore();
  });
});

describe('replaceCurrent', () => {
  it('replacing a plan archives it as abandoned and clears the lined-up plan', () => {
    const state = lineUp(chainOf(fixturePlans.benchmark), linedRequest(), LINE_UP_DAY, 'km');
    const { state: next, archived } = replaceCurrent(
      state,
      fixturePlans.half205Hilly,
      nextId(),
      AT,
      'km',
    );
    expect([archived.id, archived.outcome]).toEqual([state.currentId, 'abandoned']);
    expect(next.current.plan).toBe(fixturePlans.half205Hilly);
    expect(next.current.history).toEqual([]);
    expect(next.currentId).not.toBe(state.currentId);
    expect(next.lined).toBeUndefined();
    expect(next.next?.plan.request.kind).toBe('recovery');
  });

  it('replacing the fallback base archives it as completed', () => {
    const base = advance(chainOf(fixturePlans.benchmark), '2027-02-03', AT, 'km').state;
    const { state: next, archived } = replaceCurrent(
      base,
      fixturePlans.half205Hilly,
      nextId(),
      AT,
      'km',
    );
    expect(archived.outcome).toBe('completed');
    expect(next.fallback).toBe(false);
  });
});

describe('goal-race result', () => {
  it('a result on race day goes into the recovery and onto the archived race plan', () => {
    const state = setRaceResult(chainOf(fixturePlans.benchmark), raceResult, RACE_DATE, [], 'km');
    expect(state.raceResult).toEqual(raceResult);
    expect(state.next?.plan.request.fitness.results).toContainEqual(raceResult);

    const toRecovery = advance(state, '2027-01-25', AT, 'km');
    const recovery = toRecovery.state;
    expect(toRecovery.archived[0]?.raceResult).toEqual(raceResult);
    expect(recovery.raceResult).toEqual(raceResult);

    const toBase = advance(recovery, '2027-02-01', AT, 'km');
    const base = toBase.state;
    expect(toBase.archived[0]?.raceResult).toBeUndefined();
    expect(base.raceResult).toBeUndefined();
    expect(base.current.plan.request.fitness.results).toContainEqual(raceResult);
  });

  it('a result on race day reaches the plan lined up after the recovery once', () => {
    const state = setRaceResult(
      lineUp(chainOf(fixturePlans.benchmark), linedRequest(), LINE_UP_DAY, 'km'),
      raceResult,
      RACE_DATE,
      [],
      'km',
    );
    const recovery = advance(state, '2027-01-25', AT, 'km').state;
    const results = recovery.next?.plan.request.fitness.results ?? [];
    expect(results.filter((r) => r.date === RACE_DATE)).toEqual([raceResult]);
  });

  it('a race result after the switch updates the recovery and the base after it', () => {
    const marathon = fixturePlans.marathon315;
    const raceDay = '2027-04-18';
    const recovery = advance(chainOf(marathon), '2027-04-19', AT, 'km').state;
    expect(weekCount(recovery.current.plan)).toBeGreaterThan(1);
    const result: RaceResult = { distanceM: 42195, timeS: 11400, date: raceDay };
    const next = setRaceResult(recovery, result, '2027-04-19', [], 'km');
    expect(next.current.plan.request.fitness.results).toContainEqual(result);
    expect(next.current.history).toEqual(recovery.current.history);
    expect(next.next?.plan.request.fitness.results).toContainEqual(result);
  });

  it('a result with no recovery week left still reaches the base after it', () => {
    const recovery = advance(chainOf(fixturePlans.benchmark), '2027-01-25', AT, 'km').state;
    const next = setRaceResult(recovery, raceResult, '2027-01-27', [], 'km');
    expect(next.current).toBe(recovery.current);
    expect(next.next?.plan.request.fitness.results).toContainEqual(raceResult);
  });

  it('a result dated after the last recovery week still reaches the base after it', () => {
    const recovery = advance(chainOf(fixturePlans.benchmark), '2027-01-25', AT, 'km').state;
    const late: RaceResult = { ...raceResult, date: '2027-01-31' };
    const next = setRaceResult(recovery, late, '2027-01-25', [], 'km');
    expect(next.current).toBe(recovery.current);
    expect(next.next?.plan.request.fitness.results).toContainEqual(late);
  });

  it('rejects a race result on a plan that is not a race or its recovery', () => {
    expect(() =>
      setRaceResult(chainOf(fixturePlans.baseOpenEnded), raceResult, RACE_DATE, [], 'km'),
    ).toThrow(NoGoalRaceError);
  });

  it('a result with no recovery week left keeps the newest results in the base after it', () => {
    const req = fixturePlans.benchmark.request;
    const older: RaceResult = { distanceM: 5000, timeS: 1500, date: '2026-10-04' };
    const newer: RaceResult = { distanceM: 10000, timeS: 3120, date: '2026-11-15' };
    const race = generatePlan({ ...req, fitness: { ...req.fitness, results: [older, newer] } });
    const recovery = advance(chainOf(race), '2027-01-25', AT, 'km').state;
    const next = setRaceResult(recovery, raceResult, '2027-01-27', [], 'km');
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
    const next = withCurrent(
      state,
      recordChange(
        state.current,
        changed,
        { id: nextId(), note: { kind: 'days', from: '2026-12-14' } },
        AT,
      ),
      'km',
    );
    expect(next.current.plan).toBe(changed);
    expect(next.next?.plan.request.runner.runsPerWeek).toBe(3);
  });

  it('a repeated week moves the follower a week later, with an id from its new start', () => {
    const state = chainOf(fixturePlans.runWalkFirstTimer);
    const before = state.next;
    if (before === undefined) throw new Error('expected a follower');
    const repeated = repeatWeek(state.current.plan, 2).proposed;
    const next = withCurrent(
      state,
      recordChange(state.current, repeated, { id: nextId(), note: { kind: 'easeBackIn' } }, AT),
      'km',
    );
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
    const next = withCurrent(state, updatePlan(state.current, changed), 'km');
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

describe("the app's unit", () => {
  const nextUnit = (state: ChainState) => state.next?.plan.request.unit;

  it('a switch rebuilds the recovery after a plan by distance, which stays as it is', () => {
    const state = chainOf(fixturePlans.benchmark);
    const next = withCurrent(state, state.current, 'mi');
    expect(nextUnit(next)).toBe('mi');
    expect(next.current.plan).toBe(state.current.plan);
  });

  it('a lined-up plan stored in km is built in miles, and in km again after switching back', () => {
    const recovery = advance(chainOf(fixturePlans.benchmark), '2027-01-25', AT, 'km').state;
    const state = lineUp(recovery, linedRequest(), LINE_UP_DAY, 'km');
    const miles = withCurrent(state, state.current, 'mi');
    expect(miles.next?.lined).toBe(true);
    expect(nextUnit(miles)).toBe('mi');
    expect(miles.next?.plan.weeks).not.toEqual(state.next?.plan.weeks);
    expect(miles.lined).toBe(state.lined);

    const back = withCurrent(miles, miles.current, 'km');
    expect(back.next).toEqual(state.next);
    expect(back.next?.plan.request).not.toHaveProperty('unit');
    expect(back.lined).toBe(state.lined);
  });

  it('a switch keeps a run already logged in the follower', () => {
    const state = withNext(chainOf(fixturePlans.benchmark), loggedFollower());
    const next = withCurrent(state, state.current, 'mi');
    expect(nextUnit(next)).toBe('mi');
    const run = firstRun(loggedFollower());
    expect(logFor(next.next?.plan as Plan, run.id)).toMatchObject({
      sessionId: run.id,
      date: run.date,
      status: 'done',
    });
  });

  it('a plan by time takes the unit, also when a change from before the switch is undone', () => {
    const state = chainOf(fixturePlans.runWalkFirstTimer);
    const repeated = repeatWeek(state.current.plan, 2).proposed;
    const changed = withCurrent(
      state,
      recordChange(state.current, repeated, { id: nextId(), note: { kind: 'easeBackIn' } }, AT),
      'km',
    );
    const miles = withCurrent(changed, changed.current, 'mi');
    expect(miles.current.plan.request.unit).toBe('mi');
    expect(miles.current.plan.weeks).toEqual(repeated.weeks);
    expect(miles.current.history).toBe(changed.current.history);

    const [entry] = miles.current.history;
    if (entry === undefined) throw new Error('expected a history entry');
    const undone = undoTo(miles.current, entry.id, []);
    expect(undone.plan.request.unit).toBeUndefined();
    const stored = withCurrent(miles, undone, 'mi');
    expect(stored.current.plan.request.unit).toBe('mi');
    expect(stored.current.plan.weeks).toEqual(state.current.plan.weeks);
  });

  it('past the race day the recovery in miles becomes current, with a base in miles after it', () => {
    const state = chainOf(fixturePlans.benchmark, 'mi');
    const next = advance(state, '2027-01-25', AT, 'mi').state;
    expect(next.current.plan.request).toMatchObject({ kind: 'recovery', unit: 'mi' });
    expect(nextUnit(next)).toBe('mi');
  });

  it('the fresh base after 52 weeks is built in miles', () => {
    let base = fixturePlans.baseOpenEnded;
    while (weekCount(base) < 52) base = extendPlan(base).proposed;
    const after = addDays(lastDay(base), 1);
    const next = advance(chainOf(base), after, AT, 'mi').state;
    expect(next.current.plan.request).toMatchObject({
      kind: 'base',
      startDate: after,
      unit: 'mi',
    });
  });

  it('every other change to the chain builds the follower in miles', () => {
    const state = chainOf(fixturePlans.benchmark);
    const lined = lineUp(state, linedRequest(), LINE_UP_DAY, 'mi');
    expect(nextUnit(lined)).toBe('mi');
    expect(nextUnit(removeLined(lined, 'mi'))).toBe('mi');
    expect(nextUnit(setRaceResult(state, raceResult, RACE_DATE, [], 'mi'))).toBe('mi');
    expect(
      nextUnit(replaceCurrent(state, fixturePlans.half205Hilly, nextId(), AT, 'mi').state),
    ).toBe('mi');
  });
});
