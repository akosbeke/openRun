import { homesOfReduced, withPlannedDaysOf } from './acrossweeks.js';
import { rebuiltWeek } from './adjust.js';
import { checkPlan } from './checks.js';
import { withConditions } from './conditions.js';
import { addDays, mondayOf } from './dates.js';
import { EngineError, PlanInvariantError } from './errors.js';
import { carryLogByPlan, runById, runByPlannedId } from './log.js';
import { deepEqual, extendPlan, lastDay, plannedId, sameWorkout } from './operations.js';
import { runDaysOn, sameRunDays, styleOn, unitOn } from './records.js';
import type { IsoDate, Plan, PlanRecord, Session, Week } from './types.js';

type LastingRecord = Extract<PlanRecord, { kind: 'days' | 'style' | 'unit' }>;

const isLasting = (r: PlanRecord): r is LastingRecord =>
  r.kind === 'days' || r.kind === 'style' || r.kind === 'unit';

// The last day with a done run whose workout `before` does not hold
function lastAlteredRun(
  before: Plan,
  current: Plan,
  waiting: readonly string[],
): IsoDate | undefined {
  const done = [
    ...(current.log ?? []).filter((l) => l.status === 'done').map((l) => l.sessionId),
    ...waiting,
  ];
  return done
    .flatMap((id) => runById(current, id) ?? [])
    .filter((s) => {
      const old = runByPlannedId(before, plannedId(s));
      return old === undefined || !sameWorkout(s, old);
    })
    .map((s) => s.date)
    .sort()
    .at(-1);
}

// The days, style and unit of `current` for the weeks before `monday`, those of `before` from it on
function lastingRecords(before: Plan, current: Plan, monday: IsoDate): LastingRecord[] {
  const kept = (current.adjustments ?? []).filter(isLasting).filter((r) => r.from < monday);
  const later = (before.adjustments ?? []).filter(isLasting).filter((r) => r.from > monday);
  if (monday > lastDay(before)) return kept;
  const plan = { ...before, adjustments: kept };
  const days = runDaysOn(before, monday);
  const style = styleOn(before, monday);
  const unit = unitOn(before, monday);
  return [
    ...kept,
    ...(sameRunDays(days, runDaysOn(plan, monday))
      ? []
      : [{ kind: 'days', from: monday, days } as const]),
    ...(deepEqual(style, styleOn(plan, monday))
      ? []
      : [{ kind: 'style', from: monday, style } as const]),
    ...(unit === unitOn(plan, monday) ? [] : [{ kind: 'unit', from: monday, unit } as const]),
    ...later,
  ];
}

// `current` up to and including `day`, `before` after it; the days, style and unit of `before`
// apply from `monday`
function joined(before: Plan, current: Plan, day: IsoDate, monday: IsoDate): Plan {
  const stays = current.weeks.flatMap((w) => w.sessions).filter((s) => s.date <= day);
  // A run moved to a day that stays is not planned a second time on its old day
  const planned = new Set(stays.map(plannedId));
  const reduced = homesOfReduced(before, current, day);
  const week = (w: Week): Week => {
    const now = current.weeks.find((c) => c.startDate === w.startDate);
    if (now === undefined) return w;
    const sessions: Session[] = [
      ...now.sessions.filter((s) => s.date <= day),
      ...w.sessions.filter((s) => s.date > day && !planned.has(plannedId(s))),
    ];
    // Less than planned stays of a session of this week, so the limits must not judge it
    const marked = reduced.has(w.index) && w.adjustment === undefined;
    if (deepEqual(sessions, w.sessions) && !marked) return w;
    return rebuiltWeek(w, sessions, marked || w.startDate <= day ? now.adjustment : undefined);
  };
  const { adjustments, ...rest } = before;
  // An activity record goes with its session, so those up to `day` are those of `current`; the
  // records keep the order they were made in, since replay follows it
  const kept = (current.adjustments ?? []).filter((r) => r.kind === 'activity' && r.date <= day);
  const ordered = (adjustments ?? []).filter((r) => {
    if (isLasting(r)) return false;
    if (r.kind !== 'activity' || r.date > day) return true;
    const at = kept.findIndex((k) => deepEqual(k, r));
    if (at >= 0) kept.splice(at, 1);
    return at >= 0;
  });
  const records = [...ordered, ...kept, ...lastingRecords(before, current, monday)];
  return {
    ...rest,
    weeks: before.weeks.map(week),
    ...(records.length > 0 && { adjustments: records }),
  };
}

// An open-ended base grows on its own, so the plan from before the change can be shorter
function grownTo(end: IsoDate, plan: Plan): Plan {
  const { request } = plan;
  if (request.kind !== 'base' || request.base.weeks !== undefined) return plan;
  let grown = plan;
  while (lastDay(grown) < end) grown = extendPlan(grown).proposed;
  return grown;
}

// A session moved across the day where the plans join is in neither part
function holdsShared(plan: Plan, before: Plan, current: Plan): boolean {
  const ids = (p: Plan) => new Set(p.weeks.flatMap((w) => w.sessions).map(plannedId));
  const held = ids(plan);
  const now = ids(current);
  return [...ids(before)].every((id) => held.has(id) || !now.has(id));
}

const isValid = (plan: Plan): boolean => {
  try {
    checkPlan(plan);
    return true;
  } catch (e) {
    if (e instanceof PlanInvariantError) return false;
    throw e;
  }
};

// Undefined when no way to join the two keeps every done run
function undoneTo(before: Plan, current: Plan, waiting: readonly string[]): Plan | undefined {
  const altered = lastAlteredRun(before, current, waiting);
  if (altered === undefined) return withConditions(carryLogByPlan(before, current));
  const tries: { day: IsoDate; monday: IsoDate }[] = [];
  const sunday = addDays(mondayOf(altered), 6);
  for (let day = altered; day <= sunday; day = addDays(day, 1)) {
    tries.push({ day, monday: mondayOf(day) });
  }
  for (let day = sunday; day <= lastDay(before); day = addDays(day, 7)) {
    tries.push({ day, monday: addDays(day, 1) });
  }
  for (const { day, monday } of tries) {
    const plan = joined(before, current, day, monday);
    if (!holdsShared(plan, before, current)) continue;
    // With its logs, so a logged run keeps the paces it was run at
    const undone = withConditions(carryLogByPlan(plan, current));
    if (isValid(undone)) return undone;
  }
  return undefined;
}

// Whether two done runs of the plan share a planned id, so both logs would land on one run
function doneRunsClash(plan: Plan, waiting: readonly string[]): boolean {
  const done = [...(plan.log ?? []).map((l) => l.sessionId), ...waiting];
  const ids = [...new Set(done)].flatMap((id) => runById(plan, id) ?? []).map(plannedId);
  return new Set(ids).size < ids.length;
}

// Gives `old` back for the days after the last done run that the undone change altered; the
// days up to it stay as they are in `current`. Where the two do not fit together, more of `current`
// stays: to the end of that week day by day, then week by week. The logs follow their runs.
// `waiting`: ids of runs that are done but not logged yet. `since`: the plans from before each change
// made after the one undone, newest first
export function undoPlan(
  old: Plan,
  current: Plan,
  waiting: readonly string[] = [],
  since: readonly Plan[] = [],
): Plan {
  const before = grownTo(lastDay(current), old);
  const asPlanned = withPlannedDaysOf([...since, old], current);
  const undone =
    (doneRunsClash(asPlanned, waiting) ? undefined : undoneTo(before, asPlanned, waiting)) ??
    undoneTo(before, current, waiting);
  if (undone) return undone;
  throw new EngineError('The change cannot be undone without losing a done run', {
    code: 'undo-loses-run',
  });
}
