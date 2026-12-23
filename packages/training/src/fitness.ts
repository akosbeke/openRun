import { MAX_FITNESS_ENTRIES, fitnessEntry } from '@plansays/engine';
import type { FitnessCause, FitnessEntry, IsoDate, Plan } from '@plansays/engine';
import type { ArchivedPlan } from './archive.js';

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
