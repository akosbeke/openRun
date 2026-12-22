import { rebuiltWeek } from './adjust.js';
import { ACTIVITY_TYPES } from './activityrecord.js';
import { addDays, daysBetween, mondayOf, weekdayOf } from './dates.js';
import { InvalidRequestError } from './errors.js';
import { getTemplate } from './library.js';
import { activityLoad, effortLoad, runLoad } from './load.js';
import { doneDays, logFor } from './log.js';
import {
  checkedInput,
  checkedProposal,
  isoDate,
  lastDay,
  moveSession,
  plannedId,
} from './operations.js';
import { runDaysOn } from './records.js';
import { isEasable, shortenLimits, shortenSession } from './shorten.js';
import { sessionId } from './steps.js';
import {
  ACTIVITY_CARD_RATIO,
  ACTIVITY_SHORTEN_TO,
  MAX_ACTIVITIES_PER_DAY,
  MAX_ACTIVITY_S,
  MIN_PLANNED_ACTIVITY_MIN,
} from './tables.js';
import type {
  ActivityRecord,
  ActivitySession,
  ActivityType,
  Effort,
  IsoDate,
  Plan,
  Proposal,
  Reason,
  RunSession,
  Session,
  Week,
} from './types.js';
import { int, object, oneOf } from './validate.js';

export type PlannedActivity = {
  readonly date: IsoDate;
  readonly type: ActivityType;
  readonly minutes: number;
  readonly effort?: Effort;
};

type ActivityPlanRecord = Extract<NonNullable<Plan['adjustments']>[number], { kind: 'activity' }>;

const weekEnd = (w: Week): IsoDate => addDays(mondayOf(w.startDate), 6);
const allSessions = (plan: Plan): Session[] => plan.weeks.flatMap((w) => w.sessions);
const weekOf = (plan: Plan, date: IsoDate): Week | undefined =>
  plan.weeks.find((w) => date >= w.startDate && date <= weekEnd(w));

const isLongOrQuality = (s: RunSession): boolean => {
  const { role } = getTemplate(s.templateId);
  return role === 'long' || role === 'quality';
};

function checkedActivity(plan: Plan, activity: PlannedActivity, today: IsoDate): PlannedActivity {
  const a = object(activity, 'activity', ['date', 'type', 'minutes', 'effort']);
  const date = isoDate(a.date, 'activity.date');
  const type = oneOf(a.type, 'activity.type', ACTIVITY_TYPES);
  const minutes = int(
    a.minutes,
    'activity.minutes',
    MIN_PLANNED_ACTIVITY_MIN,
    MAX_ACTIVITY_S / 60,
    {
      code: 'activity-minutes',
      params: { min: MIN_PLANNED_ACTIVITY_MIN, max: MAX_ACTIVITY_S / 60 },
    },
  );
  const effort =
    a.effort === undefined ? undefined : (int(a.effort, 'activity.effort', 1, 5) as Effort);
  if (date < today)
    throw new InvalidRequestError('activity.date', 'must be today or later', {
      code: 'date-past',
      params: { date: 'date' },
    });
  if (date < (plan.weeks[0]?.startDate ?? date) || date > lastDay(plan)) {
    throw new InvalidRequestError('activity.date', 'must fall within the plan', {
      code: 'date-outside-plan',
      params: { date: 'date' },
    });
  }
  const day = allSessions(plan).filter((s) => s.date === date);
  if (day.some((s) => s.kind === 'race' || s.kind === 'tuneUp')) {
    throw new InvalidRequestError('activity.date', 'must not be a race day', {
      code: 'activity-on-race-day',
    });
  }
  if (day.filter((s) => s.kind === 'activity').length >= MAX_ACTIVITIES_PER_DAY) {
    throw new InvalidRequestError(
      'activity.date',
      `a day holds at most ${MAX_ACTIVITIES_PER_DAY} activities`,
      { code: 'activity-day-full', params: { max: MAX_ACTIVITIES_PER_DAY } },
    );
  }
  return { date, type, minutes, ...(effort !== undefined && { effort }) };
}

// `waiting`: ids of runs that are done but not logged yet; they stay as they are
export function addActivity(
  plan: Plan,
  activity: PlannedActivity,
  today: IsoDate,
  waiting: readonly string[] = [],
): Proposal {
  checkedInput(plan);
  isoDate(today, 'today');
  const checked = checkedActivity(plan, activity, today);
  const done = doneDays(plan, waiting);
  const record: ActivityPlanRecord = { kind: 'activity', ...checked };
  const recorded: Plan = { ...plan, adjustments: [...(plan.adjustments ?? []), record] };
  const { plan: placed, warnings } = resolved(
    withSession(recorded, checked),
    checked,
    (date) => date >= today && !done.has(date),
  );
  const proposal = checkedProposal(plan, placed);
  return { ...proposal, warnings: [...warnings, ...proposal.warnings] };
}

// Places a validated activity whose record is already in `plan.adjustments`, and clears the long
// and hard runs around it; `within` limits the days that change
export function placeActivity(
  plan: Plan,
  activity: PlannedActivity,
  within: (date: IsoDate) => boolean = () => true,
): Plan {
  return resolved(withSession(plan, activity), activity, within).plan;
}

// Clears the long and hard runs around an activity the plan already holds
export function clearForActivity(
  plan: Plan,
  activity: PlannedActivity,
  within: (date: IsoDate) => boolean,
): Plan {
  return resolved(plan, activity, within).plan;
}

function withSession(plan: Plan, activity: PlannedActivity): Plan {
  const week = weekOf(plan, activity.date);
  if (!week)
    throw new InvalidRequestError('activity.date', 'must fall within the plan', {
      code: 'date-outside-plan',
      params: { date: 'date' },
    });
  const slot = Array.from({ length: MAX_ACTIVITIES_PER_DAY }, (_, n) => n).find(
    (n) => !week.sessions.some((s) => s.id === sessionId(activity.date, 'activity', n)),
  );
  if (slot === undefined) {
    throw new InvalidRequestError(
      'activity.date',
      `a day holds at most ${MAX_ACTIVITIES_PER_DAY} activities`,
      { code: 'activity-day-full', params: { max: MAX_ACTIVITIES_PER_DAY } },
    );
  }
  const session: ActivitySession = {
    kind: 'activity',
    id: sessionId(activity.date, 'activity', slot),
    date: activity.date,
    type: activity.type,
    minutes: activity.minutes,
    ...(activity.effort !== undefined && { effort: activity.effort }),
    why: [{ code: 'PLANNED_ACTIVITY', params: { type: activity.type } }],
  };
  return {
    ...plan,
    weeks: plan.weeks.map((w) =>
      w === week ? rebuiltWeek(w, [...w.sessions, session], undefined) : w,
    ),
  };
}

function resolved(
  plan: Plan,
  activity: PlannedActivity,
  within: (date: IsoDate) => boolean,
): { readonly plan: Plan; readonly warnings: Reason[] } {
  let work = plan;
  const { vdot } = plan.profile;
  const load = plannedLoad(activity, vdot);
  const clashes = (planned: number): boolean => load / planned >= ACTIVITY_CARD_RATIO;
  const near = (date: IsoDate): boolean => Math.abs(daysBetween(activity.date, date)) <= 1;
  const reasonParams = { type: activity.type, date: activity.date };
  const warnings: Reason[] = [];

  // The runs are looked up again after each change: a move gives a run a new id
  const keys = allSessions(work)
    .filter(
      (s): s is RunSession =>
        s.kind === 'run' &&
        near(s.date) &&
        within(s.date) &&
        isLongOrQuality(s) &&
        !logFor(work, s.id) &&
        clashes(runLoad(s, work.profile)),
    )
    .map(plannedId);
  const runFor = (key: string): RunSession => {
    const run = allSessions(work).find(
      (s): s is RunSession => s.kind === 'run' && plannedId(s) === key,
    );
    if (!run) throw new Error(`run ${key} vanished while placing an activity`);
    return run;
  };
  // Estimates, shortening and moves all work from the plan's first day: `within` rules out the past
  const from = plan.weeks[0]?.startDate as IsoDate;

  for (const key of keys) {
    const run = runFor(key);
    if (!isEasable(work, run.id, from)) continue;
    const outcome = cleared(work, run, from, within);
    if (!outcome) {
      warnings.push({ code: 'ACTIVITY_CLASH_KEPT', params: reasonParams });
      continue;
    }
    work = withReason(outcome.plan, key, {
      code: outcome.how === 'moved' ? 'MOVED_FOR_ACTIVITY' : 'SHORTENED_FOR_ACTIVITY',
      params: reasonParams,
    });
  }
  const racing = allSessions(work).some(
    (s) =>
      (s.kind === 'race' || s.kind === 'tuneUp') &&
      // A race the day before is over by the time the activity starts
      s.date >= activity.date &&
      near(s.date) &&
      clashes(effortLoad(5, s.targetTimeS, vdot)),
  );
  if (racing) warnings.push({ code: 'ACTIVITY_NEAR_RACE', params: reasonParams });
  return { plan: work, warnings };
}

const plannedLoad = (activity: PlannedActivity, vdot: number | undefined): number => {
  const seconds = activity.minutes * 60;
  return activity.effort !== undefined
    ? effortLoad(activity.effort, seconds, vdot)
    : activityLoad({ type: activity.type, durationS: seconds }, {}, vdot);
};

// The plan with the run moved or shortened out of the way of every planned activity that clashes
// with it, or undefined when neither fits
function cleared(
  plan: Plan,
  run: RunSession,
  from: IsoDate,
  within: (date: IsoDate) => boolean,
): { readonly plan: Plan; readonly how: 'moved' | 'shortened' } | undefined {
  const week = plan.weeks.find((w) => w.sessions.some((s) => s.id === run.id));
  if (!week) throw new Error(`run ${run.id} is in no week`);
  const planned = runLoad(run, plan.profile);
  const clashing = allSessions(plan)
    .filter(
      (s): s is ActivitySession =>
        s.kind === 'activity' && plannedLoad(s, plan.profile.vdot) / planned >= ACTIVITY_CARD_RATIO,
    )
    .map((s) => s.date);
  const days = Array.from({ length: 7 }, (_, i) => addDays(mondayOf(week.startDate), i))
    .filter(
      (d) => d !== run.date && within(d) && clashing.every((a) => Math.abs(daysBetween(a, d)) >= 2),
    )
    // The run's neighbours first, the earlier day before the later one
    .sort(
      (a, b) =>
        Math.abs(daysBetween(run.date, a)) - Math.abs(daysBetween(run.date, b)) ||
        a.localeCompare(b),
    );
  // Days the runner can run on and that sit next to no other hard day come first
  const { availableDays } = runDaysOn(plan, week.startDate);
  const hardDates = allSessions(plan)
    .filter(
      (s) =>
        s.id !== run.id &&
        (s.kind === 'race' || s.kind === 'tuneUp' || (s.kind === 'run' && isLongOrQuality(s))),
    )
    .map((s) => s.date);
  const clean = (d: IsoDate): boolean =>
    availableDays.includes(weekdayOf(d)) &&
    !hardDates.some((h) => Math.abs(daysBetween(h, d)) === 1);
  for (const day of [...days.filter(clean), ...days.filter((d) => !clean(d))]) {
    // The day's own sessions swap places with the run: a long or hard run would land in the clash
    const swapped = week.sessions.some(
      (s) => s.kind === 'run' && s.date === day && isLongOrQuality(s),
    );
    if (swapped) continue;
    try {
      return { plan: moveSession(plan, run.id, day).proposed, how: 'moved' };
    } catch (e) {
      if (!(e instanceof InvalidRequestError)) throw e;
    }
  }
  const limits = shortenLimits(plan, run.id, from);
  if (!limits) return undefined;
  const targetS = Math.max(Math.round(limits.currentS * ACTIVITY_SHORTEN_TO), limits.minS);
  if (targetS >= limits.currentS) return undefined;
  try {
    return {
      plan: shortenSession(plan, run.id, { seconds: targetS }, from).proposed,
      how: 'shortened',
    };
  } catch (e) {
    if (e instanceof InvalidRequestError) return undefined;
    throw e;
  }
}

function withReason(plan: Plan, key: string, reason: Reason): Plan {
  const week = plan.weeks.find((w) =>
    w.sessions.some((s) => s.kind === 'run' && plannedId(s) === key),
  );
  if (!week) throw new Error(`run ${key} is in no week`);
  const sessions = week.sessions.map((s) =>
    s.kind === 'run' && plannedId(s) === key ? { ...s, why: [...s.why, reason] } : s,
  );
  return {
    ...plan,
    weeks: plan.weeks.map((w) => (w === week ? rebuiltWeek(w, sessions, undefined) : w)),
  };
}

// A moved or shortened run stays as it is: undoing that silently could clash with later changes
export function removeActivity(plan: Plan, id: string, today: IsoDate): Proposal {
  checkedInput(plan);
  isoDate(today, 'today');
  const week = plan.weeks.find((w) => w.sessions.some((s) => s.id === id));
  const session = week?.sessions.find((s) => s.id === id);
  if (!week || !session)
    throw new InvalidRequestError('sessionId', 'is not a session of the plan', {
      code: 'session-not-in-plan',
    });
  if (session.kind !== 'activity') {
    throw new InvalidRequestError('sessionId', 'only a planned activity can be removed', {
      code: 'only-activity',
    });
  }
  if (session.date < today)
    throw new InvalidRequestError('sessionId', 'is in the past', { code: 'session-past' });
  const records = plan.adjustments ?? [];
  const at = records.findIndex(
    (r) =>
      r.kind === 'activity' &&
      r.date === session.date &&
      r.type === session.type &&
      r.minutes === session.minutes &&
      r.effort === session.effort,
  );
  if (at < 0) throw new Error(`activity ${id} has no record`);
  const sessions = week.sessions.filter((s) => s !== session);
  const proposed: Plan = {
    ...plan,
    adjustments: records.filter((_, i) => i !== at),
    weeks: plan.weeks.map((w) => (w === week ? rebuiltWeek(w, sessions, undefined) : w)),
  };
  return checkedProposal(plan, proposed);
}

export const activityDone = (
  session: ActivitySession,
  activities: readonly Pick<ActivityRecord, 'date' | 'type'>[],
): boolean => activities.some((a) => a.date === session.date && a.type === session.type);
