import type { IsoDate } from '@plansays/engine';
import { isId } from '@plansays/training';
import type { Database } from './db.js';

const MAX_WAITING = 100;
const MAX_ZONE = 64;

/** The zone when the runtime knows it; its canonical list lacks names such as UTC and Asia/Kolkata. */
export function validTimeZone(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > MAX_ZONE) return undefined;
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: raw });
    return raw;
  } catch (e) {
    if (e instanceof RangeError) return undefined;
    throw e;
  }
}

/** The ids of a comma-separated list, empty for none; undefined when too long or an id is not valid. */
export function parseWaiting(raw: string): string[] | undefined {
  const ids = raw === '' ? [] : raw.split(',');
  return ids.length <= MAX_WAITING && ids.every(isId) ? ids : undefined;
}

/** Today's date in the runner's time zone, or the server's (UTC) until a phone has reported one. */
export function accountToday(db: Database, accountId: number, now: Date): IsoDate {
  const row = db.prepare('SELECT time_zone FROM accounts WHERE id = ?').get(accountId) as
    { time_zone: string | null } | undefined;
  // The en-CA locale formats a date as yyyy-mm-dd
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: row?.time_zone ?? 'UTC',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now) as IsoDate;
}

/** The ids of the runner's treadmill runs waiting for their speeds, as the phone last reported. */
export function accountWaiting(db: Database, accountId: number): string[] {
  const row = db.prepare('SELECT waiting FROM accounts WHERE id = ?').get(accountId) as
    { waiting: string } | undefined;
  return row ? (JSON.parse(row.waiting) as string[]) : [];
}
