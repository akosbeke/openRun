import { PLAN_WIDE } from './checks.js';
import { addDays, mondayOf } from './dates.js';
import { PlanInvariantError } from './errors.js';
import { withSessions } from './generate.js';
import type { IsoDate, Plan, Session, Week } from './types.js';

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

// The weeks as they were planned, for the limits: a session moved across weeks counts in its home
// week. The stored weeks hold it where it is run. The same objects where nothing crossed.
export function plannedWeeks(plan: Plan): readonly Week[] {
  const arrivals = new Map<Week, Session[]>();
  const left = new Set<Session>();
  for (const w of plan.weeks) {
    for (const s of w.sessions) {
      if (plannedDate(s) === s.date) continue;
      const home = homeWeek(plan, s);
      if (home === w) continue;
      left.add(s);
      arrivals.set(home, [...(arrivals.get(home) ?? []), s]);
    }
  }
  if (left.size === 0) return plan.weeks;
  return plan.weeks.map((w) => {
    const arrived = arrivals.get(w) ?? [];
    if (arrived.length === 0 && !w.sessions.some((s) => left.has(s))) return w;
    return withSessions(w, [...w.sessions.filter((s) => !left.has(s)), ...arrived]);
  });
}
