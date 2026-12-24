import { rebuiltWeek } from './adjust.js';
import { PLAN_WIDE } from './checks.js';
import { addDays, mondayOf } from './dates.js';
import { PlanInvariantError } from './errors.js';
import { withSessions } from './generate.js';
import { deepEqual, plannedId } from './operations.js';
import type { Adjustment, IsoDate, Plan, Session, Week } from './types.js';

const plannedDate = (s: Session): IsoDate =>
  s.kind === 'run' || s.kind === 'strength' ? (s.movedFrom ?? s.date) : s.date;

export const weekOn = (plan: Plan, date: IsoDate): Week | undefined =>
  plan.weeks.find((w) => date >= w.startDate && date <= addDays(mondayOf(w.startDate), 6));

// The week a session was planned in, wherever it is now
export function homeWeek(plan: Plan, s: Session): Week {
  const date = plannedDate(s);
  const home = weekOn(plan, date);
  if (!home) {
    throw new PlanInvariantError(
      'dates',
      PLAN_WIDE,
      `no week holds ${date}, the planned day of ${s.id}`,
    );
  }
  return home;
}

// The sessions held by another week than the one they were planned in
function crossings(plan: Plan): { readonly session: Session; readonly home: Week }[] {
  return plan.weeks.flatMap((w) =>
    w.sessions.flatMap((session) => {
      if (plannedDate(session) === session.date) return [];
      const home = homeWeek(plan, session);
      return home === w ? [] : [{ session, home }];
    }),
  );
}

// The weeks as they were planned, for the limits: a session moved across weeks counts in its home
// week. The stored weeks hold it where it is run. The same objects where nothing crossed.
export function plannedWeeks(plan: Plan): readonly Week[] {
  const crossed = crossings(plan);
  if (crossed.length === 0) return plan.weeks;
  const left = new Set(crossed.map((c) => c.session));
  return plan.weeks.map((w) => {
    const arrived = crossed.filter((c) => c.home === w).map((c) => c.session);
    if (arrived.length === 0 && !w.sessions.some((s) => left.has(s))) return w;
    return withSessions(w, [...w.sessions.filter((s) => !left.has(s)), ...arrived]);
  });
}

// A strength session's slot follows the others of its week, so a new one is no adjustment
const sameTraining = (before: Session, after: Session): boolean =>
  deepEqual(
    before,
    before.kind === 'strength' && after.kind === 'strength'
      ? { ...after, slot: before.slot }
      : after,
  );

// Marks the home week of each session of `before` that crossed a week and is changed or gone in
// `after`: that week lost training too. Give a function where the mark depends on the session.
export function markHomeWeeks(
  before: Plan,
  after: Plan,
  adjustment: Adjustment | ((s: Session) => Adjustment),
): Plan {
  const crossed = crossings(before);
  if (crossed.length === 0) return after;
  const now = new Map(after.weeks.flatMap((w) => w.sessions).map((s) => [plannedId(s), s]));
  return crossed.reduce((plan, { session, home }) => {
    const next = now.get(plannedId(session));
    if (next && sameTraining(session, next)) return plan;
    const mark = typeof adjustment === 'function' ? adjustment(session) : adjustment;
    return {
      ...plan,
      weeks: plan.weeks.map((w) =>
        w.index === home.index ? rebuiltWeek(w, [...w.sessions], mark) : w,
      ),
    };
  }, after);
}
