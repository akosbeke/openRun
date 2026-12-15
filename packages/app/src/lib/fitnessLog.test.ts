import { moveSession, recalibrate } from '@openrun/engine';
import type { FitnessEntry, IsoDate, Plan, RaceResult } from '@openrun/engine';
import { afterEach, vi } from 'vitest';
import { fixturePlans, raceChain } from '../test/plans';
import type { ArchivedPlan } from './archiveStore';
import {
  FITNESS_KEY,
  FITNESS_REJECTED_KEY,
  loadFitnessLog,
  nextFitnessLog,
  saveFitnessLog,
  seedFitnessLog,
} from './fitnessLog';
import { applyProposal, newChainState, undoTo } from './planStore';
import type { ChainState } from './planStore';
import { setRaceResult } from './chain';

const today: IsoDate = '2026-12-11';
const NOW = new Date('2026-12-11T12:00:00Z');
const benchmark = fixturePlans.benchmark;
const marathon = fixturePlans.marathon315;
const label = 'Update race time: 10 km in 52:01';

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

const vdotOf = (plan: Plan) => {
  if (plan.profile.vdot === undefined) throw new Error('expected a VDOT');
  return plan.profile.vdot;
};

const seedOf = (plan: Plan) => nextFitnessLog([], undefined, newChainState(plan), today);

const recalibrated = (state: ChainState, timeS: number, name: string, at = NOW): ChainState => {
  const result: RaceResult = { distanceM: 10000, timeS, date: today };
  const proposal = recalibrate(state.current.plan, result, today);
  return { ...state, current: applyProposal(state.current, proposal, name, at) };
};

afterEach(() => vi.restoreAllMocks());

describe('nextFitnessLog', () => {
  it('adds an entry when an applied change moves the VDOT', () => {
    const before = newChainState(benchmark);
    const log = seedOf(benchmark);
    const after = recalibrated(before, 3121, label);
    const next = nextFitnessLog(log, before, after, today);
    expect(next).toHaveLength(2);
    expect(next[1]).toMatchObject({
      date: today,
      vdot: vdotOf(after.current.plan),
      cause: { kind: 'change', label, changeId: after.current.history[0]?.id },
    });
  });

  it('adds nothing when the VDOT is unchanged', () => {
    const before = newChainState(benchmark);
    const log = seedOf(benchmark);
    const run = benchmark.weeks
      .flatMap((w) => w.sessions)
      .find((s) => s.kind === 'run' && s.date > today);
    const taken = new Set(benchmark.weeks.flatMap((w) => w.sessions.map((s) => s.date)));
    const free = [1, 2, 3, 4, 5, 6]
      .map((n) => new Date(Date.parse(`${run?.date}T00:00:00Z`) + n * 86_400_000))
      .map((d) => d.toISOString().slice(0, 10) as IsoDate)
      .find((d) => !taken.has(d));
    if (run === undefined || free === undefined) throw new Error('no run to move');
    const proposal = moveSession(benchmark, run.id, free);
    const moved = { ...before, current: applyProposal(before.current, proposal, 'Move', NOW) };
    expect(moved.current.history).toHaveLength(1);
    expect(nextFitnessLog(log, before, moved, today)).toEqual(log);
    const nudged: Plan = {
      ...benchmark,
      profile: { ...benchmark.profile, vdot: vdotOf(benchmark) + 1e-9 },
    };
    const regenerated = { ...before, current: { ...before.current, plan: nudged } };
    expect(nextFitnessLog(log, before, regenerated, today)).toEqual(log);
  });

  it('removes the entry when its change is undone', () => {
    const before = newChainState(benchmark);
    const changed = recalibrated(before, 3121, label);
    const log = nextFitnessLog(seedOf(benchmark), before, changed, today);
    const id = changed.current.history[0]?.id ?? '';
    const undone = { ...changed, current: undoTo(changed.current, id) };
    expect(nextFitnessLog(log, changed, undone, today)).toEqual(seedOf(benchmark));
  });

  it('removes every entry of the changes one undo drops', () => {
    const start = newChainState(benchmark);
    const a = recalibrated(start, 3121, 'A', new Date('2026-12-11T12:00:00Z'));
    const b = recalibrated(a, 3000, 'B', new Date('2026-12-11T13:00:00Z'));
    const withA = nextFitnessLog(seedOf(benchmark), start, a, today);
    const withB = nextFitnessLog(withA, a, b, today);
    expect(withB).toHaveLength(3);
    const idA = a.current.history[0]?.id ?? '';
    const undone = { ...b, current: undoTo(b.current, idA) };
    expect(nextFitnessLog(withB, b, undone, today)).toEqual(seedOf(benchmark));
  });

  it('adds a plan entry when a new plan becomes current', () => {
    const before = newChainState(benchmark);
    const after = newChainState(marathon);
    const next = nextFitnessLog(seedOf(benchmark), before, after, today);
    expect(next.at(-1)).toMatchObject({ cause: { kind: 'plan', planKind: 'race' } });
    expect(nextFitnessLog([], undefined, after, today)).toHaveLength(1);
  });

  it('adds a raceResult entry when a recovery is recalibrated by its race result', () => {
    const { recovery } = raceChain();
    const before = newChainState(recovery);
    const after = setRaceResult(before, { distanceM: 10000, timeS: 2900, date: today }, today);
    expect(vdotOf(after.current.plan)).not.toBeCloseTo(vdotOf(recovery), 6);
    const next = nextFitnessLog(seedOf(recovery), before, after, today);
    expect(next.at(-1)).toMatchObject({ cause: { kind: 'raceResult' }, date: today });
  });

  it('adds nothing for a run/walk plan', () => {
    const runWalk = fixturePlans.runWalkFirstTimer;
    expect(nextFitnessLog([], undefined, newChainState(runWalk), today)).toEqual([]);
  });

  it('keeps the last entry when a run/walk plan becomes current', () => {
    const log = seedOf(benchmark);
    const after = newChainState(fixturePlans.runWalkFirstTimer);
    expect(nextFitnessLog(log, newChainState(benchmark), after, today)).toEqual(log);
  });
});

describe('seedFitnessLog', () => {
  const archive = (plan: Plan, id: string): ArchivedPlan => ({
    id,
    plan,
    history: [],
    outcome: 'completed',
    archivedAt: '2026-12-01T00:00:00.000Z',
  });

  it('seeds one entry per saved plan in start order, dropping repeats', () => {
    const first = benchmark;
    const second = fixturePlans.beginner5k;
    const log = seedFitnessLog([archive(second, 'b'), archive(first, 'a')], second);
    expect(log.map((e) => e.vdot)).toEqual([vdotOf(first), vdotOf(second)]);
    expect(log.every((e) => e.seeded === true && e.cause.kind === 'plan')).toBe(true);
  });

  it('dates an entry at the later of the plan start and its basis result', () => {
    const [byStart] = seedFitnessLog([], benchmark);
    expect(byStart?.date).toBe(benchmark.request.startDate);
    const result: RaceResult = { distanceM: 10000, timeS: 3121, date: today };
    const refit = recalibrate(benchmark, result, today).proposed;
    const [byResult] = seedFitnessLog([], refit);
    expect(byResult?.date).toBe(today);
  });

  it('seeds nothing without plans', () => {
    expect(seedFitnessLog([], undefined)).toEqual([]);
  });
});

describe('loadFitnessLog', () => {
  it('returns undefined when nothing is stored', () => {
    expect(loadFitnessLog(memoryStorage())).toBeUndefined();
  });

  it('copies an unreadable log aside', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const storage = memoryStorage({ [FITNESS_KEY]: '{"x":1}' });
    expect(loadFitnessLog(storage)).toBeUndefined();
    expect(storage.data.get(FITNESS_REJECTED_KEY)).toBe('{"x":1}');
    expect(warn).toHaveBeenCalled();
  });

  it('warns when the unreadable log cannot be copied aside', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const storage = { ...memoryStorage({ [FITNESS_KEY]: '{"x":1}' }), setItem: () => false };
    expect(loadFitnessLog(storage)).toBeUndefined();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('could not be kept'));
  });

  it('reads back a saved log', () => {
    const log: FitnessEntry[] = seedOf(benchmark);
    const storage = memoryStorage();
    expect(saveFitnessLog(storage, log)).toBe(true);
    expect(loadFitnessLog(storage)).toEqual(log);
  });
});
