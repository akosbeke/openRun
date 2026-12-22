import { doneDays } from '@openrun/engine';
import type {
  IsoDate,
  Plan,
  RaceSession,
  RunSession,
  Session,
  TuneUpSession,
  Week,
} from '@openrun/engine';
import type { Measure } from '@openrun/text';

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

const word = (text: string): Measure => [{ text, num: false }];
const counted = (n: number, unit: string): Measure => [
  { text: String(n), num: true },
  ...word(n === 1 ? unit : `${unit}s`),
];

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

// How long ago an ISO instant was, in its largest whole unit; a time ahead of now is just now
export function ago(at: string, now: Date): string {
  const minutes = Math.floor((now.getTime() - Date.parse(at)) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${plural(minutes, 'minute')} ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${plural(hours, 'hour')} ago`;
  return `${plural(Math.floor(hours / 24), 'day')} ago`;
}

export function raceCountdown(from: IsoDate, to: IsoDate): { label: string; value: Measure } {
  const days = Math.round((toUtc(to) - toUtc(from)) / DAY_MS);
  if (days === 0) return { label: 'Race', value: word('Today') };
  if (days < 0) return { label: 'Race was', value: [...counted(-days, 'day'), ...word('ago')] };
  const weeks = Math.floor(days / 7);
  const rest = days % 7;
  const value = [
    ...(weeks > 0 ? counted(weeks, 'week') : []),
    ...(rest > 0 ? counted(rest, 'day') : []),
  ];
  return { label: 'Race in', value };
}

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

export function weekOn(plan: Plan, date: IsoDate): Week | undefined {
  return plan.weeks.find((w) => date >= w.startDate && date <= weekEnd(w));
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
