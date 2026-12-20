import { MAX_FITNESS_ENTRIES, fitnessEntry } from '@openrun/engine';
import type { FitnessCause, FitnessEntry, IsoDate, Plan, RaceResult } from '@openrun/engine';
import type { ArchivedPlan } from './archive.js';
import type { ChainState } from './plan.js';

const SAME_VDOT = 1e-6;

const sameVdot = (a: number, b: number) => Math.abs(a - b) < SAME_VDOT;

// The log's dates never go back, so an entry is dated no earlier than the one before it
const notBefore = (date: IsoDate, last: FitnessEntry | undefined): IsoDate =>
  last && last.date > date ? last.date : date;

// One entry per run of equal VDOT, in start order (the saved plans, then the current plan);
// plans without a VDOT are skipped
export function seedFitnessLog(
  archived: readonly ArchivedPlan[],
  current: Plan | undefined,
): FitnessEntry[] {
  const plans = archived.map((a) => a.plan);
  plans.sort((a, b) => a.request.startDate.localeCompare(b.request.startDate));
  if (current) plans.push(current);
  const log: FitnessEntry[] = [];
  for (const plan of plans) {
    const { startDate } = plan.request;
    const planKind = plan.request.kind;
    const entry = fitnessEntry(plan, startDate, { kind: 'plan', planKind });
    if (entry === undefined) continue;
    const last = log.at(-1);
    if (last && sameVdot(last.vdot, entry.vdot)) continue;
    const start = entry.basis && entry.basis.date > startDate ? entry.basis.date : startDate;
    log.push({ ...entry, date: notBefore(start, last), seeded: true });
  }
  return log;
}

// The ids of the changes one undo dropped, when after is before with its newest changes undone
function undoneIds(before: ChainState | undefined, after: ChainState): string[] {
  if (before === undefined || before.currentId !== after.currentId) return [];
  const was = before.current.history;
  const now = after.current.history;
  const dropped = was.length - now.length;
  if (dropped <= 0 || !now.every((e, i) => e.id === was[dropped + i]?.id)) return [];
  return was.slice(0, dropped).map((e) => e.id);
}

const sameResult = (a: RaceResult, b: RaceResult | undefined) =>
  b !== undefined &&
  a.distanceM === b.distanceM &&
  a.timeS === b.timeS &&
  a.date === b.date &&
  a.source === b.source;

function causeOf(before: ChainState | undefined, after: ChainState): FitnessCause {
  const planKind = after.current.plan.request.kind;
  if (before === undefined || before.currentId !== after.currentId) {
    return { kind: 'plan', planKind };
  }
  const head = after.current.history[0];
  if (head && !before.current.history.some((e) => e.id === head.id)) {
    return { kind: 'change', label: head.label, changeId: head.id };
  }
  if (after.raceResult !== undefined && !sameResult(after.raceResult, before.raceResult)) {
    return { kind: 'raceResult' };
  }
  return { kind: 'plan', planKind };
}

// The log after a plan write with a known cause: entries of the undone changes go, a new VDOT is
// added, and the oldest entries go past the cap
export function fitnessAfter(
  log: readonly FitnessEntry[],
  plan: Plan,
  cause: FitnessCause,
  today: IsoDate,
  undone: readonly string[] = [],
): FitnessEntry[] {
  const kept = log.filter((e) => e.cause.kind !== 'change' || !undone.includes(e.cause.changeId));
  const last = kept.at(-1);
  const entry = fitnessEntry(plan, notBefore(today, last), cause);
  if (entry === undefined || (last && sameVdot(last.vdot, entry.vdot))) return kept;
  return [...kept, entry].slice(-MAX_FITNESS_ENTRIES);
}

// The log after the chain moved from before to after, with the cause read from the two chains
export function nextFitnessLog(
  log: readonly FitnessEntry[],
  before: ChainState | undefined,
  after: ChainState,
  today: IsoDate,
): FitnessEntry[] {
  return fitnessAfter(
    log,
    after.current.plan,
    causeOf(before, after),
    today,
    undoneIds(before, after),
  );
}
