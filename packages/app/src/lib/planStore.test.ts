import {
  changeDays,
  clearHotDay,
  followOn,
  generatePlan,
  countsForPaceCheck,
  diffPlans,
  easeOff,
  goAway,
  hotDay,
  logFor,
  logSession,
} from '@openrun/engine';
import type { IsoDate, Plan, Proposal, RaceResult, SessionLog } from '@openrun/engine';
import { afterEach, vi } from 'vitest';
import { fixturePlans, milesPlan, repeatedWeekPlan, withActivity, withTuneUp } from '../test/plans';
import {
  MAX_HISTORY,
  advance,
  applyProposal,
  newChainState,
  newPlanState,
  readChecked,
  rebuildNext,
  setRaceResult,
} from '@openrun/training';
import type { ArchivedPlan, ChainState, PlanState } from '@openrun/training';
import { LEGACY_KEY, PLAN_KEY, REJECTED_KEY, loadPlan, newId, saveChain } from './planStore';
import { addDays, findSession } from './dates';
import { FIXTURES } from './planSource';

const memoryStorage = (entries: Record<string, string> = {}) => {
  const data = new Map(Object.entries(entries));
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => {
      data.set(k, v);
      return true;
    },
    removeItem: (k: string) => void data.delete(k),
  };
};

const benchmark = fixturePlans.benchmark;
const marathon = fixturePlans.marathon315;
const NOW = new Date('2026-12-11T12:00:00Z');

const proposalTo = (from: Plan, proposed: Plan): Proposal => ({
  proposed,
  diff: diffPlans(from, proposed),
  warnings: [],
});

const withFirstSessions = (sessions: unknown[]) => {
  const [first, ...rest] = benchmark.weeks;
  return { ...benchmark, weeks: [{ ...first, sessions }, ...rest] };
};

const easyRun = (plan: Plan) => {
  for (const week of plan.weeks) {
    for (const s of week.sessions) if (s.kind === 'run' && !countsForPaceCheck(s)) return s;
  }
  throw new Error('no easy run');
};

const withRunLogged = (plan: Plan) => {
  const run = easyRun(plan);
  const logged = logSession(
    plan,
    { sessionId: run.id, date: run.date, status: 'done', where: 'outdoors' },
    run.date,
  );
  return { logged, id: run.id };
};

const done = (sessionId: string, date: IsoDate, effort?: number): SessionLog => ({
  sessionId,
  date,
  status: 'done',
  where: 'outdoors',
  ...(effort !== undefined && { effort }),
});

const chainOf = (state: PlanState): ChainState => ({
  ...newChainState(state.plan, newId(new Date())),
  current: state,
});

const stored = (value: unknown) => memoryStorage({ [PLAN_KEY]: JSON.stringify(value) });

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('loadPlan', () => {
  it('reports none when nothing is stored', () => {
    expect(loadPlan(memoryStorage())).toEqual({ status: 'none' });
  });

  it('loads a saved plan and its history', () => {
    const state = applyProposal(
      newPlanState(benchmark),
      proposalTo(benchmark, marathon),
      { id: 'x', note: { kind: 'easeBackIn' as const } },
      NOW.toISOString(),
    );
    const storage = memoryStorage();
    saveChain(storage, chainOf(state));
    expect(loadPlan(storage)).toEqual({
      status: 'ok',
      ...chainOf(state),
      currentId: expect.any(String),
    });
  });

  it('loads a plan with time off, both as the plan and as a history entry', () => {
    const away = goAway(
      benchmark,
      { start: '2026-12-21', end: '2026-12-27', running: 'none' },
      '2026-12-11',
    ).proposed;
    const eased = easeOff(away, { start: '2027-01-04', days: 5 }, '2026-12-11').proposed;
    expect(away.weeks.some((w) => w.adjustment === 'away')).toBe(true);
    expect(eased.weeks.some((w) => w.adjustment === 'easing')).toBe(true);
    const state = applyProposal(
      newPlanState(away),
      proposalTo(away, eased),
      { id: 'x', note: { kind: 'easeBackIn' as const } },
      NOW.toISOString(),
    );
    const storage = memoryStorage();
    saveChain(storage, chainOf(state));
    expect(loadPlan(storage)).toEqual({
      status: 'ok',
      ...chainOf(state),
      currentId: expect.any(String),
    });
  });

  it('loads a plan with changed running days, both as the plan and as a history entry', () => {
    const changed = changeDays(
      benchmark,
      {
        from: '2026-12-14',
        days: { availableDays: ['mon', 'wed', 'fri', 'sun'], longRunDay: 'sun', runsPerWeek: 3 },
      },
      '2026-12-11',
    ).proposed;
    expect(changed.adjustments).toHaveLength(1);
    const state = applyProposal(
      newPlanState(benchmark),
      proposalTo(benchmark, changed),
      { id: 'x', note: { kind: 'easeBackIn' as const } },
      NOW.toISOString(),
    );
    const storage = memoryStorage();
    saveChain(storage, chainOf(state));
    expect(loadPlan(storage)).toEqual({
      status: 'ok',
      ...chainOf(state),
      currentId: expect.any(String),
    });
    const undone = applyProposal(
      state,
      proposalTo(changed, benchmark),
      { id: 'y', note: { kind: 'easeBackIn' as const } },
      NOW.toISOString(),
    );
    saveChain(storage, chainOf(undone));
    expect(loadPlan(storage)).toEqual({
      status: 'ok',
      ...chainOf(undone),
      currentId: expect.any(String),
    });
  });

  it('migrates a legacy request once: writes openrun.plan with empty history and removes openrun.request', () => {
    const request = FIXTURES.find((f) => f.id === 'benchmark')?.request;
    const storage = memoryStorage({ [LEGACY_KEY]: JSON.stringify(request) });
    const loaded = loadPlan(storage);
    expect(loaded).toEqual({
      status: 'ok',
      current: { plan: benchmark, history: [] },
      currentId: expect.any(String),
      fallback: false,
      goalDismissed: false,
    });
    expect(storage.data.has(LEGACY_KEY)).toBe(false);
    expect(JSON.parse(storage.data.get(PLAN_KEY) ?? 'null')).toMatchObject({
      version: 2,
      plan: benchmark,
      history: [],
    });
  });

  it('keeps the legacy request when the migrated plan cannot be saved', () => {
    const request = FIXTURES.find((f) => f.id === 'benchmark')?.request;
    const storage = {
      ...memoryStorage({ [LEGACY_KEY]: JSON.stringify(request) }),
      setItem: () => false,
    };
    const loaded = loadPlan(storage);
    expect(loaded.status === 'ok' && loaded.current).toEqual({ plan: benchmark, history: [] });
    expect(storage.data.has(LEGACY_KEY)).toBe(true);
  });

  it('keeps a copy of a stored plan it cannot read, replacing an older copy', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const storage = memoryStorage({ [PLAN_KEY]: '{', [REJECTED_KEY]: 'older' });
    expect(loadPlan(storage).status).toBe('invalid');
    expect(storage.data.get(REJECTED_KEY)).toBe('{');
    expect(storage.data.get(PLAN_KEY)).toBe('{');
  });

  it('a legacy request that no longer generates is invalid and keeps nothing', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const storage = memoryStorage({ [LEGACY_KEY]: '{"kind":"race"}' });
    expect(loadPlan(storage).status).toBe('invalid');
    expect(storage.data.size).toBe(0);
    expect(warn).toHaveBeenCalledOnce();
  });

  it.each([
    ['bad JSON', null],
    ['wrong version', { version: 3, plan: benchmark, history: [] }],
    ['history not an array', { version: 1, plan: benchmark, history: {} }],
    ['plan not an object', { version: 1, plan: null, history: [] }],
    ['plan without weeks', { version: 1, plan: { ...benchmark, weeks: undefined }, history: [] }],
    [
      'a plan whose request is empty',
      { version: 1, plan: { ...benchmark, request: {} }, history: [] },
    ],
    [
      'a plan whose request has no runner',
      {
        version: 1,
        plan: { ...benchmark, request: { ...benchmark.request, runner: undefined } },
        history: [],
      },
    ],
    [
      'a session that is not an object',
      { version: 1, plan: withFirstSessions([null]), history: [] },
    ],
    [
      'a session without an id',
      { version: 1, plan: withFirstSessions([{ date: '2026-12-01', kind: 'easy' }]), history: [] },
    ],
    ['not an object', 'x'],
  ])('stored JSON that is not a plan state is invalid (%s)', (_case, value) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const storage = value === null ? memoryStorage({ [PLAN_KEY]: '{' }) : stored(value);
    const loaded = loadPlan(storage);
    expect(loaded.status).toBe('invalid');
    expect(loaded.status === 'invalid' && loaded.request).toBeUndefined();
    expect(warn).toHaveBeenCalledOnce();
  });

  it('drops history entries that are malformed or whose plan fails the checks, keeping the rest', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const [first, ...rest] = benchmark.weeks;
    if (first === undefined) throw new Error('no weeks');
    const broken: Plan = { ...benchmark, weeks: [{ ...first, index: 99 }, ...rest] };
    const entry = (id: string, before: unknown) => ({
      id,
      note: { kind: 'easeBackIn' as const },
      appliedAt: NOW.toISOString(),
      before,
    });
    const loaded = loadPlan(
      stored({
        version: 1,
        plan: marathon,
        history: [
          entry('a', benchmark),
          entry('b', broken),
          { id: 1 },
          entry('c', { ...benchmark, request: {} }),
          entry('d', marathon),
        ],
      }),
    );
    expect(loaded.status === 'ok' && loaded.current.history.map((e) => e.id)).toEqual(['a', 'd']);
    expect(warn).toHaveBeenCalledOnce();
    expect(warn.mock.calls[0]?.[0]).toMatch(/3 /);
  });

  it.each([
    ['a null profile', { ...benchmark, profile: null }],
    ['a null phase', { ...benchmark, phases: [null, ...benchmark.phases] }],
  ])('a stored plan with %s is invalid, not an error', (_case, plan) => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(loadPlan(stored({ version: 1, plan, history: [] })).status).toBe('invalid');
  });

  it('drops a history entry whose time is not a date', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const entry = (id: string, appliedAt: string) => ({
      id,
      note: { kind: 'easeBackIn' as const },
      appliedAt,
      before: benchmark,
    });
    const loaded = loadPlan(
      stored({
        version: 1,
        plan: marathon,
        history: [entry('a', 'soon'), entry('b', NOW.toISOString())],
      }),
    );
    expect(loaded.status === 'ok' && loaded.current.history.map((e) => e.id)).toEqual(['b']);
  });

  it('a stored plan with a tune-up loads, as plan and as a History before', () => {
    const tuned = withTuneUp(benchmark, { date: '2026-12-19', distanceM: 5000, name: 'Parkrun' });
    const entry = {
      id: 'a',
      note: { kind: 'easeBackIn' as const },
      appliedAt: NOW.toISOString(),
      before: tuned,
    };
    const loaded = loadPlan(stored({ version: 1, plan: tuned, history: [entry] }));
    expect(loaded.status).toBe('ok');
    expect(loaded.status === 'ok' && loaded.current.plan).toEqual(tuned);
    expect(loaded.status === 'ok' && loaded.current.history.map((e) => e.id)).toEqual(['a']);
  });

  it('a stored plan with an activity without an effort loads, as plan and as a History before', () => {
    const hiking = withActivity(benchmark, { date: '2026-12-19', type: 'hike', minutes: 180 });
    const entry = {
      id: 'a',
      note: { kind: 'easeBackIn' as const },
      appliedAt: NOW.toISOString(),
      before: hiking,
    };
    const loaded = loadPlan(stored({ version: 1, plan: hiking, history: [entry] }));
    expect(loaded.status).toBe('ok');
    expect(loaded.status === 'ok' && loaded.current.plan).toEqual(hiking);
    expect(loaded.status === 'ok' && loaded.current.history.map((e) => e.id)).toEqual(['a']);
    expect(readChecked(JSON.parse(JSON.stringify(hiking)))).toMatchObject({ ok: true });
  });

  it('a stored plan with an activity whose effort is not 1 to 5 is invalid', () => {
    const hiking = withActivity(benchmark, {
      date: '2026-12-19',
      type: 'hike',
      minutes: 180,
      effort: 5,
    });
    const broken = JSON.parse(
      JSON.stringify(hiking).replace('"effort":5,"why"', '"effort":7,"why"'),
    );
    expect(loadPlan(stored({ version: 1, plan: broken, history: [] })).status).toBe('invalid');
  });

  it('keeps at most 20 history entries on load, newest first', () => {
    const history = Array.from({ length: MAX_HISTORY + 2 }, (_, i) => ({
      id: `e${i}`,
      note: { kind: 'easeBackIn' as const },
      appliedAt: NOW.toISOString(),
      before: benchmark,
    }));
    const loaded = loadPlan(stored({ version: 1, plan: benchmark, history }));
    expect(loaded.status === 'ok' && loaded.current.history.map((e) => e.id)).toEqual(
      history.slice(0, MAX_HISTORY).map((e) => e.id),
    );
  });

  it('a stored plan whose strength lacks a focus is invalid and carries no request', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const strength = Object.fromEntries(
      Object.entries(benchmark.request.strength).filter(([k]) => k !== 'focus'),
    );
    const plan = { ...benchmark, request: { ...benchmark.request, strength } };
    const loaded = loadPlan(stored({ version: 1, plan, history: [] }));
    expect(loaded.status).toBe('invalid');
    expect(loaded.status === 'invalid' && loaded.request).toBeUndefined();
  });

  it('a stored plan with a strength session of an unsupported length is invalid', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const weeks = benchmark.weeks.map((w) => ({
      ...w,
      sessions: w.sessions.map((s) => (s.kind === 'strength' ? { ...s, minutes: 40 } : s)),
    }));
    const plan = { ...benchmark, weeks };
    const loaded = loadPlan(stored({ version: 1, plan, history: [] }));
    expect(loaded.status).toBe('invalid');
  });

  it('a stored plan that fails the engine checks is invalid and carries its request', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const [first, ...rest] = benchmark.weeks;
    if (first === undefined) throw new Error('no weeks');
    const broken: Plan = { ...benchmark, weeks: [{ ...first, index: 99 }, ...rest] };
    const loaded = loadPlan(stored({ version: 1, plan: broken, history: [] }));
    expect(loaded.status).toBe('invalid');
    expect(loaded.status === 'invalid' && loaded.request).toEqual(benchmark.request);
  });
});

describe('a stored log', () => {
  it('a stored plan without a log loads', () => {
    expect(loadPlan(stored({ version: 1, plan: benchmark, history: [] })).status).toBe('ok');
  });

  it('a stored plan with a log entry for a missing session loads without that entry, with a warning', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { logged, id } = withRunLogged(benchmark);
    const run = easyRun(benchmark);
    const bad = { sessionId: 'nope', date: run.date, status: 'done', where: 'outdoors' };
    const broken = { ...logged, log: [...(logged.log ?? []), bad] };
    const storage = stored({ version: 1, plan: broken, history: [] });
    const loaded = loadPlan(storage);
    expect(loaded.status === 'ok' && loaded.current.plan).toEqual(logged);
    expect(loaded.status === 'ok' && logFor(loaded.current.plan, id)).toBeDefined();
    expect(storage.getItem(REJECTED_KEY)).toBeNull();
    expect(warn).toHaveBeenCalledOnce();
    expect(warn.mock.calls[0]?.[0]).toBe('Dropped 1 unreadable log entries');
  });

  it('a history entry with an unreadable log entry is kept without that entry', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const before = { ...benchmark, log: 'not a log' };
    const entry = {
      id: 'a',
      note: { kind: 'easeBackIn' as const },
      appliedAt: NOW.toISOString(),
      before,
    };
    const loaded = loadPlan(stored({ version: 1, plan: benchmark, history: [entry] }));
    expect(loaded.status === 'ok' && loaded.current.history).toEqual([
      { ...entry, before: benchmark },
    ]);
    expect(warn).toHaveBeenCalledOnce();
    expect(warn.mock.calls[0]?.[0]).toBe('Dropped 1 unreadable log entries');
  });
});

describe('saveChain', () => {
  it('reports whether the plan was saved', () => {
    const state = newChainState(benchmark, newId(new Date()));
    expect(saveChain(memoryStorage(), state)).toBe(true);
    expect(saveChain({ setItem: () => false }, state)).toBe(false);
  });
});

describe('a stored chain', () => {
  const raceResult: RaceResult = { distanceM: 10000, timeS: 3000, date: '2027-01-24' };
  const follower = generatePlan(followOn(benchmark, { raceResult }));
  const lined = { ...follower.request, startDate: '2027-03-01' };

  const recovery = generatePlan(followOn(benchmark));
  const base = fixturePlans.baseOpenEnded;
  const roundTrip = (chain: ChainState) => {
    const storage = memoryStorage();
    saveChain(storage, chain);
    return loadPlan(storage);
  };

  const raced = setRaceResult(
    newChainState(benchmark, newId(new Date())),
    raceResult,
    '2027-01-24',
    [],
    'km',
  );
  const tunedUp = withTuneUp(benchmark, { date: '2026-12-19', distanceM: 5000, name: 'Parkrun' });
  const starts: [string, ChainState][] = [
    ...Object.entries(fixturePlans).map(([name, plan]): [string, ChainState] => [
      name,
      newChainState(plan, newId(new Date())),
    ]),
    ['miles', newChainState(milesPlan(), newId(new Date()))],
    ['repeated week', newChainState(repeatedWeekPlan(), newId(new Date()))],
    ['tune-up', newChainState(tunedUp, newId(new Date()))],
    ['race result', raced],
    ['race result and lined-up plan', { ...raced, lined }],
  ];

  it.each(starts)('every plan stays readable as the chain moves on: %s', (_, start) => {
    const now = new Date(2027, 0, 1);
    const past: ArchivedPlan[] = [];
    let chain = rebuildNext(start, 'km');
    for (let day = chain.current.plan.request.startDate; day < '2028-12-31';) {
      const step = advance(chain, day, now.toISOString(), 'km');
      past.push(...step.archived);
      chain = step.state;
      expect(roundTrip(chain)).toEqual({ status: 'ok', ...chain });
      day = addDays(day, 28);
    }
    expect(past.length).toBeGreaterThan(0);
    for (const { plan } of past) expect(readChecked(plan)).toMatchObject({ ok: true, plan });
  });

  it('a chain round-trips with its follower, lined-up request and race result', () => {
    const chain: ChainState = {
      ...newChainState(benchmark, newId(new Date())),
      goalDismissed: true,
      next: { plan: follower, lined: true, id: 'b' },
      lined,
      raceResult,
    };
    expect(roundTrip(chain)).toEqual({ status: 'ok', ...chain });
  });

  it('a recovery round-trips with the race plan id and result, a fallback base with its flag and reason', () => {
    const during: ChainState = {
      ...newChainState(recovery, newId(new Date())),
      raceResult,
      raceId: 'r',
    };
    expect(roundTrip(during)).toEqual({ status: 'ok', ...during });
    const fallback: ChainState = {
      ...newChainState(base, newId(new Date())),
      fallback: true,
      nextError: { code: 'plan-too-short', params: { minimum: 4, available: 1 } },
    };
    expect(roundTrip(fallback)).toEqual({ status: 'ok', ...fallback });
    const unextended: ChainState = {
      ...newChainState(base, newId(new Date())),
      extendError: { code: 'general' },
    };
    expect(roundTrip(unextended)).toEqual({ status: 'ok', ...unextended });
  });

  it('a stored reason this version does not know reads as general', () => {
    const storage = memoryStorage();
    const chain = { ...newChainState(base, newId(new Date())), fallback: true };
    for (const stored of ['later', { code: 'too-windy' }, { code: 'plan-too-short' }]) {
      const doc = { ...chain, nextError: stored, extendError: stored };
      saveChain(storage, doc as unknown as ChainState);
      expect(loadPlan(storage)).toMatchObject({
        nextError: { code: 'general' },
        extendError: { code: 'general' },
      });
    }
  });

  it('only an open-ended base is kept as the fallback', () => {
    const loaded = roundTrip({ ...newChainState(benchmark, newId(new Date())), fallback: true });
    expect(loaded.status === 'ok' && loaded.fallback).toBe(false);
  });

  it('a race plan id is kept only while a recovery is current', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const loaded = roundTrip({ ...newChainState(benchmark, newId(new Date())), raceId: 'r' });
    expect(loaded.status === 'ok' && loaded).not.toHaveProperty('raceId');
  });

  it('a race result is kept only on a race plan or its recovery', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const loaded = roundTrip({ ...newChainState(base, newId(new Date())), raceResult });
    expect(loaded.status === 'ok' && loaded).not.toHaveProperty('raceResult');
  });

  it('a follower read back clears the reason it could not be built', () => {
    const loaded = roundTrip({
      ...newChainState(benchmark, newId(new Date())),
      next: { plan: recovery, lined: false, id: 'b' },
      nextError: { code: 'plan-too-short', params: { minimum: 4, available: 1 } },
    });
    expect(loaded.status === 'ok' && loaded.next?.id).toBe('b');
    expect(loaded.status === 'ok' && loaded).not.toHaveProperty('nextError');
  });

  it('a follower with the id of the current plan is dropped', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const chain = newChainState(benchmark, newId(new Date()));
    const loaded = roundTrip({
      ...chain,
      next: { plan: recovery, lined: false, id: chain.currentId },
    });
    expect(loaded.status === 'ok' && loaded).not.toHaveProperty('next');
  });

  it('a race plan archive id that is not a string is dropped', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const doc = {
      version: 2,
      plan: benchmark,
      history: [],
      currentId: 'a',
      fallback: false,
      goalDismissed: false,
      raceId: 7,
    };
    const loaded = loadPlan(stored(doc));
    expect(loaded.status === 'ok' && loaded.raceId).toBeUndefined();
    expect(warn).toHaveBeenCalledWith('Dropping the saved race plan id: not a race plan id');
  });

  it('a version-1 plan loads as a chain with no follower', () => {
    const loaded = loadPlan(stored({ version: 1, plan: benchmark, history: [] }));
    expect(loaded).toEqual({
      status: 'ok',
      current: { plan: benchmark, history: [] },
      currentId: expect.any(String),
      fallback: false,
      goalDismissed: false,
    });
  });

  it('an unreadable follower is dropped and the current plan still loads', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const doc = {
      version: 2,
      plan: benchmark,
      history: [],
      currentId: 'a',
      fallback: false,
      goalDismissed: false,
      next: { plan: { ...follower, weeks: 'nope' }, lined: false, id: 'b' },
    };
    const loaded = loadPlan(stored(doc));
    expect(loaded.status).toBe('ok');
    expect(loaded.status === 'ok' && loaded.next).toBeUndefined();
  });

  it('a follower with an unreadable log entry is kept without it, with a warning', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const run = easyRun(follower);
    const bad = { sessionId: 'nope', date: run.date, status: 'done', where: 'outdoors' };
    const doc = {
      version: 2,
      plan: benchmark,
      history: [],
      currentId: 'a',
      fallback: false,
      goalDismissed: false,
      next: { plan: { ...follower, log: [bad] }, lined: false, id: 'b' },
    };
    const loaded = loadPlan(stored(doc));
    expect(loaded.status === 'ok' && loaded.next?.plan).toEqual(follower);
    expect(warn.mock.calls.map((c) => c[0])).toEqual(['Dropped 1 unreadable log entries']);
  });

  it('a follower without an id is dropped', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const doc = {
      version: 2,
      plan: benchmark,
      history: [],
      currentId: 'a',
      fallback: false,
      goalDismissed: false,
      next: { plan: follower, lined: false },
    };
    const loaded = loadPlan(stored(doc));
    expect(loaded.status).toBe('ok');
    expect(loaded.status === 'ok' && loaded.next).toBeUndefined();
  });

  it('a follower that overlaps the current plan is dropped', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const chain = {
      ...newChainState(benchmark, newId(new Date())),
      next: { plan: benchmark, lined: false, id: 'b' },
    };
    const storage = memoryStorage();
    saveChain(storage, chain);
    const loaded = loadPlan(storage);
    expect(loaded.status).toBe('ok');
    expect(loaded.status === 'ok' && loaded.next).toBeUndefined();
    expect(warn).toHaveBeenCalledOnce();
  });

  it('a lined-up request that is not valid is dropped', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const chain = {
      ...newChainState(benchmark, newId(new Date())),
      lined: { ...lined, startDate: '2027-13-01' },
    };
    const storage = memoryStorage();
    saveChain(storage, chain);
    const loaded = loadPlan(storage);
    expect(loaded.status === 'ok' && loaded.lined).toBeUndefined();
    expect(loaded.status === 'ok' && loaded.linedDropped).toEqual({
      code: 'bad-date',
      params: { date: 'planStart', why: 'calendar' },
    });
  });
});

describe('efforts of a plan from outside', () => {
  const EVIL = '0,url(https://evil.example/x)';
  type Parts = Record<string, unknown> & { target: { effort: unknown } };
  type Json = {
    kind: string;
    effort: unknown;
    warmup?: Parts;
    cooldown?: Parts;
    blocks: { steps: Parts[] }[];
  };
  const tuned = withTuneUp(benchmark, { date: '2026-12-19', distanceM: 5000, name: 'Parkrun' });

  // A copy of the plan with one effort changed
  const withEffort = (where: (s: Json) => { effort: unknown } | undefined, effort: unknown) => {
    const plan = structuredClone(tuned);
    const spot = (plan.weeks.flatMap((w) => w.sessions) as unknown as Json[])
      .map(where)
      .find((at) => at !== undefined);
    if (!spot) throw new Error('no such effort');
    spot.effort = effort;
    return plan;
  };
  const ofRun = (s: Json) => (s.kind === 'run' ? s : undefined);
  const places: [string, (s: Json) => { effort: unknown } | undefined][] = [
    ['a run', ofRun],
    ['a race', (s) => (s.kind === 'race' ? s : undefined)],
    ['a tune-up', (s) => (s.kind === 'tuneUp' ? s : undefined)],
    ['a warm-up', (s) => s.warmup?.target],
    ['a step of a block', (s) => s.blocks?.[0]?.steps.at(-1)?.target],
    ['a cool-down', (s) => s.cooldown?.target],
  ];

  const everyPlan: [string, Plan][] = [
    ...Object.entries(fixturePlans),
    ['with a tune-up', tuned],
    ['in miles', milesPlan()],
    ['with a repeated week', repeatedWeekPlan()],
    ['a recovery', generatePlan(followOn(benchmark))],
    [
      'with days off and an easy week',
      easeOff(
        goAway(benchmark, { start: '2026-12-21', end: '2026-12-27', running: 'easy' }, '2026-12-11')
          .proposed,
        { start: '2027-01-04', days: 5 },
        '2026-12-11',
      ).proposed,
    ],
  ];
  it.each(everyPlan)('reads the plan the engine makes: %s', (_, plan) => {
    expect(readChecked(plan)).toEqual({ ok: true, plan, dropped: 0 });
  });

  it('puts a run back at sea level when its log entry, eased under a cleared hot day, is dropped', () => {
    const run = easyRun(benchmark);
    const today = easyRun(benchmark).date;
    const hot = hotDay(benchmark, { date: run.date, celsius: 33 }, today).proposed;
    const logged = logSession(hot, done(run.id, run.date), run.date);
    const cleared = clearHotDay(logged, run.date, today).proposed;
    const corrupt = {
      ...cleared,
      log: [{ ...done(run.id, run.date), status: 'bogus' }],
    } as unknown as Plan;
    const read = readChecked(corrupt);
    expect(read).toMatchObject({ ok: true, dropped: 1 });
    const back = read.ok ? findSession(read.plan, run.id) : undefined;
    expect(back).toMatchObject({ id: run.id });
    expect(back).not.toHaveProperty('baseSteps');
    expect(back?.why.some((r) => r.code === 'HOT_DAY')).toBe(false);
  });

  it.each(places)('refuses a plan with a crafted effort on %s', (_, where) => {
    expect(readChecked(withEffort(where, 0)).ok).toBe(false);
    const read = readChecked(withEffort(where, EVIL));
    expect(read.ok).toBe(false);
    // The reason is logged, so it never quotes the file
    expect(JSON.stringify(read.ok ? '' : [read.message, read.where])).not.toContain('evil');
  });

  it.each([0, 6, 2.5, '2', null, undefined, [2]])('refuses the effort %j', (effort) => {
    expect(readChecked(withEffort(ofRun, effort)).ok).toBe(false);
  });

  it('refuses it as the current plan, and drops it as the next one and from the history', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const bad = withEffort(ofRun, EVIL);
    const load = (change: Record<string, unknown>) =>
      loadPlan(
        stored({
          version: 2,
          ...newChainState(tuned, newId(new Date())),
          plan: tuned,
          history: [],
          ...change,
        }),
      );
    expect(load({})).toMatchObject({ status: 'ok' });
    const invalid = load({ plan: bad });
    expect(invalid).toMatchObject({ status: 'invalid', request: tuned.request });

    const recovery = generatePlan(followOn(tuned));
    const next = (plan: unknown) => ({ plan, lined: false, id: 'next-1' });
    expect(load({ next: next(recovery) })).toHaveProperty('next');
    const badNext = structuredClone(recovery) as unknown as {
      weeks: { sessions: { kind: string; effort: unknown }[] }[];
    };
    const run = badNext.weeks.flatMap((w) => w.sessions).find((s) => s.kind === 'run');
    if (!run) throw new Error('no run');
    run.effort = EVIL;
    const dropped = load({ next: next(badNext) });
    expect(dropped.status).toBe('ok');
    expect(dropped).not.toHaveProperty('next');

    const entry = (id: string, before: unknown) => ({
      id,
      note: { kind: 'easeBackIn' as const },
      appliedAt: NOW.toISOString(),
      before,
    });
    const kept = load({ history: [entry('a', bad), entry('b', benchmark)] });
    expect(kept.status === 'ok' && kept.current.history.map((e) => e.id)).toEqual(['b']);
  });
});

describe('newId', () => {
  it('works without crypto.randomUUID, as on a plain-HTTP address, and gives each call its own id', () => {
    vi.stubGlobal('crypto', {});
    const a = newId(NOW);
    expect(a).toEqual(expect.any(String));
    expect(newId(NOW)).not.toBe(a);
  });
});
