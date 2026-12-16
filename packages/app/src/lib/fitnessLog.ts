import {
  InvalidRequestError,
  MAX_FITNESS_ENTRIES,
  checkFitnessLog,
  fitnessEntry,
} from '@openrun/engine';
import type { FitnessCause, FitnessEntry, IsoDate, Plan, RaceResult } from '@openrun/engine';
import type { ArchivedPlan } from './archiveStore';
import { describeError } from './planStore';
import type { ChainState, PlanStorage } from './planStore';

export const FITNESS_KEY = 'openrun.fitness';
// A copy of an unreadable log, written when the log is read, before a fresh log replaces it
export const FITNESS_REJECTED_KEY = 'openrun.fitness.rejected';

const SAME_VDOT = 1e-6;

const sameVdot = (a: number, b: number) => Math.abs(a - b) < SAME_VDOT;

// The log's dates never go back, so an entry is dated no earlier than the one before it
const notBefore = (date: IsoDate, last: FitnessEntry | undefined): IsoDate =>
  last && last.date > date ? last.date : date;

// rejected: the stored log was unreadable; kept says whether it was copied aside
export type LoadedFitnessLog =
  | { readonly kind: 'none' }
  | { readonly kind: 'ok'; readonly log: FitnessEntry[] }
  | { readonly kind: 'rejected'; readonly kept: boolean };

export function loadFitnessLog(storage: PlanStorage): LoadedFitnessLog {
  const stored = storage.getItem(FITNESS_KEY);
  if (stored === null) return { kind: 'none' };
  try {
    return { kind: 'ok', log: checkFitnessLog(JSON.parse(stored)) };
  } catch (e) {
    if (!(e instanceof InvalidRequestError || e instanceof SyntaxError)) throw e;
    console.warn(`Ignoring the saved fitness log: ${describeError(e)}`);
    const kept = storage.setItem(FITNESS_REJECTED_KEY, stored);
    if (!kept) console.warn('The unreadable fitness log could not be kept');
    return { kind: 'rejected', kept };
  }
}

export function saveFitnessLog(
  storage: Pick<PlanStorage, 'setItem'>,
  log: readonly FitnessEntry[],
): boolean {
  return storage.setItem(FITNESS_KEY, JSON.stringify(log));
}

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

// The log after the chain moved from before to after: entries of undone changes go, a new VDOT is
// added, and the oldest entries go past the cap
export function nextFitnessLog(
  log: readonly FitnessEntry[],
  before: ChainState | undefined,
  after: ChainState,
  today: IsoDate,
): FitnessEntry[] {
  const undone = new Set(undoneIds(before, after));
  const kept = log.filter((e) => e.cause.kind !== 'change' || !undone.has(e.cause.changeId));
  const last = kept.at(-1);
  const entry = fitnessEntry(after.current.plan, notBefore(today, last), causeOf(before, after));
  if (entry === undefined || (last && sameVdot(last.vdot, entry.vdot))) return kept;
  return [...kept, entry].slice(-MAX_FITNESS_ENTRIES);
}
