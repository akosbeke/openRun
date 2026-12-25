import {
  carryAcross,
  homeWeek,
  isMovable,
  leftBeforeNewDays,
  missingFrom,
  plannedDate,
  plannedWeeks,
  weeksWithOldRuns,
  weekOn,
  withoutDoubleAdjustments,
} from './acrossweeks.js';
import type { Movable } from './acrossweeks.js';
import {
  applyEasing,
  applyRealign,
  applyTrip,
  isAdjusted,
  realignReach,
  slotOf,
  tripReach,
} from './adjust.js';
import { checkPlan, isLoaded, planWarnings } from './checks.js';
import { withConditions } from './conditions.js';
import { addDays, mondayOf, sameWeek, weekdayOf, windowEnd } from './dates.js';
import { EngineFaultError, InvalidRequestError, PlanInvariantError } from './errors.js';
import { generateWithHorizon, sortSessions, withSessions } from './generate.js';
import type { GenerateOptions } from './generate.js';
import { getTemplate } from './library.js';
import { carryLog, doneDays, isDone, pruneLog, runById } from './log.js';
import { isEarlyWeekRace } from './phases.js';
import { clearForActivity, placeActivity } from './plannedactivity.js';
import type { ProblemDate } from './problem.js';
import { buildProfile } from './profile.js';
import { isWeekScoped, weekOfReason, withWeek } from './reasons.js';
import { checkRecords, checkRunDays, runDaysOn, styleOn, unitOn } from './records.js';
import { isHardRole } from './skeleton.js';
import type { Role } from './skeleton.js';
import { sessionId } from './steps.js';
import { BASE_EXTEND_WEEKS, LEVEL_LIMITS, LOADED_PHASES, MAX_BASE_WEEKS } from './tables.js';
import { easeBesideTuneUps, placeTuneUp } from './tuneup.js';
import type {
  DistanceUnit,
  Fitness,
  IsoDate,
  Plan,
  PlanRecord,
  PlanDiff,
  PlanRequest,
  Proposal,
  RaceResult,
  Reason,
  RunDays,
  RunSession,
  Session,
  Style,
  TuneUpSession,
  Week,
  WeekTotals,
} from './types.js';
import { style as checkStyle, date, distanceUnit, validateRequest } from './validate.js';

export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  return (
    ka.length === kb.length &&
    ka.every(
      (k) =>
        Object.hasOwn(b, k) &&
        deepEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]),
    )
  );
}

// The same training, whatever day it is on and whatever the reasons say
export function sameWorkout(a: Session, b: Session): boolean {
  const workout = (s: Session) => ({ ...s, id: '', date: '', movedFrom: '', why: [] });
  return deepEqual(workout(a), workout(b));
}

function sessionsByDate(plan: Plan): Map<IsoDate, Session[]> {
  const byDate = new Map<IsoDate, Session[]>();
  for (const s of plan.weeks.flatMap((w) => w.sessions)) {
    byDate.set(s.date, [...(byDate.get(s.date) ?? []), s]);
  }
  return byDate;
}

const withoutWhy = (sessions: readonly Session[]): unknown[] =>
  sessions.map((s) => ({ ...s, why: [] }));

export function diffPlans(before: Plan, after: Plan): PlanDiff {
  const was = sessionsByDate(before);
  const now = sessionsByDate(after);
  const dates = [...new Set([...was.keys(), ...now.keys()])].sort();
  return {
    days: dates
      .map((date) => ({ date, before: was.get(date) ?? [], after: now.get(date) ?? [] }))
      .filter((d) => !deepEqual(withoutWhy(d.before), withoutWhy(d.after))),
  };
}

// Each unlogged run's paces follow the heat and altitude records of its day
export function checkedProposal(plan: Plan, changed: Plan): Proposal {
  const proposed = withConditions(pruneLog(changed));
  checkPlan(proposed);
  const before = planWarnings(plan);
  const warnings = planWarnings(proposed).filter((r) => !before.some((b) => deepEqual(b, r)));
  return { proposed, diff: diffPlans(plan, proposed), warnings };
}

// A stored plan is input like any other: one that fails its own checks is rejected before use
export function checkedInput(plan: Plan): void {
  try {
    checkPlan(plan);
  } catch (e) {
    if (e instanceof PlanInvariantError) throw new InvalidRequestError('plan', e.message);
    throw e;
  }
}

export const trainingWeeks = (plan: Plan): number => plan.weeks.filter((w) => w.index >= 1).length;

export function lastDay(plan: Plan): IsoDate {
  const last = plan.weeks.at(-1);
  if (!last) throw new InvalidRequestError('plan', 'has no weeks');
  return addDays(mondayOf(last.startDate), 6);
}

export function isoDate(v: unknown, field: string, named?: ProblemDate): IsoDate {
  date(v, field, named);
  return v as IsoDate;
}

// The Monday a lasting change starts on: today or later, within the plan and after every done run
export function changeStart(
  plan: Plan,
  value: unknown,
  today: IsoDate,
  waiting: readonly string[],
): IsoDate {
  const from = isoDate(value, 'change.from', 'start');
  if (weekdayOf(from) !== 'mon')
    throw new InvalidRequestError('change.from', 'must be a Monday', { code: 'not-monday' });
  if (from < isoDate(today, 'today')) {
    throw new InvalidRequestError('change.from', 'must be today or later', {
      code: 'date-past',
      params: { date: 'start' },
    });
  }
  if (from < (plan.weeks[0] as Week).startDate || from > lastDay(plan)) {
    throw new InvalidRequestError('change.from', 'must fall within the plan', {
      code: 'date-outside-plan',
      params: { date: 'start' },
    });
  }
  if ([...doneDays(plan, waiting)].some((day) => day >= from)) {
    throw new InvalidRequestError('change.from', 'must be after the last logged run', {
      code: 'start-before-log',
    });
  }
  return from;
}

// Regenerates for a lasting change; a repeated week is reported as `what` the plan cannot change
export function regenerateLasting(
  plan: Plan,
  from: IsoDate,
  changes: PlanChanges,
  what: 'days' | 'style' | 'unit',
): Plan {
  try {
    return regenerateFrom(plan, from, changes);
  } catch (e) {
    if (e instanceof InvalidRequestError && e.field === 'plan.weeks') {
      throw new InvalidRequestError(
        'plan.weeks',
        `a plan with a repeated week cannot change its ${what}`,
        { code: 'repeated-week', params: { what } },
      );
    }
    throw e;
  }
}

// Plan-wide warnings come from `fresh`; a week's warnings come from the plan that built it
function mergeWarnings(old: Plan, fresh: Plan, fromFresh: (week: number) => boolean): Reason[] {
  return [
    ...fresh.warnings.filter((r) => weekOfReason(r) === undefined),
    ...old.warnings.filter((r) => {
      const week = weekOfReason(r);
      return week !== undefined && !fromFresh(week);
    }),
    ...fresh.warnings.filter((r) => {
      const week = weekOfReason(r);
      return week !== undefined && fromFresh(week);
    }),
  ];
}

// A new result changes paces, never the volume plan: the old plan's volume anchors stay pinned.
// The pinned pace comes from the validated request, never from the stored profile.
function anchoredFitness(before: PlanRequest, changed: Fitness): Fitness {
  const pinned = before.fitness.conversionPace ?? buildProfile(before).profile.conversionPace;
  if (
    changed.weeklyVolumeKm !== before.fitness.weeklyVolumeKm ||
    changed.longestRunKm !== before.fitness.longestRunKm ||
    (changed.conversionPace !== undefined && changed.conversionPace !== pinned)
  ) {
    throw new InvalidRequestError('fitness', 'a volume change needs a new plan');
  }
  return { ...changed, ...(pinned !== undefined && { conversionPace: pinned }) };
}

const planWide = (plan: Plan): Reason[] =>
  plan.warnings.filter((r) => weekOfReason(r) === undefined);

// Consecutive weeks that run on the same days
function byDays(plan: Plan, weeks: readonly Week[]): { days: RunDays; weeks: Week[] }[] {
  const groups: { days: RunDays; weeks: Week[] }[] = [];
  for (const w of weeks) {
    const days = runDaysOn(plan, w.startDate);
    const group = groups.at(-1);
    if (group && deepEqual(group.days, days)) group.weeks.push(w);
    else groups.push({ days, weeks: [w] });
  }
  return groups;
}

// What a week's Sunday holds, as the layout of the next week sees it. A hard run moved off it still
// counts, as it can come back. `planned` is the week as it was planned
function sundayRole(w: Week, planned: Week): Role {
  const sunday = addDays(mondayOf(w.startDate), 6);
  const held = w.sessions.filter((s) => s.date === sunday);
  if (held.some((s) => s.kind === 'race' || s.kind === 'tuneUp')) return 'race';
  const roles = [...held, ...planned.sessions.filter((s) => plannedDate(s) === sunday)]
    .filter((s): s is RunSession => s.kind === 'run')
    .map((s) => getTemplate(s.templateId).role);
  return roles.find(isHardRole) ?? roles[0] ?? 'rest';
}

// A plan on `days` that continues from the weeks `before` it. It is told the Sunday before its
// first week. Once any days record is in effect, it grows from the last loaded week by at most the
// level's growth per loaded week, so more runs never jump the volume.
function continued(
  plan: Plan,
  before: readonly Week[],
  request: PlanRequest,
  days: RunDays,
  horizon: number | undefined,
): Plan {
  const last = before.at(-1);
  const groupStart = last ? addDays(mondayOf(last.startDate), 7) : request.startDate;
  const changed = (plan.adjustments ?? []).some((a) => a.kind === 'days' && a.from <= groupStart);
  // A kept week counts what the stored plan planned in it. A rebuilt one is no longer the stored
  // week, and plans its runs again, so it counts only its own
  const planned = plannedWeeks(plan);
  const exempt = weeksWithOldRuns(plan);
  const counted = before.flatMap((w, i) => {
    if (w !== plan.weeks[i]) return [w];
    return exempt.has(w.index) ? [] : [planned[i] as Week];
  });
  const reference = changed ? counted.filter(isLoaded).at(-1) : undefined;
  const at = before.length - 1;
  const lastPlanned = (last === plan.weeks[at] ? planned[at] : last) as Week;
  const onDays = { ...request, runner: { ...request.runner, ...days } };
  // Weeks past the stored plan keep the style and unit of its last week
  const startOf = (index: number): IsoDate =>
    (plan.weeks.find((w) => w.index === index) ?? (plan.weeks.at(-1) as Week)).startDate;
  const options: GenerateOptions = {
    partial: true,
    styleOn: (i) => styleOn(plan, startOf(i)),
    unitOn: (i) => unitOn(plan, startOf(i)),
    ...(last && {
      previousSunday: (i) => (i === last.index + 1 ? sundayRole(last, lastPlanned) : undefined),
    }),
  };
  // The uncapped plan has the same phases and cutbacks, also past the end of the stored plan
  const uncapped = generateWithHorizon(onDays, horizon, options);
  if (!reference) return uncapped;
  const loadedSince = (index: number): number =>
    uncapped.weeks.filter(
      (w) =>
        w.index > reference.index &&
        w.index <= index &&
        LOADED_PHASES.includes(w.phase) &&
        !w.isCutback,
    ).length;
  const growth = 1 + LEVEL_LIMITS[request.runner.level].maxGrowth;
  return generateWithHorizon(onDays, horizon, {
    ...options,
    ceilingS: (i) => reference.plannedDurationS * growth ** loadedSince(i),
  });
}

// `weeksAgain` has the weeks of `plan` from `monday` on made again: applies the tune-ups and the
// records of `plan` to them
function withRecords(plan: Plan, weeksAgain: Plan, monday: IsoDate): Plan {
  const fromMonday = (day: IsoDate): boolean => day >= monday;
  // A tune-up's easing reaches 7 days past it, so one just before the new weeks is re-applied too
  const spliced = plan.weeks
    .flatMap((w) => w.sessions)
    .filter((s): s is TuneUpSession => s.kind === 'tuneUp' && s.date >= addDays(monday, -7))
    .reduce(
      (p, { date, distanceM, name, targetTimeS, goal }) =>
        placeTuneUp(
          p,
          {
            date,
            distanceM,
            ...(name !== undefined && { name }),
            ...(goal && { goalTimeS: targetTimeS }),
          },
          fromMonday,
        ),
      weeksAgain,
    );
  // In the order the runner made the changes: each one sees the runs the earlier ones left
  return (plan.adjustments ?? []).reduce((p, record, i, records) => {
    // Placing an activity checks the plan, which must not list those that are yet to be placed
    const listed = (r: PlanRecord, at: number): boolean =>
      at <= i || r.kind !== 'activity' || !fromMonday(r.date);
    const soFar: Plan = { ...p, adjustments: records.filter(listed) };
    if (record.kind === 'activity' && fromMonday(record.date)) {
      return { ...placeActivity(soFar, record, fromMonday), adjustments: records };
    }
    // An activity the Sunday before sits in a kept week, next to the new Monday
    if (record.kind === 'activity' && record.date === addDays(monday, -1)) {
      return { ...clearForActivity(soFar, record, fromMonday), adjustments: records };
    }
    if (record.kind === 'away' && tripReach(plan, record.trip) >= monday) {
      return applyTrip(p, record.trip, fromMonday);
    }
    if (record.kind === 'easing' && windowEnd(record.window) >= monday) {
      return applyEasing(p, record.window, fromMonday);
    }
    if (record.kind === 'realign' && realignReach(plan, record) >= monday) {
      return applyRealign(p, record, fromMonday);
    }
    return p;
  }, spliced);
}

// The plan with the weeks from `monday` on as its request and records give them
function madeAgain(plan: Plan, monday: IsoDate): Plan {
  const kept = plan.weeks.filter((w) => w.startDate < monday);
  const before = validateRequest(plan.request);
  const request = { ...before, fitness: anchoredFitness(before, before.fitness) };
  const horizon = request.kind === 'base' ? trainingWeeks(plan) : undefined;
  const fresh = continued(plan, kept, request, runDaysOn(plan, monday), horizon);
  return { ...plan, weeks: [...kept, ...fresh.weeks.slice(kept.length)] };
}

// The sessions of the week of `monday` that a trip or tune-up race removed in the week before, where
// they had been moved. A trip with easy running still removes strength. Only the mark on their own
// week shows it, so that week is made once more as `stored` planned it.
function removedAcross(stored: Plan, monday: IsoDate): Movable[] {
  const home = weekOn(stored, monday);
  const inWeekBefore = (from: IsoDate, to: IsoDate): boolean =>
    from < monday && to >= addDays(monday, -7);
  const cleared =
    (stored.adjustments ?? []).some(
      (r) => r.kind === 'away' && inWeekBefore(r.trip.start, r.trip.end),
    ) ||
    stored.weeks.some((w) =>
      w.sessions.some((s) => s.kind === 'tuneUp' && inWeekBefore(s.date, s.date)),
    );
  if (!home?.adjustment || !cleared) return [];
  const again = madeAgain(stored, monday);
  // A run moved out of that week is in it again, so the weeks before must not have it too
  const once = again.weeks.map((w) =>
    w.startDate < monday
      ? withSessions(
          w,
          w.sessions.filter((s) => plannedDate(s) < monday),
        )
      : w,
  );
  const expected = withRecords(stored, { ...again, weeks: once }, monday);
  const held = plannedWeeks(stored).find((w) => w.index === home.index) as Week;
  const missing = missingFrom(held, weekOn(expected, monday) as Week).map(plannedId);
  // As planned, before the records eased them
  return (weekOn(again, monday) as Week).sessions
    .filter(isMovable)
    .filter((s) => missing.includes(plannedId(s)));
}

type PlanChanges = {
  readonly fitness?: Fitness;
  readonly days?: RunDays;
  readonly style?: Style;
  readonly unit?: DistanceUnit;
};

// `changes.days`, `changes.style` and `changes.unit` replace the records of their kind from the
// regeneration Monday on with one record
export function regenerateFrom(stored: Plan, fromDate: IsoDate, changes: PlanChanges): Plan {
  if (typeof changes !== 'object' || changes === null) {
    throw new InvalidRequestError('changes', 'must be an object');
  }
  isoDate(fromDate, 'fromDate');
  // Changes apply from a week boundary: a split week would join two different layouts
  const monday = mondayOf(fromDate) === fromDate ? fromDate : addDays(mondayOf(fromDate), 7);
  if (monday > lastDay(stored)) {
    throw new InvalidRequestError('fromDate', 'leaves no week of the plan to regenerate');
  }
  if (
    (changes.days !== undefined || changes.style !== undefined || changes.unit !== undefined) &&
    monday < (stored.weeks[0] as Week).startDate
  ) {
    throw new InvalidRequestError('fromDate', 'must fall within the plan');
  }
  try {
    checkRecords(stored);
  } catch (e) {
    if (e instanceof InvalidRequestError) {
      throw new InvalidRequestError('plan', `${e.field} ${e.message}`, e.problem);
    }
    throw e;
  }
  checkedInput(stored);
  const days =
    changes.days === undefined
      ? undefined
      : checkRunDays(changes.days, stored.request.kind, 'changes.days');
  const style =
    changes.style === undefined ? undefined : checkStyle(changes.style, 'changes.style');
  const unit = changes.unit === undefined ? undefined : distanceUnit(changes.unit, 'changes.unit');
  const lasting: PlanRecord[] = [
    ...(days ? [{ kind: 'days', from: monday, days } as const] : []),
    ...(style ? [{ kind: 'style', from: monday, style } as const] : []),
    ...(unit ? [{ kind: 'unit', from: monday, unit } as const] : []),
  ];
  // A lasting change replaces the records of its kind from its Monday on
  const superseded = (a: PlanRecord): boolean =>
    lasting.some((l) => l.kind === a.kind) && 'from' in a && a.from >= monday;
  const plan: Plan =
    lasting.length > 0
      ? {
          ...stored,
          adjustments: [...(stored.adjustments ?? []).filter((a) => !superseded(a)), ...lasting],
        }
      : stored;
  const before = validateRequest(plan.request);
  const merged = validateRequest({
    ...before,
    ...(changes.fitness !== undefined && { fitness: changes.fitness }),
  });
  const request = { ...merged, fitness: anchoredFitness(before, merged.fitness) };
  const horizon = request.kind === 'base' ? trainingWeeks(plan) : undefined;
  const weeks = plan.weeks.filter((w) => w.startDate < monday);
  const wide = weeks.length > 0 ? planWide(plan) : [];
  const scoped = plan.warnings.filter((r) => {
    const week = weekOfReason(r);
    return week !== undefined && weeks.some((w) => w.index === week);
  });
  // A plan lined up behind another can hold a later slot, as the plan before it took the first
  const laterSlots = new Map(
    plan.weeks
      .flatMap((w) => w.sessions)
      .filter((s) => s.kind !== 'activity' && slotOf(s.id) > 1)
      .map((s) => [`${plannedDate(s)}-${s.kind}`, slotOf(s.id)]),
  );
  const withStoredSlots = (week: Week): Week =>
    laterSlots.size === 0
      ? week
      : {
          ...week,
          sessions: week.sessions.map((s) => {
            const slot = laterSlots.get(`${s.date}-${s.kind}`);
            return slot === undefined ? s : { ...s, id: sessionId(s.date, s.kind, slot) };
          }),
        };
  // Weeks in a row that share their days come from one plan generated on those days
  let fresh: Plan | undefined;
  for (const group of byDays(plan, plan.weeks.slice(weeks.length))) {
    fresh = continued(plan, weeks, request, group.days, horizon);
    // A repeated week lengthens the stored plan beyond what its request regenerates
    if (fresh.weeks.length !== plan.weeks.length) {
      throw new InvalidRequestError('plan.weeks', 'has a repeated week');
    }
    for (const old of group.weeks) {
      const next = fresh.weeks.find((w) => w.index === old.index);
      if (next?.startDate !== old.startDate) {
        throw new InvalidRequestError('plan', 'its weeks do not match the regenerated plan');
      }
      weeks.push(withStoredSlots(next));
    }
    for (const r of planWide(fresh)) {
      if (!wide.some((w) => deepEqual(w, r))) wide.push(r);
    }
    scoped.push(
      ...fresh.warnings.filter((r) => group.weeks.some((w) => w.index === weekOfReason(r))),
    );
  }
  if (!fresh) throw new EngineFaultError('no-week-group', 'No week group to regenerate');
  const removed = removedAcross(stored, monday);
  // The latest group's plan gives the rest; the stored request keeps its own days
  // The replays below read the week's unit from the records
  const regenerated: Plan = {
    ...fresh,
    request,
    weeks: carryAcross(plan, weeks, monday, removed),
    warnings: [...wide, ...scoped],
    ...(plan.adjustments && { adjustments: plan.adjustments }),
  };
  const replayed = withoutDoubleAdjustments(plan, withRecords(plan, regenerated, monday), monday);
  // After the logs are carried: a logged run keeps the paces it was run at
  const result = withConditions(
    carryLog(
      {
        ...replayed,
        ...(replayed.nextPlan && {
          nextPlan: { ...replayed.nextPlan, style: styleOn(plan, lastDay(plan)) },
        }),
      },
      plan,
    ),
  );
  checkPlan(result);
  return result;
}

// Errors about the result name the caller's argument, not the request field it lands in
function validatedFitness(request: PlanRequest, result: RaceResult): Fitness {
  const field = 'fitness.results[0]';
  try {
    return validateRequest({ ...request, fitness: { ...request.fitness, results: [result] } })
      .fitness;
  } catch (e) {
    if (e instanceof InvalidRequestError && e.field.startsWith(field)) {
      throw new InvalidRequestError(`result${e.field.slice(field.length)}`, e.message, e.problem);
    }
    throw e;
  }
}

// New paces from the Monday after the result, after `notBefore` and after every done run, so they
// never change a run that is done
export function recalibrate(
  plan: Plan,
  result: RaceResult,
  notBefore?: IsoDate,
  waiting: readonly string[] = [],
): Proposal {
  checkedInput(plan);
  if (plan.request.kind === 'runWalk') {
    throw new InvalidRequestError('kind', 'a run/walk plan has no paces to recalibrate', {
      code: 'no-paces',
    });
  }
  const fitness = validatedFitness(plan.request, result);
  const [validated] = fitness.results as [RaceResult];
  let fromDate = addDays(mondayOf(validated.date), 7);
  if (fromDate > lastDay(plan)) {
    throw new InvalidRequestError('result.date', 'leaves no week of the plan to recalibrate', {
      code: 'no-week-left',
      params: { after: 'result' },
    });
  }
  const after = [
    ...(notBefore === undefined ? [] : [isoDate(notBefore, 'notBefore')]),
    ...doneDays(plan, waiting),
  ];
  for (const day of after) {
    const floor = addDays(mondayOf(day), 7);
    if (floor > lastDay(plan)) {
      throw new InvalidRequestError('notBefore', 'leaves no week of the plan to recalibrate', {
        code: 'no-week-left',
        params: { after: 'today' },
      });
    }
    if (floor > fromDate) fromDate = floor;
  }
  const proposed = regenerateFrom(plan, fromDate, { fitness });
  return { proposed, diff: diffPlans(plan, proposed), warnings: [] };
}

export function relocated(s: Session, date: IsoDate): Session {
  const prefix = `${s.date}-${s.kind}-`;
  const suffix = s.id.slice(prefix.length);
  if (!s.id.startsWith(prefix) || !/^\d+$/.test(suffix)) {
    throw new InvalidRequestError('plan', 'holds a session id the engine did not make');
  }
  const slot = Number(suffix);
  return { ...s, date, id: sessionId(date, s.kind, slot) };
}

// A session's id on its planned day: it stays the same however the session moves
export function plannedId(s: Session): string {
  return (s.kind === 'run' || s.kind === 'strength') && s.movedFrom !== undefined
    ? relocated(s, s.movedFrom).id
    : s.id;
}

// The days after `weekEnd` move on a week, and with them the planned day of a session, wherever it is
const plannedLater = <S extends Session>(s: S, weekEnd: IsoDate): S =>
  isMovable(s) && s.movedFrom !== undefined && s.movedFrom > weekEnd
    ? { ...s, movedFrom: addDays(s.movedFrom, 7) }
    : s;

const movedWeek = (w: Week, weekEnd: IsoDate): Week => ({
  ...w,
  index: w.index + 1,
  startDate: addDays(w.startDate, 7),
  sessions: w.sessions.map((s) => plannedLater(relocated(s, addDays(s.date, 7)), weekEnd)),
});

// The sessions planned for a week, for its copy: one that crossed a week is back on its planned day.
// Where another session has that day now, all are on their planned days.
function asPlannedWeek(w: Week): Week {
  const isHere = (s: Session): boolean => sameWeek(s.date, w.startDate);
  if (w.sessions.every(isHere)) return w;
  const onPlannedDay = (s: Session): Session =>
    isMovable(s) && s.movedFrom !== undefined ? movedTo(s, s.movedFrom) : s;
  const sessions = w.sessions.map((s) => (isHere(s) ? s : onPlannedDay(s)));
  const clash = new Set(sessions.map((s) => `${s.date} ${s.kind}`)).size < sessions.length;
  return withSessions(w, clash ? w.sessions.map(onPlannedDay) : sessions);
}

// The copy without a mark that came from a session it does not hold. The mark of a trip stays, as a
// trip also removes sessions
function withOwnMark(copy: Week): Week {
  const { adjustment, ...unmarked } = copy;
  if (adjustment !== 'shortened' && adjustment !== 'easing') return copy;
  return copy.sessions.some(isAdjusted) ? copy : unmarked;
}

// A planned activity belongs to its date: no copy of a week repeats it
const withoutActivities = (w: Week): Week => ({
  ...w,
  sessions: w.sessions.filter((s) => s.kind !== 'activity'),
});

// Activities of later weeks stay on their dates, in the week that now holds each date
function withActivitiesOnTheirDates(weeks: Week[], activities: readonly Session[]): Week[] {
  return weeks.map((w) => {
    const here = activities.filter(
      (a) => a.date >= w.startDate && a.date <= addDays(w.startDate, 6),
    );
    return here.length === 0 ? w : { ...w, sessions: sortSessions([...w.sessions, ...here]) };
  });
}

// Warnings of later weeks move on one week; the repeated week's warnings apply to its copy too
function repeatedWarnings(warnings: readonly Reason[], weekIndex: number): Reason[] {
  return warnings.flatMap((r) => {
    if (!isWeekScoped(r) || r.params.week < weekIndex) return [r];
    const next = withWeek(r, r.params.week + 1);
    return r.params.week > weekIndex ? [next] : [r, next];
  });
}

// A record dated after the repeated week moves on a week with that week's sessions
function movedRecord(r: PlanRecord, weekEnd: IsoDate): PlanRecord {
  if ('from' in r) return r.from > weekEnd ? { ...r, from: addDays(r.from, 7) } : r;
  if (r.kind === 'activity') return r;
  if (r.kind === 'heat') return r.date > weekEnd ? { ...r, date: addDays(r.date, 7) } : r;
  if (r.kind === 'away') {
    const { start, end } = r.trip;
    return start > weekEnd
      ? { ...r, trip: { ...r.trip, start: addDays(start, 7), end: addDays(end, 7) } }
      : r;
  }
  const { start } = r.window;
  return start > weekEnd ? { ...r, window: { ...r.window, start: addDays(start, 7) } } : r;
}

// A log entry dated after the repeated week moves on a week with its session
function movedLog(
  plan: Plan,
  weekEnd: IsoDate,
): Pick<Plan, 'log' | 'paceDismissed' | 'skipDismissed'> {
  const ids = new Map<string, string>();
  const log = plan.log?.map((entry) => {
    if (entry.date <= weekEnd) return entry;
    const date = addDays(entry.date, 7);
    const sessionId = relocated(runById(plan, entry.sessionId) as RunSession, date).id;
    ids.set(entry.sessionId, sessionId);
    return { ...entry, sessionId, date };
  });
  const moved = <D extends { sessionId: string }>(d: D): D => ({
    ...d,
    sessionId: ids.get(d.sessionId) ?? d.sessionId,
  });
  const { paceDismissed, skipDismissed } = plan;
  return {
    ...(log && { log }),
    ...(paceDismissed !== undefined && { paceDismissed: moved(paceDismissed) }),
    ...(skipDismissed !== undefined && { skipDismissed: moved(skipDismissed) }),
  };
}

export function repeatWeek(plan: Plan, weekIndex: number): Proposal {
  checkedInput(plan);
  if (plan.request.kind !== 'runWalk') {
    throw new InvalidRequestError('kind', 'only a run/walk plan can repeat a week');
  }
  const at =
    Number.isInteger(weekIndex) && weekIndex >= 1
      ? plan.weeks.findIndex((w) => w.index === weekIndex)
      : -1;
  if (at < 0) throw new InvalidRequestError('weekIndex', 'is not a week of the plan');
  const { startDate } = plan.weeks[at] as Week;
  const weekEnd = addDays(startDate, 6);
  const copied = withOwnMark(asPlannedWeek(withoutActivities(plannedWeeks(plan)[at] as Week)));
  const proposed: Plan = withConditions({
    ...plan,
    phases: plan.phases.map((p) => ({
      ...p,
      startWeek: p.startWeek > weekIndex ? p.startWeek + 1 : p.startWeek,
      endWeek: p.endWeek >= weekIndex ? p.endWeek + 1 : p.endWeek,
    })),
    weeks: withActivitiesOnTheirDates(
      [
        ...plan.weeks.slice(0, at + 1).map((w) => ({
          ...w,
          sessions: w.sessions.map((s) => plannedLater(s, weekEnd)),
        })),
        movedWeek(copied, addDays(startDate, -1)),
        ...plan.weeks.slice(at + 1).map((w) => movedWeek(withoutActivities(w), weekEnd)),
      ],
      plan.weeks.slice(at + 1).flatMap((w) => w.sessions.filter((s) => s.kind === 'activity')),
    ),
    warnings: repeatedWarnings(plan.warnings, weekIndex),
    ...(plan.adjustments && {
      adjustments: plan.adjustments.map((r) => movedRecord(r, weekEnd)),
    }),
    ...(plan.nextPlan && {
      nextPlan: { ...plan.nextPlan, startDate: addDays(plan.nextPlan.startDate, 7) },
    }),
    ...movedLog(plan, weekEnd),
  });
  checkPlan(proposed);
  return { proposed, diff: diffPlans(plan, proposed), warnings: [] };
}

export function extendPlan(plan: Plan): Proposal {
  checkedInput(plan);
  const request = validateRequest(plan.request);
  if (request.kind !== 'base' || request.base.weeks !== undefined) {
    throw new InvalidRequestError('kind', 'only an open-ended base plan can be extended');
  }
  const current = trainingWeeks(plan);
  if (current + BASE_EXTEND_WEEKS > MAX_BASE_WEEKS) {
    throw new InvalidRequestError('plan', `a base plan cannot grow past ${MAX_BASE_WEEKS} weeks`);
  }
  const days = runDaysOn(plan, (plan.weeks.at(-1) as Week).startDate);
  const longer = continued(plan, plan.weeks, request, days, current + BASE_EXTEND_WEEKS);
  const extended: Plan = withConditions({
    ...plan,
    openEnded: longer.openEnded,
    phases: longer.phases,
    weeks: [...plan.weeks, ...longer.weeks.filter((w) => w.index > current)],
    warnings: mergeWarnings(plan, longer, (week) => week > current),
  });
  checkPlan(extended);
  return { proposed: extended, diff: diffPlans(plan, extended), warnings: [] };
}

// The first planned date stays across repeated moves; landing back on it clears the marker
function movedTo(s: Movable, date: IsoDate): Movable {
  const original = plannedDate(s);
  const next = relocated(s, date) as Movable;
  if (date !== original) return { ...next, movedFrom: original };
  return Object.fromEntries(Object.entries(next).filter(([k]) => k !== 'movedFrom')) as Movable;
}

// A session moved out of its week before the days changed stays as it was while it is in the weeks
// before. Back in its own week, or past it, it is what that week now plans: its old size or type
// could clash with the new layout.
function asPlannedNow(plan: Plan, s: Movable, toDate: IsoDate): Movable {
  if (isAdjusted(s)) return s;
  const home = homeWeek(plan, s);
  if (toDate < home.startDate || !leftBeforeNewDays(plan, s, home)) return s;
  const again = madeAgain(plan, home.startDate);
  // A repeated week lengthens the plan beyond what its request makes
  if (again.weeks.length !== plan.weeks.length) return s;
  const planned = (weekOn(again, home.startDate) as Week).sessions
    .filter(isMovable)
    .find((x) => x.kind === s.kind && x.date === s.movedFrom);
  return planned ? { ...planned, id: s.id, date: s.date, movedFrom: planned.date } : s;
}

// The run and the strength session planned with it, not one it shares the day with since a move
const plannedWith = (run: Movable, day: readonly Movable[]): Movable[] =>
  day.filter((s) => plannedDate(s) === plannedDate(run));

// Whether the date lies in the week the session was planned in, the one before or the one after
export function inMoveRange(plan: Plan, session: Session, date: IsoDate): boolean {
  const week = weekOn(plan, date);
  return week !== undefined && Math.abs(week.index - homeWeek(plan, session).index) <= 1;
}

// What a move takes to the new day, and what it sends back in exchange. recorded: a recorded run
// makes the move, not the runner
function movers(
  plan: Plan,
  session: Movable,
  toDate: IsoDate,
  recorded: boolean,
): { readonly going: readonly Movable[]; readonly returning: readonly Movable[] } {
  const on = (date: IsoDate): Movable[] =>
    (weekOn(plan, date)?.sessions ?? []).filter(
      (s): s is Movable => isMovable(s) && s.date === date,
    );
  const here = on(session.date);
  const there = on(toDate);
  // Two runs swap, but a run joins a day with only strength
  const going = session.kind === 'run' ? plannedWith(session, here) : [session];
  const otherRun = session.kind === 'run' ? there.find((s) => s.kind === 'run') : undefined;
  const returning = otherRun ? plannedWith(otherRun, there) : [];
  // A day holds one strength session, so where both days have one, they move together or not at all
  const isStrength = (s: Movable): boolean => s.kind === 'strength';
  const strengthsMeet =
    here.some(isStrength) && there.some(isStrength) && [...going, ...returning].some(isStrength);
  // Only the runner swaps sessions across weeks
  if (strengthsMeet && recorded && weekOn(plan, session.date) !== weekOn(plan, toDate)) {
    const runsOnly = (day: readonly Movable[]): Movable[] => day.filter((s) => !isStrength(s));
    return { going: runsOnly(going), returning: runsOnly(returning) };
  }
  const moving = (day: readonly Movable[], chosen: readonly Movable[]): Movable[] =>
    day.filter((s) => chosen.includes(s) || (strengthsMeet && isStrength(s)));
  return { going: moving(here, going), returning: moving(there, returning) };
}

const sessionById = (plan: Plan, id: string): Session | undefined =>
  plan.weeks.flatMap((w) => w.sessions).find((s) => s.id === id);

// The session, or why it cannot move to any day
function movableSession(
  plan: Plan,
  sessionId: string,
  waiting: readonly string[],
): Movable | InvalidRequestError {
  const session = sessionById(plan, sessionId);
  if (!session)
    return new InvalidRequestError('sessionId', 'is not a session of the plan', {
      code: 'session-not-in-plan',
    });
  if (session.kind === 'tuneUp') {
    return new InvalidRequestError('sessionId', 'a tune-up race cannot move', {
      code: 'move-tune-up',
    });
  }
  if (session.kind === 'activity') {
    return new InvalidRequestError(
      'sessionId',
      'a planned activity cannot move; remove it and add it again',
      { code: 'move-activity' },
    );
  }
  if (!isMovable(session))
    return new InvalidRequestError('sessionId', 'a race cannot move', { code: 'move-race' });
  if (isDone(plan, sessionId, waiting)) {
    return new InvalidRequestError('sessionId', 'a logged session cannot move', {
      code: 'move-logged',
    });
  }
  return session;
}

// Why the session cannot move to the day, or undefined when it can
function dayRefusal(
  plan: Plan,
  session: Movable,
  toDate: IsoDate,
  waiting: readonly string[],
  recorded = false,
): InvalidRequestError | undefined {
  if (toDate === session.date) {
    return new InvalidRequestError('toDate', 'is where the session already is', {
      code: 'move-same-day',
    });
  }
  const target = weekOn(plan, toDate);
  if (!target || !inMoveRange(plan, session, toDate)) {
    return new InvalidRequestError(
      'toDate',
      'must be in the week the session was planned in, the one before or the one after',
      { code: 'move-other-week' },
    );
  }
  const race = target.sessions.find((s) => s.kind === 'race');
  if (race && isEarlyWeekRace(race.date) && target !== weekOn(plan, session.date)) {
    return new InvalidRequestError('toDate', 'is in a week that holds only the race', {
      code: 'move-race-week',
    });
  }
  if (race && toDate >= race.date) {
    return new InvalidRequestError('toDate', 'must be before the race', {
      code: 'move-past-race',
    });
  }
  if (target.sessions.some((s) => s.kind === 'tuneUp' && s.date === toDate)) {
    return new InvalidRequestError('toDate', 'is a tune-up race day', { code: 'move-on-tune-up' });
  }
  const { going, returning } = movers(plan, session, toDate, recorded);
  if (returning.some((s) => isDone(plan, s.id, waiting))) {
    return new InvalidRequestError('toDate', 'holds a logged session', { code: 'move-on-logged' });
  }
  if (
    !going.every((s) => inMoveRange(plan, s, toDate)) ||
    !returning.every((s) => inMoveRange(plan, s, session.date))
  ) {
    return new InvalidRequestError(
      'toDate',
      'swaps with a session that would leave the weeks around its planned one',
      { code: 'move-other-week' },
    );
  }
  return undefined;
}

// The days moveSession accepts, in order; past days are the caller's to drop. until, waiting: as
// there. Doesn't check the plan, as a page asks this for every session it shows. Throws when no week
// holds the session's planned day, so it takes the whole plan, not one cut by cutPlanAt
export function moveDays(
  plan: Plan,
  sessionId: string,
  until?: IsoDate,
  waiting: readonly string[] = [],
): IsoDate[] {
  if (until !== undefined) isoDate(until, 'until');
  const session = movableSession(plan, sessionId, waiting);
  if (session instanceof InvalidRequestError) return [];
  const monday = mondayOf(homeWeek(plan, session).startDate);
  return Array.from({ length: 21 }, (_, i) => addDays(monday, i - 7)).filter(
    (day) => (until === undefined || day <= until) && !dayRefusal(plan, session, day, waiting),
  );
}

const totalsOf = ({ plannedDurationS, plannedDistanceM }: Week): WeekTotals => ({
  plannedDurationS,
  ...(plannedDistanceM !== undefined && { plannedDistanceM }),
});

// until: the last day the plan runs in its chain, such as an open-ended base whose follower takes
// over mid-week. recorded: a recorded run makes the move; across weeks it then swaps no strength.
// waiting: ids of sessions done on a treadmill whose speeds are still to be typed; they stay on their
// day, as a logged session does
export function moveSession(
  plan: Plan,
  sessionId: string,
  toDate: IsoDate,
  until?: IsoDate,
  {
    recorded = false,
    waiting = [],
  }: { readonly recorded?: boolean; readonly waiting?: readonly string[] } = {},
): Proposal {
  checkedInput(plan);
  isoDate(toDate, 'toDate');
  if (until !== undefined && toDate > isoDate(until, 'until')) {
    throw new InvalidRequestError('toDate', `must be on or before ${until}`, {
      code: 'move-after-plan',
      params: { until },
    });
  }
  const session = movableSession(plan, sessionId, waiting);
  if (session instanceof InvalidRequestError) throw session;
  const refusal = dayRefusal(plan, session, toDate, waiting, recorded);
  if (refusal) throw refusal;
  const { going, returning } = movers(plan, session, toDate, recorded);
  const leaving: readonly Session[] = [...going, ...returning];
  const arriving = [
    ...going.map((s) => movedTo(asPlannedNow(plan, s, toDate), toDate)),
    ...returning.map((s) => movedTo(asPlannedNow(plan, s, session.date), session.date)),
  ];
  const touched = [weekOn(plan, session.date), weekOn(plan, toDate)];
  const crosses = touched[0] !== touched[1];
  const placed = (w: Week): Week => {
    if (!touched.includes(w)) return w;
    const sessions = [
      ...w.sessions.filter((s) => !leaving.includes(s)),
      ...arriving.filter((s) => weekOn(plan, s.date) === w),
    ];
    return crosses ? withSessions(w, sessions) : { ...w, sessions: sortSessions(sessions) };
  };
  const returned = arriving.filter((s) => s.movedFrom === undefined).map((s) => s.id);
  const moved = { ...plan, weeks: plan.weeks.map(placed) };
  const proposal = checkedProposal(plan, easeBesideTuneUps(moved, returned));
  const weekChanges = plan.weeks.flatMap((w, i) => {
    const before = totalsOf(w);
    const after = totalsOf(proposal.proposed.weeks[i] as Week);
    return deepEqual(before, after) ? [] : [{ index: w.index, before, after }];
  });
  return weekChanges.length > 0 ? { ...proposal, weekChanges } : proposal;
}
