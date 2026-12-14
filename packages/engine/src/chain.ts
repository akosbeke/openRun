import { addDays, mondayOf } from './dates.js';
import { PlanInvariantError } from './errors.js';
import {
  checkedInput,
  extendPlan,
  isoDate,
  lastDay,
  plannedId,
  trainingWeeks,
} from './operations.js';
import {
  BASE_EXTEND_WEEKS,
  BASE_EXTEND_WHEN_WEEKS_LEFT,
  LEVEL_LIMITS,
  MAX_BASE_WEEKS,
  MAX_RESULTS,
} from './tables.js';
import type { IsoDate, Plan, PlanRequest, RaceResult } from './types.js';
import { validateRequest } from './validate.js';
import { preRaceKm } from './volumes.js';

const isOpenEndedBase = (plan: Plan): boolean =>
  plan.request.kind === 'base' && plan.request.base.weeks === undefined;

// The last day of a plan in a chain: a race plan ends on race day, an open-ended base the day
// before its follower starts
export function chainEnd(plan: Plan, next?: Plan): IsoDate {
  const req = plan.request;
  if (req.kind === 'race') return req.race.date;
  if (next && isOpenEndedBase(plan)) return addDays(next.request.startDate, -1);
  return lastDay(plan);
}

function openEndedBase(plan: Plan, startDate: IsoDate): PlanRequest {
  const { runner, fitness, style, strength } = plan.request;
  // A recovery plan does not hold the weeks before the race; it was sized from their volume
  const ceilingKm =
    plan.request.kind === 'recovery'
      ? (fitness.weeklyVolumeKm ?? LEVEL_LIMITS[runner.level].defaultStartKm)
      : preRaceKm(plan.weeks, runner.level, plan.profile.conversionPace);
  return { kind: 'base', startDate, runner, fitness, style, strength, base: { ceilingKm } };
}

// Drops the oldest results beyond MAX_RESULTS, keeping the order of the rest
function withResult(req: PlanRequest, result: RaceResult | undefined): PlanRequest {
  if (!result) return req;
  const all = [...req.fitness.results, result];
  const newest = [...all].sort((a, b) => b.date.localeCompare(a.date)).slice(0, MAX_RESULTS);
  const results = all.filter((r) => newest.includes(r));
  return { ...req, fitness: { ...req.fitness, results } };
}

// The request for the plan that follows `plan`: the recovery after a race, else the lined-up
// plan, else the plan's own follower, else an open-ended base
export function followOn(
  plan: Plan,
  opts: { lined?: PlanRequest; raceResult?: RaceResult } = {},
): PlanRequest {
  checkedInput(plan);
  const lined = opts.lined && validateRequest(opts.lined);
  return withResult(follower(plan, lined), opts.raceResult);
}

function follower(plan: Plan, lined: PlanRequest | undefined): PlanRequest {
  if (plan.request.kind === 'race') {
    if (!plan.nextPlan) throw new PlanInvariantError('nextPlan', 0, 'race plan has no recovery');
    return plan.nextPlan;
  }
  if (!lined && plan.nextPlan) return plan.nextPlan;
  const start = addDays(mondayOf(chainEnd(plan)), 7);
  if (!lined) return openEndedBase(plan, start);
  return isOpenEndedBase(plan) ? lined : { ...lined, startDate: start };
}

// Throws when `next` cannot follow `current`: it starts by the end of `current`, or reuses one of
// its planned ids
export function checkChain(current: Plan, next: Plan): void {
  const end = chainEnd(current, next);
  for (const week of next.weeks) {
    for (const s of week.sessions) {
      if (s.date <= end) {
        throw new PlanInvariantError('chainStart', week.index, `${s.id} is on or before ${end}`);
      }
    }
  }
  const ids = new Set(
    current.weeks
      .flatMap((w) => w.sessions)
      .filter((s) => s.date <= end)
      .map(plannedId),
  );
  for (const week of next.weeks) {
    for (const s of week.sessions) {
      if (ids.has(plannedId(s))) {
        throw new PlanInvariantError('chainPlannedId', week.index, `${plannedId(s)} is in both`);
      }
    }
  }
}

// Extends an open-ended base plan once fewer than BASE_EXTEND_WHEN_WEEKS_LEFT weeks follow the week
// holding `today`; `full` when it cannot grow any further
export function extendIfDue(
  plan: Plan,
  today: IsoDate,
): { kind: 'notDue' } | { kind: 'extended'; plan: Plan } | { kind: 'full' } {
  checkedInput(plan);
  const monday = mondayOf(isoDate(today, 'today'));
  if (!isOpenEndedBase(plan)) return { kind: 'notDue' };
  const weeksLeft = plan.weeks.filter((w) => w.startDate > monday).length;
  if (weeksLeft >= BASE_EXTEND_WHEN_WEEKS_LEFT) return { kind: 'notDue' };
  if (trainingWeeks(plan) + BASE_EXTEND_WEEKS > MAX_BASE_WEEKS) return { kind: 'full' };
  return { kind: 'extended', plan: extendPlan(plan).proposed };
}
