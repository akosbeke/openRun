import { applyEasing, applyTrip, easingEnd, tripReach } from './adjust.js';
import { checkPlan, planWarnings } from './checks.js';
import { addDays, mondayOf, parseIsoDate } from './dates.js';
import { InvalidRequestError, PlanInvariantError } from './errors.js';
import { generateWithHorizon } from './generate.js';
import { buildProfile } from './profile.js';
import { isWeekScoped, weekOfReason, withWeek } from './reasons.js';
import { sessionId } from './steps.js';
import { BASE_EXTEND_WEEKS, MAX_BASE_WEEKS } from './tables.js';
import { placeTuneUp } from './tuneup.js';
import type {
  Fitness,
  IsoDate,
  Plan,
  PlanDiff,
  PlanRequest,
  Proposal,
  RaceResult,
  Reason,
  RunSession,
  Session,
  StrengthSession,
  TuneUpSession,
  Week,
} from './types.js';
import { validateRequest } from './validate.js';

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

export function checkedProposal(plan: Plan, proposed: Plan): Proposal {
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

const trainingWeeks = (plan: Plan): number => plan.weeks.filter((w) => w.index >= 1).length;

export function lastDay(plan: Plan): IsoDate {
  const last = plan.weeks.at(-1);
  if (!last) throw new InvalidRequestError('plan', 'has no weeks');
  return addDays(mondayOf(last.startDate), 6);
}

export function isoDate(v: unknown, field: string): IsoDate {
  if (typeof v !== 'string') throw new InvalidRequestError(field, 'must be a string');
  try {
    parseIsoDate(v);
  } catch (e) {
    if (e instanceof InvalidRequestError) throw new InvalidRequestError(field, e.message);
    throw e;
  }
  return v;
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

export function regenerateFrom(
  plan: Plan,
  fromDate: IsoDate,
  changes: { readonly fitness?: Fitness },
): Plan {
  checkedInput(plan);
  if (typeof changes !== 'object' || changes === null) {
    throw new InvalidRequestError('changes', 'must be an object');
  }
  isoDate(fromDate, 'fromDate');
  // Changes apply from a week boundary: a split week would join two different layouts
  const monday = mondayOf(fromDate) === fromDate ? fromDate : addDays(mondayOf(fromDate), 7);
  if (monday > lastDay(plan)) {
    throw new InvalidRequestError('fromDate', 'leaves no week of the plan to regenerate');
  }
  const before = validateRequest(plan.request);
  // Run/walk plans have no paces to recalibrate
  if (before.kind === 'runWalk') {
    throw new InvalidRequestError('kind', 'a run/walk plan has no paces to recalibrate');
  }
  const merged = validateRequest({
    ...before,
    ...(changes.fitness !== undefined && { fitness: changes.fitness }),
  });
  const request = { ...merged, fitness: anchoredFitness(before, merged.fitness) };
  const fresh = generateWithHorizon(
    request,
    request.kind === 'base' ? trainingWeeks(plan) : undefined,
  );
  // A repeated week lengthens the stored plan beyond what its request regenerates
  if (fresh.weeks.length !== plan.weeks.length) {
    throw new InvalidRequestError('plan', 'its weeks do not match the regenerated plan');
  }
  const weeks = plan.weeks.map((w, i) => {
    const next = fresh.weeks[i] as Week;
    if (w.index !== next.index || w.startDate !== next.startDate) {
      throw new InvalidRequestError('plan', 'its weeks do not match the regenerated plan');
    }
    return w.startDate >= monday ? next : w;
  });
  const fromFresh = new Set(weeks.filter((w, i) => w !== plan.weeks[i]).map((w) => w.index));
  const regenerated: Plan = {
    ...fresh,
    weeks,
    warnings: mergeWarnings(plan, fresh, (week) => fromFresh.has(week)),
  };
  // A tune-up's easing reaches 7 days past it, so one just before the new weeks is re-applied too
  const spliced = plan.weeks
    .flatMap((w) => w.sessions)
    .filter((s): s is TuneUpSession => s.kind === 'tuneUp' && s.date >= addDays(monday, -7))
    .reduce(
      (p, { date, distanceM, name, targetTimeS, goal }) =>
        placeTuneUp(
          p,
          { date, distanceM, name, ...(goal && { goalTimeS: targetTimeS }) },
          (day) => day >= monday,
        ),
      regenerated,
    );
  const replayed = (plan.adjustments ?? []).reduce((p, record) => {
    if (record.kind === 'away') {
      return tripReach(plan, record.trip) >= monday
        ? applyTrip(p, record.trip, (day) => day >= monday)
        : p;
    }
    return record.kind === 'easing' && easingEnd(record.window) >= monday
      ? applyEasing(p, record.window, (day) => day >= monday)
      : p;
  }, spliced);
  const result: Plan = {
    ...replayed,
    ...(plan.adjustments && { adjustments: plan.adjustments }),
  };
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
      throw new InvalidRequestError(`result${e.field.slice(field.length)}`, e.message);
    }
    throw e;
  }
}

export function recalibrate(plan: Plan, result: RaceResult, notBefore?: IsoDate): Proposal {
  checkedInput(plan);
  if (plan.request.kind === 'runWalk') {
    throw new InvalidRequestError('kind', 'a run/walk plan has no paces to recalibrate');
  }
  const fitness = validatedFitness(plan.request, result);
  const [validated] = fitness.results as [RaceResult];
  let fromDate = addDays(mondayOf(validated.date), 7);
  if (fromDate > lastDay(plan)) {
    throw new InvalidRequestError('result.date', 'leaves no week of the plan to recalibrate');
  }
  if (notBefore !== undefined) {
    const floor = addDays(mondayOf(isoDate(notBefore, 'notBefore')), 7);
    if (floor > lastDay(plan)) {
      throw new InvalidRequestError('notBefore', 'leaves no week of the plan to recalibrate');
    }
    if (floor > fromDate) fromDate = floor;
  }
  const proposed = regenerateFrom(plan, fromDate, { fitness });
  return { proposed, diff: diffPlans(plan, proposed), warnings: [] };
}

function relocated(s: Session, date: IsoDate): Session {
  const prefix = `${s.date}-${s.kind}-`;
  const suffix = s.id.slice(prefix.length);
  if (!s.id.startsWith(prefix) || !/^\d+$/.test(suffix)) {
    throw new InvalidRequestError('plan', 'holds a session id the engine did not make');
  }
  const slot = Number(suffix);
  return { ...s, date, id: sessionId(date, s.kind, slot) };
}

// A copied week keeps each moved session's marker a week behind its date
function movedWeek(w: Week): Week {
  return {
    ...w,
    index: w.index + 1,
    startDate: addDays(w.startDate, 7),
    sessions: w.sessions.map((s) => {
      const next = relocated(s, addDays(s.date, 7));
      return (next.kind === 'run' || next.kind === 'strength') && next.movedFrom !== undefined
        ? { ...next, movedFrom: addDays(next.movedFrom, 7) }
        : next;
    }),
  };
}

// Warnings of later weeks move on one week; the repeated week's warnings apply to its copy too
function repeatedWarnings(warnings: readonly Reason[], weekIndex: number): Reason[] {
  return warnings.flatMap((r) => {
    if (!isWeekScoped(r) || r.params.week < weekIndex) return [r];
    const next = withWeek(r, r.params.week + 1);
    return r.params.week > weekIndex ? [next] : [r, next];
  });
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
  const proposed: Plan = {
    ...plan,
    phases: plan.phases.map((p) => ({
      ...p,
      startWeek: p.startWeek > weekIndex ? p.startWeek + 1 : p.startWeek,
      endWeek: p.endWeek >= weekIndex ? p.endWeek + 1 : p.endWeek,
    })),
    weeks: [...plan.weeks.slice(0, at + 1), ...plan.weeks.slice(at).map(movedWeek)],
    warnings: repeatedWarnings(plan.warnings, weekIndex),
    ...(plan.nextPlan && {
      nextPlan: { ...plan.nextPlan, startDate: addDays(plan.nextPlan.startDate, 7) },
    }),
  };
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
  const longer = generateWithHorizon(request, current + BASE_EXTEND_WEEKS);
  const extended: Plan = {
    ...plan,
    openEnded: longer.openEnded,
    phases: longer.phases,
    weeks: [...plan.weeks, ...longer.weeks.filter((w) => w.index > current)],
    warnings: mergeWarnings(plan, longer, (week) => week > current),
  };
  checkPlan(extended);
  return { proposed: extended, diff: diffPlans(plan, extended), warnings: [] };
}

type Movable = RunSession | StrengthSession;

// The first planned date stays across repeated moves; landing back on it clears the marker
function movedTo(s: Movable, date: IsoDate): Movable {
  const original = s.movedFrom ?? s.date;
  const next = relocated(s, date) as Movable;
  if (date !== original) return { ...next, movedFrom: original };
  return Object.fromEntries(Object.entries(next).filter(([k]) => k !== 'movedFrom')) as Movable;
}

const isMovable = (s: Session): s is Movable => s.kind === 'run' || s.kind === 'strength';

export function moveSession(plan: Plan, sessionId: string, toDate: IsoDate): Proposal {
  checkedInput(plan);
  isoDate(toDate, 'toDate');
  const week = plan.weeks.find((w) => w.sessions.some((s) => s.id === sessionId));
  const session = week?.sessions.find((s) => s.id === sessionId);
  if (!week || !session) throw new InvalidRequestError('sessionId', 'is not a session of the plan');
  if (session.kind === 'tuneUp') {
    throw new InvalidRequestError('sessionId', 'a tune-up race cannot move');
  }
  if (!isMovable(session)) throw new InvalidRequestError('sessionId', 'a race cannot move');
  if (toDate === session.date) {
    throw new InvalidRequestError('toDate', 'is where the session already is');
  }
  if (toDate < week.startDate || toDate > addDays(mondayOf(week.startDate), 6)) {
    throw new InvalidRequestError('toDate', 'must be in the same week as the session');
  }
  const race = week.sessions.find((s) => s.kind === 'race');
  if (race && toDate >= race.date) {
    throw new InvalidRequestError('toDate', 'must be before the race');
  }
  if (week.sessions.some((s) => s.kind === 'tuneUp' && s.date === toDate)) {
    throw new InvalidRequestError('toDate', 'is a tune-up race day');
  }
  const from = session.date;
  // A run takes its whole day with it; a strength session goes alone
  const travels = (s: Session): s is Movable =>
    isMovable(s) && s.date === from && (session.kind === 'run' || s.id === session.id);
  const swapsBack = (s: Session): s is Movable =>
    isMovable(s) && s.date === toDate && (session.kind === 'run' || s.kind === 'strength');
  const placed = (s: Session): Session => {
    if (travels(s)) return movedTo(s, toDate);
    if (swapsBack(s)) return movedTo(s, from);
    return s;
  };
  const sessions = week.sessions
    .map(placed)
    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        Number(a.kind === 'strength') - Number(b.kind === 'strength'),
    );
  const proposed: Plan = {
    ...plan,
    weeks: plan.weeks.map((w) => (w === week ? { ...w, sessions } : w)),
  };
  return checkedProposal(plan, proposed);
}
