import {
  changeDays,
  countsForPaceCheck,
  diffPlans,
  easeOff,
  goAway,
  logFor,
  logSession,
  moveSession,
} from '@openrun/engine';
import type { IsoDate, Plan, Proposal, SessionLog } from '@openrun/engine';
import { afterEach, vi } from 'vitest';
import { fixturePlans, withTuneUp } from '../test/plans';
import {
  LEGACY_KEY,
  MAX_HISTORY,
  PLAN_KEY,
  REJECTED_KEY,
  applyProposal,
  loadPlan,
  newPlanState,
  recordChange,
  savePlan,
  undoTo,
  updatePlan,
} from './planStore';
import type { PlanState } from './planStore';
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
  const logged = logSession(
    moved,
    { sessionId: newRun.id, date: free, status: 'done', where: 'outdoors' },
    free,
  );
  const restore: SessionLog = {
    sessionId: run.id,
    date: run.date,
    status: 'done',
    where: 'outdoors',
  };
  return { logged, restore, originalId: run.id, plannedDate: run.date };
};

// An easy run moved onto the day of another unlogged run, which swaps back, and logged there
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
  const logged = logSession(
    swapped,
    { sessionId: movedRun.id, date: other.date, status: 'done', where: 'outdoors' },
    other.date,
  );
  const restore: SessionLog = {
    sessionId: run.id,
    date: run.date,
    status: 'done',
    where: 'outdoors',
  };
  return { logged, restore, originalId: run.id, movedId: movedRun.id, otherDate: other.date };
};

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
    savePlan(storage, state);
    expect(loadPlan(storage)).toEqual({ status: 'ok', ...state });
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
    savePlan(storage, state);
    expect(loadPlan(storage)).toEqual({ status: 'ok', ...state });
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
    savePlan(storage, state);
    expect(loadPlan(storage)).toEqual({ status: 'ok', ...state });
    const undone = applyProposal(state, proposalTo(changed, benchmark), 'y', NOW);
    savePlan(storage, undone);
    expect(loadPlan(storage)).toEqual({ status: 'ok', ...undone });
  });

  it('migrates a legacy request once: writes openrun.plan with empty history and removes openrun.request', () => {
    const request = FIXTURES.find((f) => f.id === 'benchmark')?.request;
    const storage = memoryStorage({ [LEGACY_KEY]: JSON.stringify(request) });
    const loaded = loadPlan(storage);
    expect(loaded).toEqual({ status: 'ok', plan: benchmark, history: [] });
    expect(storage.data.has(LEGACY_KEY)).toBe(false);
    expect(JSON.parse(storage.data.get(PLAN_KEY) ?? 'null')).toEqual({
      version: 1,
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
    expect(loadPlan(storage)).toEqual({ status: 'ok', plan: benchmark, history: [] });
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
    ['wrong version', { version: 2, plan: benchmark, history: [] }],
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
    expect(loaded.status === 'ok' && loaded.history.map((e) => e.id)).toEqual(['a', 'd']);
    expect(warn).toHaveBeenCalledOnce();
    expect(warn.mock.calls[0]?.[0]).toMatch(/3 /);
  });

  it('a stored plan with a tune-up loads, as plan and as a History before', () => {
    const tuned = withTuneUp(benchmark, { date: '2026-12-19', distanceM: 5000, name: 'Parkrun' });
    const entry = { id: 'a', label: 'a', appliedAt: NOW.toISOString(), before: tuned };
    const loaded = loadPlan(stored({ version: 1, plan: tuned, history: [entry] }));
    expect(loaded.status).toBe('ok');
    expect(loaded.status === 'ok' && loaded.plan).toEqual(tuned);
    expect(loaded.status === 'ok' && loaded.history.map((e) => e.id)).toEqual(['a']);
  });

  it('keeps at most 20 history entries on load, newest first', () => {
    const history = Array.from({ length: MAX_HISTORY + 2 }, (_, i) => ({
      id: `e${i}`,
      label: `change ${i}`,
      appliedAt: NOW.toISOString(),
      before: benchmark,
    }));
    const loaded = loadPlan(stored({ version: 1, plan: benchmark, history }));
    expect(loaded.status === 'ok' && loaded.history.map((e) => e.id)).toEqual(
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
    expect(loaded.status === 'ok' && loaded.plan).toEqual(logged);
    expect(loaded.status === 'ok' && logFor(loaded.plan, id)).toBeDefined();
    expect(storage.getItem(REJECTED_KEY)).toBeNull();
    expect(warn).toHaveBeenCalledOnce();
    expect(warn.mock.calls[0]?.[0]).toBe('Dropped 1 unreadable log entries');
  });

  it('a history entry with an unreadable log entry is kept without that entry', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const before = { ...benchmark, log: 'not a log' };
    const entry = { id: 'a', label: 'a', appliedAt: NOW.toISOString(), before };
    const loaded = loadPlan(stored({ version: 1, plan: benchmark, history: [entry] }));
    expect(loaded.status === 'ok' && loaded.history).toEqual([{ ...entry, before: benchmark }]);
    expect(warn).toHaveBeenCalledOnce();
    expect(warn.mock.calls[0]?.[0]).toBe('Dropped 1 unreadable log entries');
  });
});

describe('restore logs in history', () => {
  it('loads entries with restore logs', () => {
    const { logged, restore } = withRunMovedAndLogged(benchmark);
    const state = recordChange(newPlanState(benchmark), logged, 'moved', NOW, [restore]);
    const storage = memoryStorage();
    savePlan(storage, state);
    const loaded = loadPlan(storage);
    expect(loaded.status === 'ok' && loaded.history[0]?.restoreLogs).toEqual([restore]);
  });

  it('drops an entry whose restore logs are not an array of records', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const base = { id: 'a', label: 'a', appliedAt: NOW.toISOString(), before: benchmark };
    const entries = [
      { ...base, restoreLogs: 'nope' },
      { ...base, id: 'b', restoreLogs: [3] },
    ];
    const loaded = loadPlan(stored({ version: 1, plan: benchmark, history: entries }));
    expect(loaded.status === 'ok' && loaded.history).toEqual([]);
  });

  it('loads entries with logs to drop, and older entries without them', () => {
    const { logged, restore, movedId } = withRunSwappedAndLogged(benchmark);
    let state = recordChange(newPlanState(benchmark), logged, 'old', NOW, [restore]);
    state = recordChange(state, logged, 'new', NOW, [restore], [movedId]);
    const storage = memoryStorage();
    savePlan(storage, state);
    const loaded = loadPlan(storage);
    expect(loaded.status === 'ok' && loaded.history.map((e) => e.dropLogIds)).toEqual([
      [movedId],
      undefined,
    ]);
  });

  it('drops an entry whose logs to drop are not an array of ids', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const base = { id: 'a', label: 'a', appliedAt: NOW.toISOString(), before: benchmark };
    const entries = [
      { ...base, dropLogIds: 'nope' },
      { ...base, id: 'b', dropLogIds: [3] },
    ];
    const loaded = loadPlan(stored({ version: 1, plan: benchmark, history: entries }));
    expect(loaded.status === 'ok' && loaded.history).toEqual([]);
  });

  it('records no restore logs when there are none', () => {
    const state = recordChange(newPlanState(benchmark), marathon, 'x', NOW, []);
    expect(state.history[0]).not.toHaveProperty('restoreLogs');
    expect(state.history[0]).not.toHaveProperty('dropLogIds');
  });
});

describe('savePlan', () => {
  it('reports whether the plan was saved', () => {
    const state = newPlanState(benchmark);
    expect(savePlan(memoryStorage(), state)).toBe(true);
    expect(savePlan({ setItem: () => false }, state)).toBe(false);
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
    const undone = undoTo(state, second.id, '2026-12-11');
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
    const undone = undoTo(updatePlan(first, logged), entry.id, '2026-12-11');
    expect(logFor(undone.plan, id)).toBeDefined();
  });

  it('undo after an imported move keeps the log on the planned day', () => {
    const { logged, restore, originalId, plannedDate } = withRunMovedAndLogged(benchmark);
    const state = recordChange(newPlanState(benchmark), logged, 'moved', NOW, [restore]);
    const entry = state.history[0];
    if (entry === undefined) throw new Error('no entry');
    const undone = undoTo(state, entry.id, plannedDate);
    expect(logFor(undone.plan, originalId)).toEqual(restore);
  });

  it('undo after an imported swap logs only the run that was done', () => {
    const { logged, restore, originalId, movedId, otherDate } = withRunSwappedAndLogged(benchmark);
    const state = recordChange(newPlanState(benchmark), logged, 'moved', NOW, [restore], [movedId]);
    const entry = state.history[0];
    if (entry === undefined) throw new Error('no entry');
    const undone = undoTo(state, entry.id, otherDate);
    expect(logFor(undone.plan, originalId)).toEqual(restore);
    expect(logFor(undone.plan, movedId)).toBeUndefined();
    expect(undone.plan.log).toHaveLength(1);
  });

  it('restores the logs of skipped newer entries', () => {
    const { logged, restore, originalId, plannedDate } = withRunMovedAndLogged(benchmark);
    let state = recordChange(newPlanState(benchmark), marathon, 'older', NOW);
    state = recordChange(state, logged, 'moved', NOW, [restore]);
    state = recordChange(state, marathon, 'manual', NOW);
    const older = state.history[2];
    if (older === undefined) throw new Error('no entry');
    const undone = undoTo(state, older.id, plannedDate);
    expect(undone.plan.request).toEqual(benchmark.request);
    expect(logFor(undone.plan, originalId)).toEqual(restore);
  });

  it('restores a log dated after today', () => {
    const { logged, restore, originalId } = withRunMovedAndLogged(benchmark);
    const state = recordChange(newPlanState(benchmark), logged, 'moved', NOW, [restore]);
    const entry = state.history[0];
    if (entry === undefined) throw new Error('no entry');
    const before = '2000-01-01' satisfies IsoDate;
    const undone = undoTo(state, entry.id, before);
    expect(logFor(undone.plan, originalId)).toEqual(restore);
  });

  it('skips a restore log the plan no longer accepts', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { logged, restore } = withRunMovedAndLogged(benchmark);
    const gone = { ...restore, sessionId: 'no-such-session' };
    const state = recordChange(newPlanState(benchmark), logged, 'moved', NOW, [gone]);
    const entry = state.history[0];
    if (entry === undefined) throw new Error('no entry');
    const undone = undoTo(state, entry.id, '2026-12-11');
    expect(logFor(undone.plan, 'no-such-session')).toBeUndefined();
    expect(warn).toHaveBeenCalledOnce();
  });

  it('throws for an unknown entry', () => {
    expect(() => undoTo(newPlanState(benchmark), 'nope', '2026-12-11')).toThrow(Error);
  });
});
