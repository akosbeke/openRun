import { existsSync, renameSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DatabaseSync, type StatementSync } from 'node:sqlite';

// Index = version - 1. Append only; never edit an entry that has shipped.
export const MIGRATIONS: readonly string[] = [
  `
CREATE TABLE IF NOT EXISTS accounts (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  is_admin INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  last_active_at TEXT,
  disabled INTEGER NOT NULL DEFAULT 0
) STRICT;

CREATE TABLE IF NOT EXISTS invites (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('setup', 'invite', 'reset')),
  secret_hash TEXT NOT NULL UNIQUE,
  account_id INTEGER REFERENCES accounts (id) ON DELETE CASCADE,
  created_by INTEGER REFERENCES accounts (id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT,
  used_at TEXT,
  used_by INTEGER REFERENCES accounts (id) ON DELETE SET NULL
) STRICT;

CREATE TABLE IF NOT EXISTS sessions (
  secret_hash TEXT PRIMARY KEY,
  account_id INTEGER NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS sessions_account ON sessions (account_id);

CREATE TABLE IF NOT EXISTS devices (
  id INTEGER PRIMARY KEY,
  account_id INTEGER NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  key_hash TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  client TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_used_at TEXT,
  revoked_at TEXT
) STRICT;
CREATE INDEX IF NOT EXISTS devices_account ON devices (account_id);

CREATE TABLE IF NOT EXISTS auth_codes (
  code_hash TEXT PRIMARY KEY,
  account_id INTEGER NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  client_id TEXT NOT NULL,
  redirect_uri TEXT NOT NULL,
  code_challenge TEXT NOT NULL,
  device_name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT
) STRICT;

CREATE TABLE IF NOT EXISTS documents (
  account_id INTEGER PRIMARY KEY REFERENCES accounts (id) ON DELETE CASCADE,
  generation TEXT NOT NULL,
  document TEXT NOT NULL,
  version INTEGER NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS operations (
  account_id INTEGER NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  op_id TEXT NOT NULL,
  operation TEXT NOT NULL,
  received_at TEXT NOT NULL,
  device_id INTEGER REFERENCES devices (id) ON DELETE SET NULL,
  request_hash TEXT NOT NULL,
  answer TEXT NOT NULL,
  PRIMARY KEY (account_id, version),
  UNIQUE (account_id, op_id)
) STRICT;
CREATE INDEX IF NOT EXISTS operations_device ON operations (device_id);

CREATE TABLE IF NOT EXISTS tracks (
  account_id INTEGER NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  run_id TEXT NOT NULL,
  track TEXT NOT NULL,
  PRIMARY KEY (account_id, run_id)
) STRICT;
`,
  `
ALTER TABLE accounts ADD COLUMN time_zone TEXT;
ALTER TABLE accounts ADD COLUMN waiting TEXT NOT NULL DEFAULT '[]';

CREATE TABLE oauth_clients (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  redirect_uris TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('registered', 'metadata')),
  fetched_at TEXT,
  created_at TEXT NOT NULL,
  last_used_at TEXT
) STRICT;

ALTER TABLE auth_codes ADD COLUMN grants TEXT;
ALTER TABLE auth_codes ADD COLUMN resource TEXT;

CREATE TABLE assistants (
  device_id INTEGER PRIMARY KEY REFERENCES devices (id) ON DELETE CASCADE,
  client_id TEXT NOT NULL,
  grants TEXT NOT NULL,
  resource TEXT NOT NULL
) STRICT;
CREATE INDEX assistants_client ON assistants (client_id);

CREATE TABLE assistant_tokens (
  hash TEXT PRIMARY KEY,
  device_id INTEGER NOT NULL REFERENCES devices (id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('access', 'refresh')),
  expires_at TEXT NOT NULL,
  rotated_at TEXT,
  replaced_by TEXT
) STRICT;
CREATE INDEX assistant_tokens_device ON assistant_tokens (device_id);
CREATE INDEX assistant_tokens_expiry ON assistant_tokens (expires_at);
`,
  // The schema stays; from this version on the training is in the format of export version 5
  '',
  'ALTER TABLE accounts ADD COLUMN locale TEXT',
  `
CREATE TABLE calendar_links (
  account_id INTEGER PRIMARY KEY REFERENCES accounts (id) ON DELETE CASCADE,
  secret_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL
) STRICT;
`,
  // The app's client id from when it was called openRun
  "UPDATE devices SET client = 'plansays-app' WHERE client = 'openrun-app'",
];
const FIRST_READABLE_VERSION = 3;

/** The database was migrated by a newer server, whose schema this one doesn't know. */
export class DatabaseTooNewError extends Error {
  override name = 'DatabaseTooNewError';
  constructor(version: number, known: number) {
    super(
      `The database is at version ${version}, newer than this server (version ${known}). Run a newer server.`,
    );
  }
}

/** The database holds training of a test version, which nothing here can read. */
export class OldTrainingDataError extends Error {
  override name = 'OldTrainingDataError';
  constructor(dataDir: string) {
    super(
      `The training data in ${dataDir} is from an earlier test version of Plan Says Run and can't be upgraded. Move the folder away and start with an empty one.`,
    );
  }
}

/** The data folder is not as a server leaves it, and only its owner can say what to keep. */
export class UnclearDatabaseError extends Error {
  override name = 'UnclearDatabaseError';
}

const userVersion = (db: DatabaseSync) =>
  Number(db.prepare('PRAGMA user_version').get()?.['user_version']);

/** Read-only, so a refused file and its write-ahead log keep every byte. */
function refuseOldTraining(file: string): void {
  if (!existsSync(file)) return;
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    if (userVersion(db) >= FIRST_READABLE_VERSION) return;
    const tables = db
      .prepare(
        `SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('documents', 'operations')`,
      )
      .all();
    if (tables.some(({ name }) => db.prepare(`SELECT 1 FROM ${String(name)} LIMIT 1`).get())) {
      throw new OldTrainingDataError(dirname(file));
    }
  } finally {
    db.close();
  }
}

export class Database {
  readonly #db: DatabaseSync;

  constructor(file: string, migrations: readonly string[] = MIGRATIONS) {
    refuseOldTraining(file);
    this.#db = new DatabaseSync(file);
    try {
      this.#migrate(migrations);
    } catch (e) {
      this.#db.close();
      throw e;
    }
  }

  #migrate(migrations: readonly string[]): void {
    this.#db.exec(
      'PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;',
    );
    const current = userVersion(this.#db);
    if (current > migrations.length) throw new DatabaseTooNewError(current, migrations.length);
    // The first server left version 0 on a database with tables. They are those of the first
    // migration, which creates only what is missing
    for (let version = current + 1; version <= migrations.length; version++) {
      this.transaction(() => {
        this.#db.exec(migrations[version - 1] as string);
        this.#db.exec(`PRAGMA user_version = ${version}`);
      });
    }
  }

  prepare(sql: string): StatementSync {
    return this.#db.prepare(sql);
  }

  exec(sql: string): void {
    this.#db.exec(sql);
  }

  transaction<T>(fn: () => T): T {
    this.#db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      if (result instanceof Promise) throw new TypeError('A transaction must be synchronous');
      this.#db.exec('COMMIT');
      return result;
    } catch (e) {
      // A failed statement or COMMIT may have ended the transaction; the original error says why
      if (this.#db.isTransaction) this.#db.exec('ROLLBACK');
      throw e;
    }
  }

  close(): void {
    this.#db.close();
  }
}

const DATABASE_FILE = 'plansays.db';
// Its name up to version 1.0.1
const OLD_DATABASE_FILE = 'openrun.db';

/** Where the database of a data folder is. Renames one of an earlier version, at the first start. */
export function databaseFile(dataDir: string): string {
  const file = join(dataDir, DATABASE_FILE);
  const old = join(dataDir, OLD_DATABASE_FILE);
  if (!existsSync(old)) return file;
  if (existsSync(file)) {
    throw new UnclearDatabaseError(
      `${dataDir} holds both ${DATABASE_FILE} and ${OLD_DATABASE_FILE}, its name up to version 1.0.1. Move the one you don't want to keep to another folder, with its -wal and -shm files.`,
    );
  }
  refuseOldTraining(old);
  // Closing the last connection writes everything into the one file and removes the write-ahead log
  const db = new DatabaseSync(old);
  try {
    db.exec('PRAGMA busy_timeout = 5000; PRAGMA wal_checkpoint(TRUNCATE);');
  } finally {
    db.close();
  }
  if (existsSync(`${old}-wal`)) {
    throw new UnclearDatabaseError(
      `${old} is still in use. Stop the other server that uses it, then start this one again.`,
    );
  }
  renameSync(old, file);
  return file;
}

export function openDatabase(file: string, migrations: readonly string[] = MIGRATIONS): Database {
  return new Database(file, migrations);
}
