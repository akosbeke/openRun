import { createHash } from 'node:crypto';
import type { AccountProblem } from '@plansays/text';
import type { Database } from './db.js';
import { MIN_PASSWORD_LENGTH, type PasswordHasher } from './passwords.js';

export interface Account {
  id: number;
  name: string;
  isAdmin: boolean;
  disabled: boolean;
}

interface AccountRow {
  id: number;
  name: string;
  password_hash: string;
  is_admin: number;
  disabled: number;
}

export const MAX_NAME_LENGTH = 64;

export function cleanName(name: string): string {
  return name.normalize('NFC').trim();
}

/** Why a username can't be used, if it can't. */
export function nameProblem(name: string): AccountProblem | undefined {
  if (!name) return { code: 'noName' };
  if ([...name].length > MAX_NAME_LENGTH) return { code: 'nameTooLong', most: MAX_NAME_LENGTH };
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(name)) return { code: 'nameCharacters' };
  return undefined;
}

export function passwordProblem(password: string): AccountProblem | undefined {
  return [...password].length < MIN_PASSWORD_LENGTH
    ? { code: 'passwordTooShort', least: MIN_PASSWORD_LENGTH }
    : undefined;
}

/** A fixed-size key per name, so long names can't fill the limiter's memory. */
export function rateLimitName(name: string): string {
  return `name:${createHash('sha256').update(cleanName(name).toLowerCase()).digest('hex')}`;
}

export function toAccount(row: Omit<AccountRow, 'password_hash'>): Account {
  return { id: row.id, name: row.name, isAdmin: row.is_admin === 1, disabled: row.disabled === 1 };
}

export function nameTaken(db: Database, name: string): boolean {
  return db.prepare('SELECT 1 FROM accounts WHERE name = ?').get(name) !== undefined;
}

export function getAccount(db: Database, id: number): Account | undefined {
  const row = db
    .prepare('SELECT id, name, is_admin, disabled FROM accounts WHERE id = ?')
    .get(id) as AccountRow | undefined;
  return row && toAccount(row);
}

// No password matches this key; checking against it costs the same scrypt work as a real one.
const DUMMY_HASH =
  'scrypt$131072$8$1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';

/**
 * The account a name and password belong to. A wrong name costs the same scrypt work as a wrong
 * password, so the time taken does not tell which names exist.
 */
export async function checkPassword(
  db: Database,
  hasher: PasswordHasher,
  name: string,
  password: string,
): Promise<Account | undefined> {
  const row = db
    .prepare('SELECT id, name, password_hash, is_admin, disabled FROM accounts WHERE name = ?')
    .get(cleanName(name)) as AccountRow | undefined;
  const right = await hasher.verify(password, row?.password_hash ?? DUMMY_HASH);
  return row && right ? toAccount(row) : undefined;
}

/** Inside a transaction: the caller has checked the name is free. */
export function insertAccount(
  db: Database,
  account: { name: string; passwordHash: string; isAdmin: boolean; now: Date },
): number {
  const result = db
    .prepare('INSERT INTO accounts (name, password_hash, is_admin, created_at) VALUES (?, ?, ?, ?)')
    .run(account.name, account.passwordHash, account.isAdmin ? 1 : 0, account.now.toISOString());
  return Number(result.lastInsertRowid);
}

export function setPasswordHash(db: Database, id: number, passwordHash: string): void {
  db.prepare('UPDATE accounts SET password_hash = ? WHERE id = ?').run(passwordHash, id);
}

/** Removes the account; the database removes its sessions, devices and training with it. */
export function deleteAccount(db: Database, id: number): void {
  db.prepare('DELETE FROM accounts WHERE id = ?').run(id);
}
