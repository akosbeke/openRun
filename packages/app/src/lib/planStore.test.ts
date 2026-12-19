import {
  activitySuggestion,
  changeDays,
  easeForActivity,
  shortenForActivity,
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
  moveSession,
} from '@openrun/engine';
import type { IsoDate, Plan, Proposal, RaceResult, SessionLog } from '@openrun/engine';
import { afterEach, vi } from 'vitest';
import { fixturePlans, milesPlan, repeatedWeekPlan, withActivity, withTuneUp } from '../test/plans';
import type { ArchivedPlan } from './archiveStore';
import { advance, rebuildNext, setRaceResult } from './chain';
import {
  LEGACY_KEY,
  MAX_HISTORY,
  PLAN_KEY,
  REJECTED_KEY,
  applyProposal,
  loadPlan,
  newChainState,
  newPlanState,
  readChecked,
  recordChange,
  saveChain,
  undoTo,
  updatePlan,
} from './planStore';
import type { ChainState, PlanState } from './planStore';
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

// An easy run moved to another day of its week and logged there, as the import does
const withRunMovedAndLogged = (plan: Plan) => {
  const run = easyRun(plan);
  const taken = new Set(plan.weeks.flatMap((w) => w.sessions.map((s) => s.date)));
  const free = [1, 2, 3, 4, 5, 6]
    .map((n) => new Date(Date.parse(`${run.date}T00:00:00Z`) + n * 86_400_000))
    .map((d) => d.toISOString().slice(0, 10) as IsoDate)
    .find((d) => !taken.has(d));
  if (free === undefined) throw new Error('no free day');
  const moved = moveSession(plan, run.id, free).proposed;
  const newRun = moved.weeks
    .flatMap((w) => w.sessions)
    .find((s) => s.kind === 'run' && s.date === free);
  if (newRun === undefined) throw new Error('moved run not found');
  const logged = logSession(moved, done(newRun.id, free), free);
  return { logged, originalId: run.id, plannedDate: run.date };
};

// An easy run moved onto the day of another unlogged run and logged there, as the import does;
// the other run swaps back to the easy run's day and takes its id
const withRunSwappedAndLogged = (plan: Plan) => {
  const run = easyRun(plan);
  const week = plan.weeks.find((w) => w.sessions.some((s) => s.id === run.id));
  const other = week?.sessions.find((s) => s.kind === 'run' && s.date !== run.date);
  if (other === undefined) throw new Error('no other run in the week');
  const swapped = moveSession(plan, run.id, other.date).proposed;
  const sessions = swapped.weeks.flatMap((w) => w.sessions);
  const movedRun = sessions.find((s) => s.kind === 'run' && s.movedFrom === run.date);
  if (movedRun === undefined || movedRun.date !== other.date) throw new Error('not swapped');
  if (!sessions.some((s) => s.id === run.id && s.kind === 'run' && s.movedFrom === other.date)) {
    throw new Error('the other run did not swap back');
  }
  const logged = logSession(swapped, done(movedRun.id, other.date), other.date);
  return { swapped, logged, run, other, movedId: movedRun.id };
};

const chainOf = (state: PlanState): ChainState => ({
  ...newChainState(state.plan),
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
    const state = applyProposal(newPlanState(benchmark), proposalTo(benchmark, marathon), 'x', NOW);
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
    const state = applyProposal(newPlanState(away), proposalTo(away, eased), 'x', NOW);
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
    const state = applyProposal(newPlanState(benchmark), proposalTo(benchmark, changed), 'x', NOW);
    const storage = memoryStorage();
    saveChain(storage, chainOf(state));
    expect(loadPlan(storage)).toEqual({
      status: 'ok',
      ...chainOf(state),
      currentId: expect.any(String),
    });
    const undone = applyProposal(state, proposalTo(changed, benchmark), 'y', NOW);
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
      label: id,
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
      label: id,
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
    const entry = { id: 'a', label: 'a', appliedAt: NOW.toISOString(), before: tuned };
    const loaded = loadPlan(stored({ version: 1, plan: tuned, history: [entry] }));
    expect(loaded.status).toBe('ok');
    expect(loaded.status === 'ok' && loaded.current.plan).toEqual(tuned);
    expect(loaded.status === 'ok' && loaded.current.history.map((e) => e.id)).toEqual(['a']);
  });

  it('a stored plan with an activity without an effort loads, as plan and as a History before', () => {
    const hiking = withActivity(benchmark, { date: '2026-12-19', type: 'hike', minutes: 180 });
    const entry = { id: 'a', label: 'a', appliedAt: NOW.toISOString(), before: hiking };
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
      label: `change ${i}`,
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
    const entry = { id: 'a', label: 'a', appliedAt: NOW.toISOString(), before };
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
    const state = newChainState(benchmark);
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

  const raced = setRaceResult(newChainState(benchmark), raceResult, '2027-01-24', [], 'km');
  const tunedUp = withTuneUp(benchmark, { date: '2026-12-19', distanceM: 5000, name: 'Parkrun' });
  const starts: [string, ChainState][] = [
    ...Object.entries(fixturePlans).map(([name, plan]): [string, ChainState] => [
      name,
      newChainState(plan),
    ]),
    ['miles', newChainState(milesPlan())],
    ['repeated week', newChainState(repeatedWeekPlan())],
    ['tune-up', newChainState(tunedUp)],
    ['race result', raced],
    ['race result and lined-up plan', { ...raced, lined }],
  ];

  it.each(starts)('every plan stays readable as the chain moves on: %s', (_, start) => {
    const now = new Date(2027, 0, 1);
    const past: ArchivedPlan[] = [];
    const archive = (entry: ArchivedPlan) => past.push(entry) > 0;
    let chain = rebuildNext(start, 'km');
    for (let day = chain.current.plan.request.startDate; day < '2028-12-31';) {
      chain = advance(chain, day, archive, now, 'km');
      expect(roundTrip(chain)).toEqual({ status: 'ok', ...chain });
      day = addDays(day, 28);
    }
    expect(past.length).toBeGreaterThan(0);
    for (const { plan } of past) expect(readChecked(plan)).toMatchObject({ ok: true, plan });
  });

  it('a chain round-trips with its follower, lined-up request and race result', () => {
    const chain: ChainState = {
      ...newChainState(benchmark),
      goalDismissed: true,
      next: { plan: follower, lined: true, id: 'b' },
      lined,
      raceResult,
    };
    expect(roundTrip(chain)).toEqual({ status: 'ok', ...chain });
  });

  it('a recovery round-trips with the race plan id and result, a fallback base with its flag and reason', () => {
    const during: ChainState = { ...newChainState(recovery), raceResult, raceId: 'r' };
    expect(roundTrip(during)).toEqual({ status: 'ok', ...during });
    const fallback: ChainState = { ...newChainState(base), fallback: true, nextError: 'later' };
    expect(roundTrip(fallback)).toEqual({ status: 'ok', ...fallback });
    const unextended: ChainState = { ...newChainState(base), extendError: 'long run share' };
    expect(roundTrip(unextended)).toEqual({ status: 'ok', ...unextended });
  });

  it('only an open-ended base is kept as the fallback', () => {
    const loaded = roundTrip({ ...newChainState(benchmark), fallback: true });
    expect(loaded.status === 'ok' && loaded.fallback).toBe(false);
  });

  it('a race plan id is kept only while a recovery is current', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const loaded = roundTrip({ ...newChainState(benchmark), raceId: 'r' });
    expect(loaded.status === 'ok' && loaded).not.toHaveProperty('raceId');
  });

  it('a race result is kept only on a race plan or its recovery', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const loaded = roundTrip({ ...newChainState(base), raceResult });
    expect(loaded.status === 'ok' && loaded).not.toHaveProperty('raceResult');
  });

  it('a follower read back clears the reason it could not be built', () => {
    const loaded = roundTrip({
      ...newChainState(benchmark),
      next: { plan: recovery, lined: false, id: 'b' },
      nextError: 'stale',
    });
    expect(loaded.status === 'ok' && loaded.next?.id).toBe('b');
    expect(loaded.status === 'ok' && loaded).not.toHaveProperty('nextError');
  });

  it('a follower with the id of the current plan is dropped', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const chain = newChainState(benchmark);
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
    const chain = { ...newChainState(benchmark), next: { plan: benchmark, lined: false, id: 'b' } };
    const storage = memoryStorage();
    saveChain(storage, chain);
    const loaded = loadPlan(storage);
    expect(loaded.status).toBe('ok');
    expect(loaded.status === 'ok' && loaded.next).toBeUndefined();
    expect(warn).toHaveBeenCalledOnce();
  });

  it('a lined-up request that is not valid is dropped', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const chain = { ...newChainState(benchmark), lined: { ...lined, startDate: '2027-13-01' } };
    const storage = memoryStorage();
    saveChain(storage, chain);
    const loaded = loadPlan(storage);
    expect(loaded.status === 'ok' && loaded.lined).toBeUndefined();
    expect(loaded.status === 'ok' && loaded.linedDropped).toBe(
      'Start date not a real calendar date.',
    );
  });
});

describe('applyProposal', () => {
  it('applying records the plan before the change, newest first', () => {
    const once = applyProposal(
      newPlanState(benchmark),
      proposalTo(benchmark, marathon),
      'first',
      NOW,
    );
    const twice = applyProposal(once, proposalTo(marathon, benchmark), 'second', NOW);
    expect(twice.plan).toEqual(benchmark);
    expect(twice.history.map((e) => e.label)).toEqual(['second', 'first']);
    expect(twice.history.map((e) => e.before)).toEqual([marathon, benchmark]);
    expect(twice.history[0]?.appliedAt).toBe(NOW.toISOString());
    expect(new Set(twice.history.map((e) => e.id)).size).toBe(2);
  });

  it('works without crypto.randomUUID, as on a plain-HTTP address, and gives each apply its own id', () => {
    vi.stubGlobal('crypto', {});
    const once = applyProposal(newPlanState(benchmark), proposalTo(benchmark, marathon), 'a', NOW);
    const twice = applyProposal(once, proposalTo(marathon, benchmark), 'b', NOW);
    const [b, a] = twice.history;
    expect(a?.id).toEqual(expect.any(String));
    expect(b?.id).not.toBe(a?.id);
  });

  it('history keeps at most 20 entries, dropping the oldest', () => {
    let state: PlanState = newPlanState(benchmark);
    for (let i = 1; i <= MAX_HISTORY + 1; i++) {
      state = applyProposal(state, proposalTo(state.plan, benchmark), `change ${i}`, NOW);
    }
    expect(MAX_HISTORY).toBe(20);
    expect(state.history).toHaveLength(20);
    expect(state.history[0]?.label).toBe('change 21');
    expect(state.history.at(-1)?.label).toBe('change 2');
  });
});

describe('applyProposal and the log', () => {
  it('confirming a proposal keeps the current log', () => {
    const { logged, id } = withRunLogged(benchmark);
    const state = applyProposal(newPlanState(logged), proposalTo(logged, benchmark), 'x', NOW);
    expect(logFor(state.plan, id)).toBeDefined();
  });
});

describe('applyProposal and the activity card', () => {
  const hike = {
    id: 'a-hike',
    source: { bundleId: 'com.apple.health', app: 'Health' },
    start: '2026-12-06T08:00:00Z',
    end: '2026-12-06T11:00:00Z',
    date: '2026-12-06',
    type: 'hike',
    durationS: 3 * 3600,
  } as const;
  const hr = { maxHr: 190 };
  const card = (plan: Plan, today: IsoDate) => activitySuggestion(plan, [hike], hr, today);

  it('Shorten dismisses the card, so it cannot be applied again', () => {
    const today = '2026-12-07';
    const suggestion = card(benchmark, today);
    if (!suggestion) throw new Error('expected a card');
    const state = applyProposal(
      newPlanState(benchmark),
      shortenForActivity(benchmark, suggestion, today),
      'Shorten',
      NOW,
    );
    expect(card(state.plan, today)).toBeUndefined();
    expect(state.plan.activityDismissed).toEqual({ plannedId: suggestion.sessionId });
  });

  it('Make it easy dismisses the card', () => {
    const wed = '2026-12-09';
    const suggestion = activitySuggestion(benchmark, [{ ...hike, date: wed }], hr, wed);
    if (!suggestion) throw new Error('expected a card');
    const state = applyProposal(
      newPlanState(benchmark),
      easeForActivity(benchmark, suggestion, wed),
      'Ease',
      NOW,
    );
    expect(activitySuggestion(state.plan, [{ ...hike, date: wed }], hr, wed)).toBeUndefined();
    expect(state.plan.activityDismissed).toEqual({ plannedId: suggestion.sessionId });
  });
});

describe('recordChange', () => {
  it('recordChange keeps the given plan and adds an undo entry', () => {
    const once = applyProposal(
      newPlanState(benchmark),
      proposalTo(benchmark, marathon),
      'first',
      NOW,
    );
    const { logged } = withRunLogged(marathon);
    const recorded = recordChange(once, logged, 'Moved a run', NOW);
    expect(recorded.plan).toBe(logged);
    expect(recorded.history.map((e) => e.label)).toEqual(['Moved a run', 'first']);
    expect(recorded.history[0]?.before).toBe(once.plan);
    expect(recorded.history[0]?.appliedAt).toBe(NOW.toISOString());
  });
});

describe('updatePlan', () => {
  it('updatePlan keeps the history', () => {
    const once = applyProposal(
      newPlanState(benchmark),
      proposalTo(benchmark, marathon),
      'first',
      NOW,
    );
    const { logged } = withRunLogged(marathon);
    const updated = updatePlan(once, logged);
    expect(updated.plan).toBe(logged);
    expect(updated.history).toBe(once.history);
  });
});

describe('undoTo', () => {
  it('undo restores the entry plan and drops it and every newer entry', () => {
    const half = fixturePlans.half205Hilly;
    let state = newPlanState(benchmark);
    state = applyProposal(state, proposalTo(benchmark, marathon), 'first', NOW);
    state = applyProposal(state, proposalTo(marathon, half), 'second', NOW);
    state = applyProposal(state, proposalTo(half, benchmark), 'third', NOW);
    const second = state.history[1];
    if (second === undefined) throw new Error('no entry');
    const undone = undoTo(state, second.id, []);
    expect(undone.plan).toEqual(marathon);
    expect(undone.history.map((e) => e.label)).toEqual(['first']);
  });

  it('undo keeps runs logged after the undone change', () => {
    const first = applyProposal(
      newPlanState(benchmark),
      proposalTo(benchmark, benchmark),
      'change',
      NOW,
    );
    const { logged, id } = withRunLogged(first.plan);
    const entry = first.history[0];
    if (entry === undefined) throw new Error('no entry');
    const undone = undoTo(updatePlan(first, logged), entry.id, []);
    expect(logFor(undone.plan, id)).toBeDefined();
  });

  it('undo after an imported move keeps the log on the planned day', () => {
    const { logged, originalId, plannedDate } = withRunMovedAndLogged(benchmark);
    const state = recordChange(newPlanState(benchmark), logged, 'moved', NOW);
    const entry = state.history[0];
    if (entry === undefined) throw new Error('no entry');
    const undone = undoTo(state, entry.id, []);
    expect(logFor(undone.plan, originalId)).toEqual(done(originalId, plannedDate));
    expect(undone.plan.log).toHaveLength(1);
  });

  it('undo after an imported swap logs only the run that was done', () => {
    const { logged, run, other } = withRunSwappedAndLogged(benchmark);
    const state = recordChange(newPlanState(benchmark), logged, 'moved', NOW);
    const entry = state.history[0];
    if (entry === undefined) throw new Error('no entry');
    const undone = undoTo(state, entry.id, []);
    expect(logFor(undone.plan, run.id)).toEqual(done(run.id, run.date));
    expect(logFor(undone.plan, other.id)).toBeUndefined();
    expect(undone.plan.log).toHaveLength(1);
  });

  it('undo after logging the swapped-back run keeps both logs on their sessions', () => {
    const { logged, run, other } = withRunSwappedAndLogged(benchmark);
    let state = recordChange(newPlanState(benchmark), logged, 'moved', NOW);
    const entry = state.history[0];
    if (entry === undefined) throw new Error('no entry');
    // The other run swapped back to the run's day under the run's id
    state = updatePlan(state, logSession(logged, done(run.id, run.date, 4), run.date));
    const undone = undoTo(state, entry.id, []);
    expect(logFor(undone.plan, other.id)).toEqual(done(other.id, other.date, 4));
    expect(logFor(undone.plan, run.id)).toEqual(done(run.id, run.date));
    expect(undone.plan.log).toHaveLength(2);
  });

  it('undo of a move made by hand keeps both logs on their sessions', () => {
    const { swapped, run, other, movedId } = withRunSwappedAndLogged(benchmark);
    let state = applyProposal(
      newPlanState(benchmark),
      proposalTo(benchmark, swapped),
      'moved',
      NOW,
    );
    const entry = state.history[0];
    if (entry === undefined) throw new Error('no entry');
    let plan = logSession(state.plan, done(movedId, other.date, 6), other.date);
    plan = logSession(plan, done(run.id, run.date, 4), run.date);
    state = updatePlan(state, plan);
    const undone = undoTo(state, entry.id, []);
    expect(logFor(undone.plan, other.id)).toEqual(done(other.id, other.date, 4));
    expect(logFor(undone.plan, run.id)).toEqual(done(run.id, run.date, 6));
  });

  it('carries the current logs by planned session when undoing across several entries', () => {
    const { logged, originalId, plannedDate } = withRunMovedAndLogged(benchmark);
    let state = recordChange(newPlanState(benchmark), marathon, 'older', NOW);
    state = recordChange(state, benchmark, 'back', NOW);
    state = recordChange(state, logged, 'moved', NOW);
    const older = state.history[2];
    if (older === undefined) throw new Error('no entry');
    const undone = undoTo(state, older.id, []);
    expect(undone.plan.request).toEqual(benchmark.request);
    expect(logFor(undone.plan, originalId)).toEqual(done(originalId, plannedDate));
  });

  it('keeps a log carried to a later day than it was run, as a run done early', () => {
    const { swapped, run, other } = withRunSwappedAndLogged(benchmark);
    if (other.date <= run.date) throw new Error('expected the other run to be planned later');
    const hand = logSession(swapped, done(run.id, run.date, 4), run.date);
    const state = recordChange(newPlanState(benchmark), hand, 'moved', NOW);
    const entry = state.history[0];
    if (entry === undefined) throw new Error('no entry');
    expect(undoTo(state, entry.id, []).plan.log).toEqual([done(other.id, other.date, 4)]);
  });

  it('keeps a run done since that the undone change had altered, and gives back the rest', () => {
    const hard = benchmark.weeks
      .flatMap((w) => w.sessions)
      .find((s) => s.kind === 'run' && s.quality);
    if (hard?.kind !== 'run') throw new Error('no hard run');
    const eased = easeOff(benchmark, { start: hard.date, days: 7 }, hard.date);
    const changed = applyProposal(newPlanState(benchmark), eased, 'easing', NOW);
    const entry = changed.history[0];
    if (entry === undefined) throw new Error('no entry');
    const easedRun = findSession(changed.plan, hard.id);
    expect(easedRun).not.toEqual(hard);
    const later = (plan: Plan) =>
      plan.weeks.flatMap((w) => w.sessions).filter((s) => s.date > hard.date);

    const ran = updatePlan(
      changed,
      logSession(changed.plan, done(hard.id, hard.date, 4), hard.date),
    );
    const undone = undoTo(ran, entry.id, []);
    expect(findSession(undone.plan, hard.id)).toEqual(easedRun);
    expect(undone.plan.log).toEqual(ran.plan.log);
    expect(later(undone.plan)).toEqual(later(benchmark));
    expect(undone.history).toEqual([]);

    // Done, but still waiting for its treadmill speeds
    expect(findSession(undoTo(changed, entry.id, [hard.id]).plan, hard.id)).toEqual(easedRun);
    expect(undoTo(changed, entry.id, []).plan).toEqual(benchmark);
  });

  it('throws for an unknown entry', () => {
    expect(() => undoTo(newPlanState(benchmark), 'nope', [])).toThrow(Error);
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
        stored({ version: 2, ...newChainState(tuned), plan: tuned, history: [], ...change }),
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
      label: id,
      appliedAt: NOW.toISOString(),
      before,
    });
    const kept = load({ history: [entry('a', bad), entry('b', benchmark)] });
    expect(kept.status === 'ok' && kept.current.history.map((e) => e.id)).toEqual(['b']);
  });
});
