import { createHash } from 'node:crypto';
import { calendarWords } from '@plansays/text';
import { boundedTime, calendarEntries } from '@plansays/training';
import type { AppDeps } from './app.js';
import type { Database } from './db.js';
import { loadDocument, readUpdatedAt } from './documents.js';
import { json, type Reply, type Request, type Router } from './http.js';
import { calendarText, type IcalEvent } from './ical.js';
import { accountText } from './language.js';
import { hashSecret, newSecret } from './secrets.js';

const NAME = 'Plan Says Run';
const FILE = /^([A-Za-z0-9_-]{43})\.ics$/;

const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');

/** The secret address of the account's calendar, given once; an earlier one stops working. */
export function makeCalendarLink(
  db: Database,
  publicUrl: URL,
  accountId: number,
  now: Date,
): string {
  const secret = newSecret();
  db.prepare(
    `INSERT INTO calendar_links (account_id, secret_hash, created_at) VALUES (?, ?, ?)
     ON CONFLICT (account_id) DO UPDATE
       SET secret_hash = excluded.secret_hash, created_at = excluded.created_at`,
  ).run(accountId, hashSecret(secret), now.toISOString());
  return new URL(`/calendar/${secret}.ics`, publicUrl).href;
}

export function removeCalendarLink(db: Database, accountId: number): void {
  db.prepare('DELETE FROM calendar_links WHERE account_id = ?').run(accountId);
}

/** When the account's link was made, as an ISO instant; undefined without one. */
export function calendarLinkMadeAt(db: Database, accountId: number): string | undefined {
  const row = db
    .prepare('SELECT created_at FROM calendar_links WHERE account_id = ?')
    .get(accountId) as { created_at: string } | undefined;
  return row?.created_at;
}

interface LinkRow {
  account_id: number;
  created_at: string;
  time_zone: string | null;
}

/** The link of a requested file name, if it is live: its account exists and is not disabled. */
function findLink(db: Database, file: string): LinkRow | undefined {
  const secret = FILE.exec(file)?.[1];
  if (secret === undefined) return undefined;
  return db
    .prepare(
      `SELECT l.account_id, l.created_at, a.time_zone
       FROM calendar_links l JOIN accounts a ON a.id = l.account_id
       WHERE l.secret_hash = ? AND a.disabled = 0`,
    )
    .get(hashSecret(secret)) as LinkRow | undefined;
}

function accountEvents(db: Database, accountId: number): IcalEvent[] {
  const stored = loadDocument(db, accountId);
  if (!stored) return [];
  const { document } = stored;
  const text = accountText(db, accountId);
  return calendarEntries(document).map((entry) => ({
    // Hashed, so a shared calendar doesn't show the ids of the plan
    uid: `${sha256(`${accountId}/${entry.id}`)}@plansays.run`,
    ...calendarWords(entry, document.unit ?? 'km', text),
    when: boundedTime(entry.when),
  }));
}

/** Whether the calendar app already has this version. A proxy that compresses makes a tag weak. */
const hasVersion = (req: Request, etag: string): boolean =>
  (req.headers['if-none-match'] ?? '')
    .split(',')
    .map((tag) => tag.trim().replace(/^W\//, ''))
    .some((tag) => tag === etag || tag === '*');

export function registerCalendarLink(router: Router, deps: AppDeps): void {
  const { db } = deps;
  router.get('/calendar/:file', (req): Reply => {
    const link = findLink(db, req.params['file'] ?? '');
    if (!link) return json(404, { status: 'notFound' });
    const accountId = link.account_id;
    req.account = accountId;
    const body = calendarText({
      name: NAME,
      events: accountEvents(db, accountId),
      // Not the clock, or the calendar would change at every request
      stamp: new Date(readUpdatedAt(db, accountId) ?? link.created_at),
      timeZone: link.time_zone ?? undefined,
    });
    const etag = `"${sha256(body)}"`;
    const headers = { ETag: etag, 'Cache-Control': 'private, no-cache' };
    const contentType = 'text/calendar; charset=utf-8';
    return hasVersion(req, etag)
      ? { status: 304, contentType, body: '', headers }
      : { status: 200, contentType, body, headers };
  });
}
