import { chainEnd, chainPart, daysBetween, doneDays } from '@plansays/engine';
import type {
  IsoDate,
  Plan,
  RaceSession,
  RunSession,
  Session,
  TuneUpSession,
  Week,
} from '@plansays/engine';
import type { NearDay } from '@plansays/text';

const DAY_MS = 86_400_000;

function toUtc(d: IsoDate): number {
  const [y, m, day] = d.split('-').map(Number) as [number, number, number];
  return Date.UTC(y, m - 1, day);
}

function fromUtc(ms: number): IsoDate {
  return new Date(ms).toISOString().slice(0, 10);
}

export function isValidIsoDate(s: string): s is IsoDate {
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && fromUtc(toUtc(s)) === s;
}

export function addDays(d: IsoDate, n: number): IsoDate {
  return fromUtc(toUtc(d) + n * DAY_MS);
}

export function nextMonday(d: IsoDate): IsoDate {
  const weekday = new Date(toUtc(d)).getUTCDay();
  return addDays(d, (8 - weekday) % 7 || 7);
}

// The Mondays a lasting change can start from: after every run that is logged or, for the ids in
// pendingIds, waiting for its treadmill speeds
export function changeMondays(
  plan: Plan,
  today: IsoDate,
  pendingIds: readonly string[],
): IsoDate[] {
  const done = [...doneDays(plan, pendingIds)];
  return plan.weeks
    .map((w) => w.startDate)
    .filter((date) => date >= today && new Date(toUtc(date)).getUTCDay() === 1)
    .filter((monday) => !done.some((date) => date >= monday));
}

// Whole minutes since an ISO instant
export const minutesSince = (at: string, now: Date): number =>
  Math.floor((now.getTime() - Date.parse(at)) / 60_000);

const NEAR_DAYS: Readonly<Record<number, NearDay>> = {
  [-1]: 'yesterday',
  0: 'today',
  1: 'tomorrow',
};

export const nearDay = (date: IsoDate, today: IsoDate): NearDay | undefined =>
  NEAR_DAYS[daysBetween(today, date)];

export function localToday(now: Date): IsoDate {
  const pad = (n: number, w: number) => String(n).padStart(w, '0');
  return `${pad(now.getFullYear(), 4)}-${pad(now.getMonth() + 1, 2)}-${pad(now.getDate(), 2)}`;
}

export function planRange(plan: Plan): { start: IsoDate; end: IsoDate } {
  const first = plan.weeks[0];
  const last = plan.weeks[plan.weeks.length - 1];
  if (!first || !last) throw new Error('Plan has no weeks');
  return { start: first.startDate, end: weekEnd(last) };
}

export function defaultDate(plan: Plan, today: IsoDate): IsoDate {
  const { start, end } = planRange(plan);
  if (today < start) return start;
  return today > end ? end : today;
}

// A lead-in week that starts mid-week still ends on Sunday
export function weekEnd(week: Week): IsoDate {
  return addDays(nextMonday(week.startDate), -1);
}

export const daysOf = (week: Week): IsoDate[] =>
  Array.from({ length: 7 }, (_, i) => addDays(week.startDate, i)).filter((d) => d <= weekEnd(week));

export function weekOn(plan: Plan, date: IsoDate): Week | undefined {
  return plan.weeks.find((w) => date >= w.startDate && date <= weekEnd(w));
}

// The week Plan opens on: the current one, or the one nearest to it
export function defaultWeek(plan: Plan, today: IsoDate): Week {
  const [first] = plan.weeks;
  const last = plan.weeks.at(-1);
  if (!first || !last) throw new Error('Plan has no weeks');
  return today < first.startDate ? first : (weekOn(plan, today) ?? last);
}

// The part of a plan before its follower takes over, and the day it ends. An open-ended base ends
// where the follower takes over; a follower that takes over before the base starts is switched to on
// the next advance. until: that day, when it cuts the plan short
export function planPart(
  plan: Plan,
  next: Plan | undefined,
): { shown: Plan; end: IsoDate; until: IsoDate | undefined } {
  const shown = chainPart(plan, next) ?? plan;
  const end = chainEnd(plan, next);
  return { shown, end, until: shown === plan ? undefined : end };
}

export function sessionsOn(plan: Plan, date: IsoDate): readonly Session[] {
  return weekOn(plan, date)?.sessions.filter((s) => s.date === date) ?? [];
}

function allSessions(plan: Plan): Session[] {
  return plan.weeks.flatMap((w) => w.sessions);
}

export function nextRunAfter(
  plan: Plan,
  date: IsoDate,
): RunSession | RaceSession | TuneUpSession | undefined {
  return allSessions(plan).find(
    (s): s is RunSession | RaceSession | TuneUpSession => s.date > date && s.kind !== 'strength',
  );
}

export function raceSession(plan: Plan): RaceSession | undefined {
  return allSessions(plan).find((s): s is RaceSession => s.kind === 'race');
}

export function findSession(plan: Plan, id: string): Session | undefined {
  return allSessions(plan).find((s) => s.id === id);
}
