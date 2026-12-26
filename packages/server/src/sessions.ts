import type { Account } from './accounts.js';
import { toAccount } from './accounts.js';
import type { AppDeps } from './app.js';
import type { Database } from './db.js';
import type { Request } from './http.js';
import { browserLocale } from './language.js';
import { hashSecret, newSecret, sameSecret } from './secrets.js';

const SESSION_SECONDS = 14 * 86_400;
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1']);

export interface Session {
  account: Account;
  secret: string;
  /** The token every form of this session carries. */
  formToken: string;
}

const isLocal = (publicUrl: URL): boolean => LOCAL_HOSTS.has(publicUrl.hostname);

// With the prefix, a browser takes the cookie from this host alone, so another site on the domain
// can't put its own in the way. It needs Secure
const cookieName = (publicUrl: URL): string =>
  isLocal(publicUrl) ? 'plansays_session' : '__Host-plansays_session';

function cookieAttributes(publicUrl: URL, maxAge: number): string {
  const secure = isLocal(publicUrl) ? '' : '; Secure';
  return `HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${secure}`;
}

export function sessionCookie(secret: string, publicUrl: URL): string {
  return `${cookieName(publicUrl)}=${secret}; ${cookieAttributes(publicUrl, SESSION_SECONDS)}`;
}

export function clearSessionCookie(publicUrl: URL): string {
  return `${cookieName(publicUrl)}=; ${cookieAttributes(publicUrl, 0)}`;
}

function cookieSecret(req: Request, publicUrl: URL): string | undefined {
  const name = cookieName(publicUrl);
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const at = part.indexOf('=');
    if (at !== -1 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return undefined;
}

function formTokenOf(secret: string): string {
  return hashSecret(`form:${secret}`);
}

/** The signed-in account of a request, if its session is live; marks the account active. */
export function readSession(deps: AppDeps, req: Request): Session | undefined {
  const secret = cookieSecret(req, deps.config.publicUrl);
  if (!secret) return undefined;
  const now = deps.clock().toISOString();
  const hash = hashSecret(secret);
  const row = deps.db
    .prepare(
      `SELECT a.id, a.name, a.is_admin, a.disabled FROM sessions s
       JOIN accounts a ON a.id = s.account_id
       WHERE s.secret_hash = ? AND s.expires_at > ? AND a.disabled = 0`,
    )
    .get(hash, now) as Parameters<typeof toAccount>[0] | undefined;
  if (!row) return undefined;
  deps.db.prepare('UPDATE sessions SET last_seen_at = ? WHERE secret_hash = ?').run(now, hash);
  deps.db.prepare('UPDATE accounts SET last_active_at = ? WHERE id = ?').run(now, row.id);
  req.account = row.id;
  return { account: toAccount(row), secret, formToken: formTokenOf(secret) };
}

/** Inside a transaction: whether the session has not ended and its account is not disabled. */
export function sessionIsLive(db: Database, secret: string, now: Date): boolean {
  return (
    db
      .prepare(
        `SELECT 1 FROM sessions s JOIN accounts a ON a.id = s.account_id
         WHERE s.secret_hash = ? AND s.expires_at > ? AND a.disabled = 0`,
      )
      .get(hashSecret(secret), now.toISOString()) !== undefined
  );
}

export function formTokenMatches(session: Session, token: string | null): boolean {
  return token !== null && sameSecret(token, session.formToken);
}

/** Starts a session for the account, ending the browser's earlier one; returns the cookie. */
export function startSession(deps: AppDeps, req: Request, accountId: number): string {
  const earlier = cookieSecret(req, deps.config.publicUrl);
  if (earlier) endSession(deps.db, earlier);
  const secret = newSecret();
  const now = deps.clock();
  deps.db
    .prepare(
      `INSERT INTO sessions (secret_hash, account_id, created_at, expires_at, last_seen_at)
       VALUES (?, ?, ?, ?, ?)`,
    )
    .run(
      hashSecret(secret),
      accountId,
      now.toISOString(),
      new Date(now.getTime() + SESSION_SECONDS * 1000).toISOString(),
      now.toISOString(),
    );
  deps.db
    .prepare('UPDATE accounts SET last_active_at = ? WHERE id = ?')
    .run(now.toISOString(), accountId);
  // Until the runner's app says which language it is in. Not what a link asked for: an assistant
  // may have made it
  deps.db
    .prepare('UPDATE accounts SET locale = ? WHERE id = ? AND locale IS NULL')
    .run(browserLocale(req) ?? null, accountId);
  req.account = accountId;
  return sessionCookie(secret, deps.config.publicUrl);
}

export function endSession(db: Database, secret: string): void {
  db.prepare('DELETE FROM sessions WHERE secret_hash = ?').run(hashSecret(secret));
}

export function endAccountSessions(db: Database, accountId: number, keep?: Session): void {
  db.prepare('DELETE FROM sessions WHERE account_id = ? AND secret_hash != ?').run(
    accountId,
    keep ? hashSecret(keep.secret) : '',
  );
}
