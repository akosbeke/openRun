import { InvalidRequestError } from './errors.js';
import type { IsoDate, Weekday } from './types.js';

const MS_PER_DAY = 86_400_000;

export const WEEKDAYS: readonly Weekday[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

export function parseIsoDate(s: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) throw new InvalidRequestError('date', `"${s}" is not a YYYY-MM-DD date`);
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const ms = Date.UTC(y, mo - 1, d);
  const check = new Date(ms);
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) {
    throw new InvalidRequestError('date', `"${s}" is not a real calendar date`);
  }
  return ms / MS_PER_DAY;
}

export function toIsoDate(days: number): IsoDate {
  return new Date(days * MS_PER_DAY).toISOString().slice(0, 10);
}

export function addDays(d: IsoDate, n: number): IsoDate {
  return toIsoDate(parseIsoDate(d) + n);
}

export function daysBetween(a: IsoDate, b: IsoDate): number {
  return parseIsoDate(b) - parseIsoDate(a);
}

export function weekdayOf(d: IsoDate): Weekday {
  // epoch day 0 (1970-01-01) was a Thursday, index 3 in mon-first order
  const index = (((parseIsoDate(d) + 3) % 7) + 7) % 7;
  return WEEKDAYS[index] as Weekday;
}

export function mondayOf(d: IsoDate): IsoDate {
  return addDays(d, -WEEKDAYS.indexOf(weekdayOf(d)));
}
