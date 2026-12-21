import type { IsoDate } from '@openrun/engine';
import { isId } from '@openrun/training';
import type { Database } from './db.js';

const MAX_WAITING = 100;
const ZONES = new Set(Intl.supportedValuesOf('timeZone'));

/** The zone when it is an IANA zone this runtime knows. */
export function validTimeZone(raw: unknown): string | undefined {
  return typeof raw === 'string' && ZONES.has(raw) ? raw : undefined;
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
