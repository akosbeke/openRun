import type { Database } from './db.js';
import { hashSecret, newSecret } from './secrets.js';

const LINK_MS = 48 * 3_600_000;

/** Replaces any earlier setup code with a new one, valid until used. */
export function issueSetupCode(db: Database, now: Date): string {
  const code = newSecret();
  db.transaction(() => {
    db.prepare("DELETE FROM invites WHERE kind = 'setup'").run();
    db.prepare("INSERT INTO invites (kind, secret_hash, created_at) VALUES ('setup', ?, ?)").run(
      hashSecret(code),
      now.toISOString(),
    );
  });
  return code;
}

/** A new setup address while the server has no account (it replaces the earlier one). */
export function setupLink(db: Database, publicUrl: URL, now: Date): string | undefined {
  if (db.prepare('SELECT 1 FROM accounts LIMIT 1').get()) return undefined;
  return `${publicUrl.origin}/setup?code=${issueSetupCode(db, now)}`;
}

/** The unused setup code's invite id, while the server has no account. */
export function openSetupCode(db: Database, code: string): number | undefined {
  const row = db
    .prepare(
      `SELECT id FROM invites WHERE kind = 'setup' AND secret_hash = ? AND used_at IS NULL
       AND NOT EXISTS (SELECT 1 FROM accounts)`,
    )
    .get(hashSecret(code)) as { id: number } | undefined;
  return row?.id;
}

export type OpenLink =
  { id: number; kind: 'invite' } | { id: number; kind: 'reset'; accountId: number; name: string };

/** An unused, unexpired invite or password-reset link (a reset only for an enabled account). */
export function openLink(db: Database, code: string, now: Date): OpenLink | undefined {
  const row = db
    .prepare(
      `SELECT i.id, i.kind, i.account_id, a.name FROM invites i
       LEFT JOIN accounts a ON a.id = i.account_id
       WHERE i.secret_hash = ? AND i.used_at IS NULL AND i.expires_at > ?
       AND (i.kind = 'invite' OR (i.kind = 'reset' AND a.disabled = 0))`,
    )
    .get(hashSecret(code), now.toISOString()) as
    | { id: number; kind: 'invite' | 'reset'; account_id: number | null; name: string | null }
    | undefined;
  if (!row) return undefined;
  if (row.kind === 'invite') return { id: row.id, kind: 'invite' };
  if (row.account_id === null || row.name === null) throw new Error('A reset link without account');
  return { id: row.id, kind: 'reset', accountId: row.account_id, name: row.name };
}

export function markUsed(db: Database, id: number, accountId: number, now: Date): void {
  db.prepare('UPDATE invites SET used_at = ?, used_by = ? WHERE id = ?').run(
    now.toISOString(),
    accountId,
    id,
  );
}

export interface NewLink {
  code: string;
  expiresAt: Date;
}

export function createInvite(db: Database, createdBy: number, now: Date): NewLink {
  return insertLink(db, 'invite', null, createdBy, now);
}

/** A password-reset link for the account; replaces its earlier unused ones. */
export function createResetLink(
  db: Database,
  accountId: number,
  createdBy: number,
  now: Date,
): NewLink {
  return db.transaction(() => {
    db.prepare(
      "DELETE FROM invites WHERE kind = 'reset' AND account_id = ? AND used_at IS NULL",
    ).run(accountId);
    return insertLink(db, 'reset', accountId, createdBy, now);
  });
}

function insertLink(
  db: Database,
  kind: 'invite' | 'reset',
  accountId: number | null,
  createdBy: number,
  now: Date,
): NewLink {
  const code = newSecret();
  const expiresAt = new Date(now.getTime() + LINK_MS);
  db.prepare(
    `INSERT INTO invites (kind, secret_hash, account_id, created_by, created_at, expires_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(kind, hashSecret(code), accountId, createdBy, now.toISOString(), expiresAt.toISOString());
  return { code, expiresAt };
}
