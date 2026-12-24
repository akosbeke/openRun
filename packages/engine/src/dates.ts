import { InvalidRequestError } from './errors.js';
import type { Problem } from './problem.js';
import type { EaseWindow, IsoDate, Weekday } from './types.js';

const MS_PER_DAY = 86_400_000;
// Input dates stop here, so dates the engine counts on from them keep four-digit years
const MAX_YEAR = 9000;

export const WEEKDAYS: readonly Weekday[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

const badDate = (why: 'format' | 'calendar'): Problem => ({
  code: 'bad-date',
  params: { date: 'date', why },
});

function epochDay(s: string): { day: number; year: number } {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) throw new InvalidRequestError('date', 'not a YYYY-MM-DD date', badDate('format'));
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const ms = Date.UTC(y, mo - 1, d);
  const check = new Date(ms);
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) {
    throw new InvalidRequestError('date', 'not a real calendar date', badDate('calendar'));
  }
  return { day: ms / MS_PER_DAY, year: y };
}

export function parseIsoDate(s: string): number {
  const { day, year } = epochDay(s);
  if (year > MAX_YEAR)
    throw new InvalidRequestError('date', `must be in ${MAX_YEAR} or earlier`, {
      code: 'date-year',
      params: { date: 'date', maxYear: MAX_YEAR },
    });
  return day;
}

const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

// An ISO 8601 date and time with its zone. Date.parse alone also takes free text
export const isInstant = (s: string): boolean => INSTANT.test(s) && !Number.isNaN(Date.parse(s));

export function toIsoDate(days: number): IsoDate {
  return new Date(days * MS_PER_DAY).toISOString().slice(0, 10);
}

export function addDays(d: IsoDate, n: number): IsoDate {
  return toIsoDate(epochDay(d).day + n);
}

export function daysBetween(a: IsoDate, b: IsoDate): number {
  return epochDay(b).day - epochDay(a).day;
}

export function weekdayOf(d: IsoDate): Weekday {
  // epoch day 0 (1970-01-01) was a Thursday, index 3 in mon-first order
  const index = (((epochDay(d).day + 3) % 7) + 7) % 7;
  return WEEKDAYS[index] as Weekday;
}

export function mondayOf(d: IsoDate): IsoDate {
  return addDays(d, -WEEKDAYS.indexOf(weekdayOf(d)));
}

export const sameWeek = (a: IsoDate, b: IsoDate): boolean => mondayOf(a) === mondayOf(b);

// The last day of a window of days
export const windowEnd = (window: EaseWindow): IsoDate => addDays(window.start, window.days - 1);
