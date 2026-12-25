import { WEEKDAYS, weekdayOf } from '@plansays/engine';
import type { IsoDate, Plan, Week } from '@plansays/engine';

const DAY_MS = 86_400_000;

// A lead-in week that starts mid-week still ends on Sunday
export function weekEnd({ startDate }: Week): IsoDate {
  const days = WEEKDAYS.length - 1 - WEEKDAYS.indexOf(weekdayOf(startDate));
  return new Date(Date.parse(`${startDate}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

export const inWeek = (week: Week, date: IsoDate): boolean =>
  week.startDate <= date && date <= weekEnd(week);

export const weekOn = (plan: Plan, date: IsoDate): Week | undefined =>
  plan.weeks.find((w) => inWeek(w, date));
