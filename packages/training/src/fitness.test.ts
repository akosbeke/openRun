import {
  MAX_FITNESS_ENTRIES,
  checkFitnessLog,
  dismissActivitySuggestion,
  moveSession,
  recalibrate,
} from '@plansays/engine';
import type { FitnessEntry, IsoDate, Plan, RaceResult } from '@plansays/engine';
import { fixturePlans, raceChain } from './plans.test-helpers.js';
import { fitnessAfter, seedFitnessLog } from './fitness.js';
import { setRaceResult } from './chain.js';
import { applyProposal, newChainState, undoTo } from './plan.js';
import type { ArchivedPlan } from './archive.js';
import type { ChainState } from './plan.js';

const today: IsoDate = '2026-12-11';
const AT = '2026-12-11T12:00:00.000Z';

let ids = 0;
const nextId = () => `id-${++ids}`;
const benchmark = fixturePlans.benchmark;
const marathon = fixturePlans.marathon315;
const note = { kind: 'raceTime', distanceM: 10000, timeS: 3121 } as const;

const vdotOf = (plan: Plan) => {
  if (plan.profile.vdot === undefined) throw new Error('expected a VDOT');
  return plan.profile.vdot;
};

const planCause = (plan: Plan) => ({ kind: 'plan' as const, planKind: plan.request.kind });

const seedOf = (plan: Plan) => fitnessAfter([], plan, planCause(plan), today);

const recalibrated = (state: ChainState, timeS: number, at = AT): ChainState => {
  const result: RaceResult = { distanceM: 10000, timeS, date: today };
  const proposal = recalibrate(state.current.plan, result, today);
  return {
    ...state,
    current: applyProposal(state.current, proposal, { id: nextId(), note: { ...note, timeS } }, at),
  };
};

// The cause of the newest change of a chain
const changeCause = (state: ChainState) => {
  const head = state.current.history[0];
  if (head === undefined) throw new Error('expected a change');
  return { kind: 'change' as const, note: head.note, changeId: head.id };
};

// The log after the newest change of a chain
const withChange = (log: readonly FitnessEntry[], state: ChainState) =>
  fitnessAfter(log, state.current.plan, changeCause(state), today);

describe('fitnessAfter', () => {
  it('adds an entry when an applied change moves the VDOT', () => {
    const before = newChainState(benchmark, nextId());
    const log = seedOf(benchmark);
    const after = recalibrated(before, 3121);
    const next = withChange(log, after);
    expect(next).toHaveLength(2);
    expect(next[1]).toMatchObject({
      date: today,
      vdot: vdotOf(after.current.plan),
      cause: { kind: 'change', note, changeId: after.current.history[0]?.id },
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
      current: applyProposal(
        before.current,
        proposal,
        { id: nextId(), note: { kind: 'easeBackIn' } },
        AT,
      ),
    };
    expect(moved.current.history).toHaveLength(1);
    expect(withChange(log, moved)).toEqual(log);
    const nudged: Plan = {
      ...benchmark,
      profile: { ...benchmark.profile, vdot: vdotOf(benchmark) + 1e-9 },
    };
    expect(fitnessAfter(log, nudged, planCause(nudged), today)).toEqual(log);
  });

  it('removes the entry when its change is undone', () => {
    const before = newChainState(benchmark, nextId());
    const changed = recalibrated(before, 3121);
    const log = withChange(seedOf(benchmark), changed);
    const id = changed.current.history[0]?.id ?? '';
    const undone = undoTo(changed.current, id, []);
    expect(fitnessAfter(log, undone.plan, planCause(undone.plan), today, [id])).toEqual(
      seedOf(benchmark),
    );
  });

  it('removes every entry of the changes one undo drops', () => {
    const start = newChainState(benchmark, nextId());
    const a = recalibrated(start, 3121, '2026-12-11T12:00:00.000Z');
    const b = recalibrated(a, 3000, '2026-12-11T13:00:00.000Z');
    const withB = withChange(withChange(seedOf(benchmark), a), b);
    expect(withB).toHaveLength(3);
    const idA = a.current.history[0]?.id ?? '';
    const undone = undoTo(b.current, idA, []);
    const dropped = b.current.history.map((e) => e.id);
    expect(fitnessAfter(withB, undone.plan, planCause(undone.plan), today, dropped)).toEqual(
      seedOf(benchmark),
    );
  });

  it('adds a plan entry when a new plan becomes current', () => {
    const next = fitnessAfter(seedOf(benchmark), marathon, planCause(marathon), today);
    expect(next.at(-1)).toMatchObject({ cause: { kind: 'plan', planKind: 'race' } });
    expect(seedOf(marathon)).toHaveLength(1);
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
    const next = fitnessAfter(seedOf(recovery), after.current.plan, { kind: 'raceResult' }, today);
    expect(next.at(-1)).toMatchObject({ cause: { kind: 'raceResult' }, date: today });
  });

  it('adds nothing for a run/walk plan', () => {
    expect(seedOf(fixturePlans.runWalkFirstTimer)).toEqual([]);
  });

  it('keeps the last entry when a run/walk plan becomes current', () => {
    const log = seedOf(benchmark);
    const runWalk = fixturePlans.runWalkFirstTimer;
    expect(fitnessAfter(log, runWalk, planCause(runWalk), today)).toEqual(log);
  });

  it('adds an entry for a VDOT 1e-3 apart but not 1e-9 apart', () => {
    const log = seedOf(benchmark);
    const nudged = (by: number): Plan => ({
      ...benchmark,
      profile: { ...benchmark.profile, vdot: vdotOf(benchmark) + by },
    });
    expect(fitnessAfter(log, nudged(1e-3), planCause(benchmark), today)).toHaveLength(2);
    expect(fitnessAfter(log, nudged(1e-9), planCause(benchmark), today)).toEqual(log);
  });

  it('keeps at most the entry cap, dropping the oldest', () => {
    const before = newChainState(benchmark, nextId());
    const [seed] = seedOf(benchmark);
    if (seed === undefined) throw new Error('expected a seed');
    const full = Array.from({ length: MAX_FITNESS_ENTRIES }, (_, i) => ({
      ...seed,
      vdot: 30 + (i % 2),
    }));
    const after = recalibrated(before, 3121);
    const next = withChange(full, after);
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
    const after = recalibrated(before, 3121);
    const next = withChange(log, after);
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
    const next = fitnessAfter(seedOf(recovery), after.current.plan, { kind: 'raceResult' }, today);
    expect(checkFitnessLog(JSON.parse(JSON.stringify(next)))).toEqual(next);
  });

  it('adds nothing for a dismiss that keeps the VDOT', () => {
    const log = seedOf(benchmark);
    const runId = benchmark.weeks.flatMap((w) => w.sessions).find((s) => s.kind === 'run')?.id;
    if (runId === undefined) throw new Error('expected a run');
    const dismissed = dismissActivitySuggestion(benchmark, runId);
    expect(fitnessAfter(log, dismissed, planCause(dismissed), today)).toEqual(log);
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
