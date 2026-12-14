import { addDays, mondayOf } from './dates.js';
import { PlanInvariantError } from './errors.js';
import { checkedInput, lastDay, plannedId } from './operations.js';
import { BASE_FROM_PLAN, LEVEL_LIMITS } from './tables.js';
import type { IsoDate, Plan, PlanRequest, RaceResult, Week } from './types.js';
import { validateRequest } from './validate.js';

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

function weekKm(plan: Plan, week: Week): number {
  if (week.plannedDistanceM !== undefined) return week.plannedDistanceM / 1000;
  const pace = plan.profile.conversionPace;
  if (pace === undefined) {
    throw new PlanInvariantError('weekVolume', week.index, 'no distance and no conversion pace');
  }
  return week.plannedDurationS / pace;
}

// The weekly volume the plan built up to, before tapering or racing
function preRaceKm(plan: Plan): number {
  const loaded = plan.weeks.filter(
    (w) =>
      !BASE_FROM_PLAN.skippedPhases.includes(w.phase) &&
      !w.isCutback &&
      !w.sessions.some((s) => s.kind === 'race'),
  );
  const last = loaded.at(-1);
  const floor = LEVEL_LIMITS[plan.request.runner.level].defaultStartKm;
  if (!last) return floor;
  const peak = Math.max(...plan.weeks.map((w) => weekKm(plan, w)));
  return Math.max(Math.round(Math.min(weekKm(plan, last), peak)), floor);
}

function openEndedBase(plan: Plan, startDate: IsoDate): PlanRequest {
  const { runner, fitness, style, strength } = plan.request;
  // A recovery plan does not hold the weeks before the race
  const ceilingKm =
    plan.request.kind === 'recovery' ? LEVEL_LIMITS[runner.level].defaultStartKm : preRaceKm(plan);
  return { kind: 'base', startDate, runner, fitness, style, strength, base: { ceilingKm } };
}

function withResult(req: PlanRequest, result: RaceResult | undefined): PlanRequest {
  if (!result) return req;
  return { ...req, fitness: { ...req.fitness, results: [...req.fitness.results, result] } };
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
