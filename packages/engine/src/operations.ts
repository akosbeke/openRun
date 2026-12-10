import { checkPlan } from './checks.js';
import { addDays, mondayOf, parseIsoDate } from './dates.js';
import { InvalidRequestError } from './errors.js';
import { generateWithHorizon, toWeek } from './generate.js';
import { sessionId } from './steps.js';
import { BASE_EXTEND_WEEKS } from './tables.js';
import type {
  Fitness,
  IsoDate,
  Plan,
  PlanDiff,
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

// A new result changes paces, never the volume plan: the old plan's volume anchors stay pinned
function anchoredFitness(plan: Plan, changed: Fitness): Fitness {
  const before = plan.request.fitness;
  const pinned = plan.profile.conversionPace;
  if (
    changed.weeklyVolumeKm !== before.weeklyVolumeKm ||
    changed.longestRunKm !== before.longestRunKm ||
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
  isoDate(fromDate, 'fromDate');
  if (fromDate > lastDay(plan)) throw new InvalidRequestError('fromDate', 'is after the plan ends');
  const merged = validateRequest({
    ...plan.request,
    ...(changes.fitness !== undefined && { fitness: changes.fitness }),
  });
  const request = { ...merged, fitness: anchoredFitness(plan, merged.fitness) };
  const fresh = generateWithHorizon(
    request,
    request.kind === 'base' ? trainingWeeks(plan) : undefined,
  );
  if (fresh.weeks.length !== plan.weeks.length) {
    throw new InvalidRequestError('plan', 'its weeks do not match the regenerated plan');
  }
  const weeks = plan.weeks.map((w, i) => spliceWeek(w, fresh.weeks[i] as Week, fromDate));
  const spliced: Plan = { ...fresh, weeks };
  checkPlan(spliced);
  return spliced;
}

export function recalibrate(plan: Plan, result: RaceResult): Proposal {
  const { fitness } = validateRequest({
    ...plan.request,
    fitness: { ...plan.request.fitness, results: [result] },
  });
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

export function repeatWeek(plan: Plan, weekIndex: number): Proposal {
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
    ...(plan.nextPlan && {
      nextPlan: { ...plan.nextPlan, startDate: addDays(plan.nextPlan.startDate, 7) },
    }),
  };
  checkPlan(proposed);
  return { proposed, diff: diffPlans(plan, proposed) };
}

export function extendPlan(plan: Plan): Plan {
  if (plan.request.kind !== 'base' || !plan.openEnded) {
    throw new InvalidRequestError('kind', 'only an open-ended base plan can be extended');
  }
  const current = trainingWeeks(plan);
  const longer = generateWithHorizon(plan.request, current + BASE_EXTEND_WEEKS);
  // Reasons from the longer plan that concern only weeks already kept do not describe this plan
  const keptWeek = (r: Reason): boolean =>
    r.code === 'TIME_TRIAL_SKIPPED' && r.params.week <= current;
  const added = longer.warnings.filter(
    (r) => !keptWeek(r) && !plan.warnings.some((w) => deepEqual(w, r)),
  );
  const extended: Plan = {
    ...plan,
    phases: longer.phases,
    weeks: [...plan.weeks, ...longer.weeks.filter((w) => w.index > current)],
    warnings: [...plan.warnings, ...added],
  };
  checkPlan(extended);
  return extended;
}
