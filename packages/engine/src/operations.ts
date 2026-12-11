import { checkPlan } from './checks.js';
import { addDays, mondayOf, parseIsoDate } from './dates.js';
import { InvalidRequestError, PlanInvariantError } from './errors.js';
import { generateWithHorizon, toWeek } from './generate.js';
import { buildProfile } from './profile.js';
import { weekOfReason } from './reasons.js';
import { sessionId } from './steps.js';
import { BASE_EXTEND_WEEKS, MAX_BASE_WEEKS } from './tables.js';
import type {
  Fitness,
  IsoDate,
  Plan,
  PlanDiff,
  PlanRequest,
  Proposal,
  RaceResult,
  Reason,
  Session,
  Week,
} from './types.js';
import { validateRequest } from './validate.js';

function deepEqual(a: unknown, b: unknown): boolean {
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

// A stored plan is input like any other: one that fails its own checks is rejected before use
function checkedInput(plan: Plan): void {
  try {
    checkPlan(plan);
  } catch (e) {
    if (e instanceof PlanInvariantError) throw new InvalidRequestError('plan', e.message);
    throw e;
  }
}

const trainingWeeks = (plan: Plan): number => plan.weeks.filter((w) => w.index >= 1).length;

function lastDay(plan: Plan): IsoDate {
  const last = plan.weeks.at(-1);
  if (!last) throw new InvalidRequestError('plan', 'has no weeks');
  return addDays(mondayOf(last.startDate), 6);
}

function isoDate(v: unknown, field: string): IsoDate {
  if (typeof v !== 'string') throw new InvalidRequestError(field, 'must be a string');
  try {
    parseIsoDate(v);
  } catch (e) {
    if (e instanceof InvalidRequestError) throw new InvalidRequestError(field, e.message);
    throw e;
  }
  return v;
}

// Plan-wide warnings come from `fresh`; a week's warnings come from the plan that built the week
function mergeWarnings(old: Plan, fresh: Plan, kept: (week: number) => boolean): Reason[] {
  const scoped = (plan: Plan, keep: boolean): Reason[] =>
    plan.warnings.filter((r) => {
      const week = weekOfReason(r);
      return week !== undefined && kept(week) === keep;
    });
  return [
    ...fresh.warnings.filter((r) => weekOfReason(r) === undefined),
    ...scoped(old, true),
    ...scoped(fresh, false),
  ];
}

function spliceWeek(old: Week, fresh: Week, fromDate: IsoDate): Week {
  if (old.index !== fresh.index || old.startDate !== fresh.startDate) {
    throw new InvalidRequestError('plan', 'its weeks do not match the regenerated plan');
  }
  if (addDays(mondayOf(old.startDate), 6) < fromDate) return old;
  if (old.startDate >= fromDate) return fresh;
  return toWeek(fresh.index, fresh.startDate, fresh.phase, fresh.isCutback, [
    ...old.sessions.filter((s) => s.date < fromDate),
    ...fresh.sessions.filter((s) => s.date >= fromDate),
  ]);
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
  if (fromDate > lastDay(plan)) throw new InvalidRequestError('fromDate', 'is after the plan ends');
  const before = validateRequest(plan.request);
  // Run/walk weeks have no paces, and a repeated week leaves the request unable to rebuild them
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
  if (fresh.weeks.length !== plan.weeks.length) {
    throw new InvalidRequestError('plan', 'its weeks do not match the regenerated plan');
  }
  const weeks = plan.weeks.map((w, i) => spliceWeek(w, fresh.weeks[i] as Week, fromDate));
  const keptWeeks = new Set(weeks.filter((w, i) => w === plan.weeks[i]).map((w) => w.index));
  const spliced: Plan = {
    ...fresh,
    weeks,
    warnings: mergeWarnings(plan, fresh, (week) => keptWeeks.has(week)),
  };
  checkPlan(spliced);
  return spliced;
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

export function recalibrate(plan: Plan, result: RaceResult): Proposal {
  checkedInput(plan);
  if (plan.request.kind === 'runWalk') {
    throw new InvalidRequestError('kind', 'a run/walk plan has no paces to recalibrate');
  }
  const fitness = validatedFitness(plan.request, result);
  const [validated] = fitness.results as [RaceResult];
  const fromDate = addDays(mondayOf(validated.date), 7);
  if (fromDate > lastDay(plan)) {
    throw new InvalidRequestError('result.date', 'leaves no week of the plan to recalibrate');
  }
  const proposed = regenerateFrom(plan, fromDate, { fitness });
  return { proposed, diff: diffPlans(plan, proposed) };
}

function movedSession(s: Session, days: number): Session {
  const prefix = `${s.date}-${s.kind}-`;
  const slot = Number(s.id.slice(prefix.length));
  if (!s.id.startsWith(prefix) || !Number.isInteger(slot)) {
    throw new InvalidRequestError('plan', 'holds a session id the engine did not make');
  }
  const date = addDays(s.date, days);
  return { ...s, date, id: sessionId(date, s.kind, slot) };
}

function movedWeek(w: Week): Week {
  return {
    ...w,
    index: w.index + 1,
    startDate: addDays(w.startDate, 7),
    sessions: w.sessions.map((s) => movedSession(s, 7)),
  };
}

// Warnings of later weeks move back a week; the repeated week's warnings apply to its copy too
function repeatedWarnings(warnings: readonly Reason[], weekIndex: number): Reason[] {
  return warnings.flatMap((r) => {
    const week = weekOfReason(r);
    if (week === undefined || week < weekIndex || !('params' in r)) return [r];
    const next = { ...r, params: { ...r.params, week: week + 1 } } as Reason;
    return week > weekIndex ? [next] : [r, next];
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
  return { proposed, diff: diffPlans(plan, proposed) };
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
    warnings: mergeWarnings(plan, longer, (week) => week <= current),
  };
  checkPlan(extended);
  return { proposed: extended, diff: diffPlans(plan, extended) };
}
