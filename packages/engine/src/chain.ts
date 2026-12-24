import { plannedWeeks } from './acrossweeks.js';
import { slotOf } from './adjust.js';
import { addDays, mondayOf } from './dates.js';
import { PlanInvariantError } from './errors.js';
import { withSessions } from './generate.js';
import {
  checkedInput,
  extendPlan,
  isoDate,
  lastDay,
  plannedId,
  trainingWeeks,
} from './operations.js';
import { sessionId } from './steps.js';
import {
  BASE_EXTEND_WEEKS,
  BASE_EXTEND_WHEN_WEEKS_LEFT,
  LEVEL_LIMITS,
  MAX_BASE_WEEKS,
  MAX_RESULTS,
} from './tables.js';
import type { IsoDate, Plan, PlanRequest, RaceResult, Session } from './types.js';
import { validateRequest } from './validate.js';
import { preRaceKm } from './volumes.js';

export const isOpenEndedBase = (plan: Plan): boolean =>
  plan.request.kind === 'base' && plan.request.base.weeks === undefined;

// The last day of a plan in a chain: a race plan ends on race day, an open-ended base the day
// before its follower starts
export function chainEnd(plan: Plan, next?: Plan): IsoDate {
  const req = plan.request;
  if (req.kind === 'race') return req.race.date;
  if (next && isOpenEndedBase(plan)) return addDays(next.request.startDate, -1);
  return lastDay(plan);
}

// Where the plan after `plan` starts, unless the runner picks the start on an open-ended base
export const followerStartDate = (plan: Plan): IsoDate => addDays(mondayOf(chainEnd(plan)), 7);

// The plan up to and including `end`, to show or to sum: the sessions after it and their logs go,
// and so do the weeks that start after it; undefined when it ends before the plan starts. Not a
// plan to change or store: a week cut short can break the plan checks, such as the long-run share
export function cutPlanAt(plan: Plan, end: IsoDate): Plan | undefined {
  const weeks = plan.weeks
    .filter((w) => w.startDate <= end)
    .map((w) => {
      const sessions = w.sessions.filter((s) => s.date <= end);
      return sessions.length === w.sessions.length ? w : withSessions(w, sessions);
    });
  const last = weeks.at(-1);
  if (last === undefined) return undefined;
  const phases = plan.phases
    .filter((p) => p.startWeek <= last.index)
    .map((p) => ({ ...p, endWeek: Math.min(p.endWeek, last.index) }));
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { log, paceDismissed, skipDismissed, activityDismissed, adjustments, ...rest } = plan;
  const kept = log?.filter((l) => l.date <= end);
  const logged = new Set(kept?.map((l) => l.sessionId));
  // Dated records must fall within the weeks left
  const records = adjustments?.filter((r) => {
    if (r.kind === 'activity') return r.date <= end;
    return (
      (r.kind !== 'days' && r.kind !== 'style' && r.kind !== 'unit') || r.from <= last.startDate
    );
  });
  return {
    ...rest,
    weeks,
    phases,
    ...(kept && { log: kept }),
    ...(records && { adjustments: records }),
    ...(paceDismissed && logged.has(paceDismissed.sessionId) && { paceDismissed }),
    ...(skipDismissed && logged.has(skipDismissed.sessionId) && { skipDismissed }),
  };
}

// The part of `plan` run in its chain: an open-ended base stops where its follower takes over;
// undefined when the follower takes over before the base starts
export function chainPart(plan: Plan, next?: Plan): Plan | undefined {
  if (next === undefined || !isOpenEndedBase(plan)) return plan;
  return cutPlanAt(plan, chainEnd(plan, next));
}

function openEndedBase(plan: Plan, startDate: IsoDate): PlanRequest {
  const { runner, fitness, style, strength } = plan.request;
  // A recovery plan does not hold the weeks before the race; it was sized from their volume
  const ceilingKm =
    plan.request.kind === 'recovery'
      ? (fitness.weeklyVolumeKm ?? LEVEL_LIMITS[runner.level].defaultStartKm)
      : preRaceKm(plannedWeeks(plan), runner.level, plan.profile.conversionPace);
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
  const start = followerStartDate(plan);
  if (!lined) return openEndedBase(plan, start);
  return isOpenEndedBase(plan) ? lined : { ...lined, startDate: start };
}

// `next` with ids that `current` leaves free. A session moved to before `next` starts keeps the planned
// id of a day `next` replaces, and a session of `next` on that day can have it too: that one gets the
// next slot
export function withFreeIds(current: Plan, next: Plan): Plan {
  const end = chainEnd(current, next);
  const sessionsOf = (plan: Plan) => plan.weeks.flatMap((w) => w.sessions);
  const taken = new Set(
    sessionsOf(current)
      .filter((s) => s.date <= end)
      .map(plannedId),
  );
  const free = (s: Session): Session => {
    let slot = slotOf(s.id);
    while (taken.has(sessionId(s.date, s.kind, slot))) slot += 1;
    return { ...s, id: sessionId(s.date, s.kind, slot) };
  };
  if (!sessionsOf(next).some((s) => taken.has(s.id))) return next;
  return { ...next, weeks: next.weeks.map((w) => ({ ...w, sessions: w.sessions.map(free) })) };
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
// holding `today`, but not once it reaches the day its follower `next` takes over; `full` when it
// cannot grow any further
export function extendIfDue(
  plan: Plan,
  today: IsoDate,
  next?: Plan,
): { kind: 'notDue' } | { kind: 'extended'; plan: Plan } | { kind: 'full' } {
  checkedInput(plan);
  const monday = mondayOf(isoDate(today, 'today'));
  if (!isOpenEndedBase(plan)) return { kind: 'notDue' };
  if (next && lastDay(plan) >= chainEnd(plan, next)) return { kind: 'notDue' };
  const weeksLeft = plan.weeks.filter((w) => w.startDate > monday).length;
  if (weeksLeft >= BASE_EXTEND_WHEN_WEEKS_LEFT) return { kind: 'notDue' };
  if (trainingWeeks(plan) + BASE_EXTEND_WEEKS > MAX_BASE_WEEKS) return { kind: 'full' };
  return { kind: 'extended', plan: extendPlan(plan).proposed };
}
