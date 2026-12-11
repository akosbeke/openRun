import type { IsoDate, Plan, RaceSession, RunSession, Session, Week } from '@openrun/engine';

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

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function countdown(from: IsoDate, to: IsoDate): string {
  const days = Math.round((toUtc(to) - toUtc(from)) / DAY_MS);
  if (days === 0) return 'Race day';
  if (days < 0) return `Race was ${plural(-days, 'day')} ago`;
  const weeks = Math.floor(days / 7);
  const rest = days % 7;
  return [weeks > 0 && plural(weeks, 'week'), rest > 0 && plural(rest, 'day')]
    .filter(Boolean)
    .join(' ');
}

export function localToday(now: Date): IsoDate {
  const pad = (n: number, w: number) => String(n).padStart(w, '0');
  return `${pad(now.getFullYear(), 4)}-${pad(now.getMonth() + 1, 2)}-${pad(now.getDate(), 2)}`;
}

export function planRange(plan: Plan): { start: IsoDate; end: IsoDate } {
  const first = plan.weeks[0];
  const last = plan.weeks[plan.weeks.length - 1];
  if (!first || !last) throw new Error('Plan has no weeks');
  return { start: first.startDate, end: addDays(last.startDate, 6) };
}

export function defaultDate(plan: Plan, today: IsoDate): IsoDate {
  const { start, end } = planRange(plan);
  return today >= start && today <= end ? today : start;
}

export function weekOn(plan: Plan, date: IsoDate): Week | undefined {
  return plan.weeks.find((w) => date >= w.startDate && date <= addDays(w.startDate, 6));
}

export function sessionsOn(plan: Plan, date: IsoDate): readonly Session[] {
  return weekOn(plan, date)?.sessions.filter((s) => s.date === date) ?? [];
}

export function nextRunAfter(plan: Plan, date: IsoDate): RunSession | RaceSession | undefined {
  for (const week of plan.weeks) {
    for (const s of week.sessions) {
      if (s.date > date && (s.kind === 'run' || s.kind === 'race')) return s;
    }
  }
  return undefined;
}

export function raceSession(plan: Plan): RaceSession | undefined {
  for (const week of plan.weeks) {
    for (const s of week.sessions) if (s.kind === 'race') return s;
  }
  return undefined;
}

export function findSession(plan: Plan, id: string): Session | undefined {
  for (const week of plan.weeks) {
    const found = week.sessions.find((s) => s.id === id);
    if (found) return found;
  }
  return undefined;
}
