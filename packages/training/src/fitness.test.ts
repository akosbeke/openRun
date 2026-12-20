import {
  MAX_FITNESS_ENTRIES,
  checkFitnessLog,
  dismissActivitySuggestion,
  moveSession,
  recalibrate,
} from '@openrun/engine';
import type { IsoDate, Plan, RaceResult } from '@openrun/engine';
import { fixturePlans, raceChain } from './plans.test-helpers.js';
import { fitnessAfter, nextFitnessLog, seedFitnessLog } from './fitness.js';
import { setRaceResult } from './chain.js';
import { applyProposal, newChainState, undoTo, updatePlan } from './plan.js';
import type { ArchivedPlan } from './archive.js';
import type { ChainState } from './plan.js';

const today: IsoDate = '2026-12-11';
const AT = '2026-12-11T12:00:00.000Z';

let ids = 0;
const nextId = () => `id-${++ids}`;
const benchmark = fixturePlans.benchmark;
const marathon = fixturePlans.marathon315;
const label = 'Update race time: 10 km in 52:01';

const vdotOf = (plan: Plan) => {
  if (plan.profile.vdot === undefined) throw new Error('expected a VDOT');
  return plan.profile.vdot;
};

const seedOf = (plan: Plan) => nextFitnessLog([], undefined, newChainState(plan, nextId()), today);

const recalibrated = (state: ChainState, timeS: number, name: string, at = AT): ChainState => {
  const result: RaceResult = { distanceM: 10000, timeS, date: today };
  const proposal = recalibrate(state.current.plan, result, today);
  return {
    ...state,
    current: applyProposal(state.current, proposal, { id: nextId(), label: name }, at),
  };
};

describe('nextFitnessLog', () => {
  it('adds an entry when an applied change moves the VDOT', () => {
    const before = newChainState(benchmark, nextId());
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
    const before = newChainState(benchmark, nextId());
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
    const moved = {
      ...before,
      current: applyProposal(before.current, proposal, { id: nextId(), label: 'Move' }, AT),
    };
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
    const before = newChainState(benchmark, nextId());
    const changed = recalibrated(before, 3121, label);
    const log = nextFitnessLog(seedOf(benchmark), before, changed, today);
    const id = changed.current.history[0]?.id ?? '';
    const undone = { ...changed, current: undoTo(changed.current, id, []) };
    expect(nextFitnessLog(log, changed, undone, today)).toEqual(seedOf(benchmark));
  });

  it('removes every entry of the changes one undo drops', () => {
    const start = newChainState(benchmark, nextId());
    const a = recalibrated(start, 3121, 'A', '2026-12-11T12:00:00.000Z');
    const b = recalibrated(a, 3000, 'B', '2026-12-11T13:00:00.000Z');
    const withA = nextFitnessLog(seedOf(benchmark), start, a, today);
    const withB = nextFitnessLog(withA, a, b, today);
    expect(withB).toHaveLength(3);
    const idA = a.current.history[0]?.id ?? '';
    const undone = { ...b, current: undoTo(b.current, idA, []) };
    expect(nextFitnessLog(withB, b, undone, today)).toEqual(seedOf(benchmark));
  });

  it('adds a plan entry when a new plan becomes current', () => {
    const before = newChainState(benchmark, nextId());
    const after = newChainState(marathon, nextId());
    const next = nextFitnessLog(seedOf(benchmark), before, after, today);
    expect(next.at(-1)).toMatchObject({ cause: { kind: 'plan', planKind: 'race' } });
    expect(nextFitnessLog([], undefined, after, today)).toHaveLength(1);
  });

  it('adds a raceResult entry when a recovery is recalibrated by its race result', () => {
    const { recovery } = raceChain();
    const before = newChainState(recovery, nextId());
    const after = setRaceResult(
      before,
      { distanceM: 10000, timeS: 2900, date: today },
      today,
      [],
      'km',
    );
    expect(vdotOf(after.current.plan)).not.toBeCloseTo(vdotOf(recovery), 6);
    const next = nextFitnessLog(seedOf(recovery), before, after, today);
    expect(next.at(-1)).toMatchObject({ cause: { kind: 'raceResult' }, date: today });
  });

  it('adds nothing for a run/walk plan', () => {
    const runWalk = fixturePlans.runWalkFirstTimer;
    expect(nextFitnessLog([], undefined, newChainState(runWalk, nextId()), today)).toEqual([]);
  });

  it('keeps the last entry when a run/walk plan becomes current', () => {
    const log = seedOf(benchmark);
    const after = newChainState(fixturePlans.runWalkFirstTimer, nextId());
    expect(nextFitnessLog(log, newChainState(benchmark, nextId()), after, today)).toEqual(log);
  });

  it('removes nothing when the history changed by more than dropping its newest changes', () => {
    const start = newChainState(benchmark, nextId());
    const a = recalibrated(start, 3121, 'A', '2026-12-11T12:00:00.000Z');
    const b = recalibrated(a, 3000, 'B', '2026-12-11T13:00:00.000Z');
    const withB = nextFitnessLog(nextFitnessLog(seedOf(benchmark), start, a, today), a, b, today);
    const [newest] = b.current.history;
    if (newest === undefined) throw new Error('expected a change');
    const olderDropped = { ...b, current: { ...b.current, history: [newest] } };
    expect(nextFitnessLog(withB, b, olderDropped, today)).toEqual(withB);
  });

  it('gives a plan cause when the current plan switches, even with a new newest change', () => {
    const before = newChainState(benchmark, nextId());
    const changed = recalibrated(newChainState(marathon, nextId()), 3121, label);
    const after = { ...changed, currentId: 'another' };
    expect(after.current.history[0]).toBeDefined();
    const next = nextFitnessLog(seedOf(benchmark), before, after, today);
    expect(next.at(-1)?.cause).toEqual({ kind: 'plan', planKind: 'race' });
  });

  it('adds an entry for a VDOT 1e-3 apart but not 1e-9 apart', () => {
    const before = newChainState(benchmark, nextId());
    const log = seedOf(benchmark);
    const nudged = (by: number): ChainState => ({
      ...before,
      current: {
        ...before.current,
        plan: { ...benchmark, profile: { ...benchmark.profile, vdot: vdotOf(benchmark) + by } },
      },
    });
    expect(nextFitnessLog(log, before, nudged(1e-3), today)).toHaveLength(2);
    expect(nextFitnessLog(log, before, nudged(1e-9), today)).toEqual(log);
  });

  it('keeps at most the entry cap, dropping the oldest', () => {
    const before = newChainState(benchmark, nextId());
    const [seed] = seedOf(benchmark);
    if (seed === undefined) throw new Error('expected a seed');
    const full = Array.from({ length: MAX_FITNESS_ENTRIES }, (_, i) => ({
      ...seed,
      vdot: 30 + (i % 2),
    }));
    const after = recalibrated(before, 3121, label);
    const next = nextFitnessLog(full, before, after, today);
    expect(next).toHaveLength(MAX_FITNESS_ENTRIES);
    expect(next.at(-1)?.vdot).toBe(vdotOf(after.current.plan));
    expect(next[0]).toBe(full[1]);
    expect(checkFitnessLog(JSON.parse(JSON.stringify(next)))).toHaveLength(MAX_FITNESS_ENTRIES);
  });

  it('never dates a new entry before the last one', () => {
    const before = newChainState(benchmark, nextId());
    const future = '2027-01-04';
    const [seed] = seedOf(benchmark);
    if (seed === undefined) throw new Error('expected a seed');
    const log = [{ ...seed, date: future }];
    const after = recalibrated(before, 3121, label);
    const next = nextFitnessLog(log, before, after, today);
    expect(next.at(-1)?.date).toBe(future);
    expect(checkFitnessLog(JSON.parse(JSON.stringify(next)))).toHaveLength(2);
  });

  it('builds a race-result entry the log check accepts', () => {
    const { recovery } = raceChain();
    const before = newChainState(recovery, nextId());
    const after = setRaceResult(
      before,
      { distanceM: 10000, timeS: 2900, date: today },
      today,
      [],
      'km',
    );
    const next = nextFitnessLog(seedOf(recovery), before, after, today);
    expect(checkFitnessLog(JSON.parse(JSON.stringify(next)))).toEqual(next);
  });
});

describe('fitnessAfter', () => {
  it('gives the entries nextFitnessLog gives for a change, an undo and a dismiss', () => {
    const before = newChainState(benchmark, nextId());
    const log = seedOf(benchmark);
    const changed = recalibrated(before, 3121, label);
    const head = changed.current.history[0];
    if (head === undefined) throw new Error('expected a change');
    const cause = { kind: 'change' as const, label: head.label, changeId: head.id };
    const withChange = fitnessAfter(log, changed.current.plan, cause, today);
    expect(withChange).toHaveLength(2);
    expect(withChange).toEqual(nextFitnessLog(log, before, changed, today));

    const undone = { ...changed, current: undoTo(changed.current, head.id, []) };
    const planCause = { kind: 'plan' as const, planKind: 'race' as const };
    expect(fitnessAfter(withChange, undone.current.plan, planCause, today, [head.id])).toEqual(
      nextFitnessLog(withChange, changed, undone, today),
    );

    const runId = benchmark.weeks.flatMap((w) => w.sessions).find((s) => s.kind === 'run')?.id;
    if (runId === undefined) throw new Error('expected a run');
    const dismissed = {
      ...before,
      current: updatePlan(before.current, dismissActivitySuggestion(benchmark, runId)),
    };
    expect(fitnessAfter(log, dismissed.current.plan, planCause, today)).toEqual(log);
    expect(nextFitnessLog(log, before, dismissed, today)).toEqual(log);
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

  it('never dates an entry before the one it follows', () => {
    const result: RaceResult = { distanceM: 10000, timeS: 3121, date: today };
    const refit = recalibrate(benchmark, result, today).proposed;
    const earlier: Plan = {
      ...marathon,
      request: { ...marathon.request, startDate: '2026-12-01' },
    };
    const late: Plan = { ...refit, request: { ...refit.request, startDate: '2026-11-01' } };
    const log = seedFitnessLog([archive(late, 'a')], earlier);
    expect(log.map((e) => e.date)).toEqual([today, today]);
    expect(checkFitnessLog(JSON.parse(JSON.stringify(log)))).toHaveLength(2);
  });

  it('seeds nothing without plans', () => {
    expect(seedFitnessLog([], undefined)).toEqual([]);
  });
});
