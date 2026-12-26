import { copyFileSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  DatabaseTooNewError,
  MIGRATIONS,
  OldTrainingDataError,
  UnclearDatabaseError,
  databaseFile,
  openDatabase,
  type Database,
} from './db.js';

let dir: string;
let db: Database;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'plansays-db-'));
  db = openDatabase(join(dir, 'plansays.db'));
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

const tables = () =>
  db
    .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name`)
    .all()
    .map((r) => r['name']);

function addAccount(name: string): number {
  const row = db
    .prepare(
      `INSERT INTO accounts (name, password_hash, is_admin, created_at) VALUES (?, 'x', 0, '2026-12-20T00:00:00.000Z') RETURNING id`,
    )
    .get(name);
  return Number(row?.['id']);
}

describe('openDatabase', () => {
  it('creates every table of the spec', () => {
    expect(tables()).toEqual([
      'accounts',
      'assistant_tokens',
      'assistants',
      'auth_codes',
      'calendar_links',
      'devices',
      'documents',
      'invites',
      'oauth_clients',
      'operations',
      'sessions',
      'tracks',
    ]);
  });

  it('opens an existing file again without losing data', () => {
    addAccount('ada');
    db.close();
    db = openDatabase(join(dir, 'plansays.db'));
    expect(db.prepare('SELECT name FROM accounts').all()).toEqual([{ name: 'ada' }]);
  });

  it('uses write-ahead logging and enforces foreign keys', () => {
    expect(db.prepare('PRAGMA journal_mode').get()).toEqual({ journal_mode: 'wal' });
    expect(() =>
      db
        .prepare(
          `INSERT INTO sessions (secret_hash, account_id, created_at, expires_at, last_seen_at) VALUES ('h', 999, 'a', 'b', 'c')`,
        )
        .run(),
    ).toThrow(/FOREIGN KEY/);
  });

  it('treats usernames as unique regardless of case', () => {
    addAccount('Ada');
    expect(() => addAccount('ada')).toThrow(/UNIQUE/);
  });

  it('removes an account’s training, devices and sessions with the account', () => {
    const id = addAccount('ada');
    const now = '2026-12-20T00:00:00.000Z';
    db.prepare(
      `INSERT INTO sessions (secret_hash, account_id, created_at, expires_at, last_seen_at) VALUES ('s', ?, ?, ?, ?)`,
    ).run(id, now, now, now);
    db.prepare(
      `INSERT INTO devices (account_id, key_hash, name, client, created_at) VALUES (?, 'k', 'iPhone', 'plansays-app', ?)`,
    ).run(id, now);
    db.prepare(
      `INSERT INTO documents (account_id, generation, document, version, updated_at) VALUES (?, 'g', '{}', 0, ?)`,
    ).run(id, now);
    db.prepare(
      `INSERT INTO operations (account_id, version, op_id, operation, received_at, request_hash, answer) VALUES (?, 1, 'o', '{}', ?, 'h', '{}')`,
    ).run(id, now);
    db.prepare(`INSERT INTO tracks (account_id, run_id, track) VALUES (?, 'r', '[]')`).run(id);
    db.prepare('DELETE FROM accounts WHERE id = ?').run(id);
    for (const table of ['sessions', 'devices', 'documents', 'operations', 'tracks']) {
      expect(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()).toEqual({ n: 0 });
    }
  });

  it('keeps operation ids unique per account', () => {
    const a = addAccount('ada');
    const b = addAccount('bob');
    const insert = db.prepare(
      `INSERT INTO operations (account_id, version, op_id, operation, received_at, request_hash, answer) VALUES (?, ?, 'same', '{}', 'now', 'h', '{}')`,
    );
    insert.run(a, 1);
    insert.run(b, 1);
    expect(() => insert.run(a, 2)).toThrow(/UNIQUE/);
  });
});

describe('migrations', () => {
  const version = (d: Database) => d.prepare('PRAGMA user_version').get();

  it('ends a new database at the latest version', () => {
    expect(version(db)).toEqual({ user_version: MIGRATIONS.length });
  });

  it('stamps a database of the first server, which has no version, and migrates it, keeping its rows', () => {
    db.close();
    const file = join(dir, 'old.db');
    const old = new DatabaseSync(file);
    old.exec(MIGRATIONS[0] as string);
    old.exec(
      `INSERT INTO accounts (name, password_hash, is_admin, created_at) VALUES ('ada', 'x', 0, 'now')`,
    );
    expect(old.prepare('PRAGMA user_version').get()).toEqual({ user_version: 0 });
    old.close();
    db = openDatabase(file);
    expect(db.prepare('SELECT name FROM accounts').all()).toEqual([{ name: 'ada' }]);
    expect(version(db)).toEqual({ user_version: MIGRATIONS.length });
  });

  it('gives the accounts of server 0.2.0 no language, and keeps them with their training', () => {
    db.close();
    const file = join(dir, 'before.db');
    openDatabase(file, MIGRATIONS.slice(0, 3)).close();
    const old = new DatabaseSync(file);
    old.exec(
      `INSERT INTO accounts (name, password_hash, is_admin, created_at, time_zone)
         VALUES ('ada', 'x', 1, 'now', 'Europe/Budapest');
       INSERT INTO documents (account_id, generation, document, version, updated_at)
         VALUES (1, 'g', '{}', 7, 'now')`,
    );
    old.close();
    db = openDatabase(file);
    expect(db.prepare('SELECT name, time_zone, locale FROM accounts').all()).toEqual([
      { name: 'ada', time_zone: 'Europe/Budapest', locale: null },
    ]);
    expect(db.prepare('SELECT version FROM documents').all()).toEqual([{ version: 7 }]);
    expect(version(db)).toEqual({ user_version: MIGRATIONS.length });
  });

  it('gives the accounts of version 4 no calendar link, and keeps them with their training', () => {
    db.close();
    const file = join(dir, 'before.db');
    openDatabase(file, MIGRATIONS.slice(0, 4)).close();
    const old = new DatabaseSync(file);
    old.exec(
      `INSERT INTO accounts (name, password_hash, is_admin, created_at, locale)
         VALUES ('ada', 'x', 1, 'now', 'hu-HU');
       INSERT INTO documents (account_id, generation, document, version, updated_at)
         VALUES (1, 'g', '{}', 7, 'now')`,
    );
    old.close();
    db = openDatabase(file);
    expect(db.prepare('SELECT name, locale FROM accounts').all()).toEqual([
      { name: 'ada', locale: 'hu-HU' },
    ]);
    expect(db.prepare('SELECT version FROM documents').all()).toEqual([{ version: 7 }]);
    expect(db.prepare('SELECT * FROM calendar_links').all()).toEqual([]);
    expect(version(db)).toEqual({ user_version: MIGRATIONS.length });
  });

  it('runs only the migrations above the stored version', () => {
    db.close();
    const file = join(dir, 'twice.db');
    openDatabase(file).close();
    db = openDatabase(file, [...MIGRATIONS, 'CREATE TABLE extra (x INTEGER) STRICT']);
    expect(tables()).toContain('extra');
    expect(version(db)).toEqual({ user_version: MIGRATIONS.length + 1 });
  });

  it('leaves the version and tables unchanged when a migration fails', () => {
    db.close();
    const file = join(dir, 'broken.db');
    openDatabase(file).close();
    const broken = [...MIGRATIONS, 'CREATE TABLE half (x INTEGER); NOT SQL'];
    expect(() => openDatabase(file, broken)).toThrow();
    db = openDatabase(file);
    expect(version(db)).toEqual({ user_version: MIGRATIONS.length });
    expect(tables()).not.toContain('half');
  });

  it('refuses a database written by a newer server and leaves it unchanged', () => {
    db.close();
    const file = join(dir, 'newer.db');
    openDatabase(file, [...MIGRATIONS, 'CREATE TABLE extra (x INTEGER) STRICT']).close();
    expect(() => openDatabase(file)).toThrow(DatabaseTooNewError);
    expect(() => openDatabase(file)).toThrow(/newer than this server/);
    db = openDatabase(file, [...MIGRATIONS, 'CREATE TABLE extra (x INTEGER) STRICT']);
    expect(version(db)).toEqual({ user_version: MIGRATIONS.length + 1 });
  });

  it('closes the file when opening fails', () => {
    db.close();
    const file = join(dir, 'failing.db');
    openDatabase(file).close();
    const close = vi.spyOn(DatabaseSync.prototype, 'close');
    expect(() => openDatabase(file, [...MIGRATIONS, 'NOT SQL'])).toThrow();
    // The check for old training opens and closes it first
    expect(close).toHaveBeenCalledTimes(2);
    openDatabase(file, [...MIGRATIONS, 'CREATE TABLE extra (x INTEGER) STRICT']).close();
    close.mockClear();
    expect(() => openDatabase(file)).toThrow(DatabaseTooNewError);
    expect(close).toHaveBeenCalledTimes(2);
    close.mockRestore();
    db = openDatabase(file, [...MIGRATIONS, 'CREATE TABLE extra (x INTEGER) STRICT']);
  });
});

describe('training of a test version', () => {
  const NOW = '2026-12-20T00:00:00Z';
  const DOCUMENT = `INSERT INTO documents (account_id, generation, document, version, updated_at)
    VALUES (1, 'g', '{}', 0, '${NOW}')`;
  const OPERATION = `INSERT INTO operations
    (account_id, version, op_id, operation, received_at, request_hash, answer)
    VALUES (1, 1, 'o', '{}', '${NOW}', 'h', '{}')`;

  // A database as the test version with this many migrations left it; 0: the first server, which stamped none
  function oldDatabase(file: string, migrations: number, training: string): DatabaseSync {
    const old = new DatabaseSync(file);
    old.exec('PRAGMA journal_mode = WAL');
    for (const sql of MIGRATIONS.slice(0, Math.max(migrations, 1))) old.exec(sql);
    old.exec(`PRAGMA user_version = ${migrations}`);
    old.exec(
      `INSERT INTO accounts (name, password_hash, is_admin, created_at) VALUES ('ada', 'x', 1, '${NOW}')`,
    );
    old.exec(training);
    return old;
  }

  const bytes = (folder: string) =>
    Object.fromEntries(
      readdirSync(folder)
        // Shared memory of the open connections, rebuilt at every start
        .filter((name) => !name.endsWith('-shm'))
        .map((name) => [name, readFileSync(join(folder, name)).toString('base64')]),
    );

  it.each([
    [0, 'a document', DOCUMENT],
    [1, 'a document', DOCUMENT],
    [2, 'a document', DOCUMENT],
    [2, 'an operation', OPERATION],
  ])('of version %i with %s is refused and left as it is', (version, _what, training) => {
    const folder = mkdtempSync(join(dir, 'old-'));
    const file = join(folder, 'plansays.db');
    oldDatabase(file, version, training).close();
    const before = bytes(folder);
    expect(() => openDatabase(file)).toThrow(OldTrainingDataError);
    expect(() => openDatabase(file)).toThrow(
      `The training data in ${folder} is from an earlier test version of Plan Says Run and can't be upgraded. Move the folder away and start with an empty one.`,
    );
    const after = bytes(folder);
    expect(after['plansays.db']).toBe(before['plansays.db']);
    // Reading may leave an empty write-ahead log
    expect(after['plansays.db-wal'] ?? '').toBe('');
  });

  it('is found in the write-ahead log of a server that was killed, which stays as it is', () => {
    const live = join(dir, 'live.db');
    const old = oldDatabase(live, 2, DOCUMENT);
    const folder = mkdtempSync(join(dir, 'killed-'));
    const file = join(folder, 'plansays.db');
    copyFileSync(live, file);
    copyFileSync(`${live}-wal`, `${file}-wal`);
    old.close();
    const before = bytes(folder);
    expect(before['plansays.db-wal']).not.toBe('');
    expect(() => openDatabase(file)).toThrow(OldTrainingDataError);
    expect(bytes(folder)).toEqual(before);
  });

  it.each([0, 1, 2])('is not in a version %i database with accounts only, which upgrades', (v) => {
    db.close();
    const file = join(dir, 'accounts.db');
    oldDatabase(file, v, '').close();
    db = openDatabase(file);
    expect(db.prepare('SELECT name FROM accounts').all()).toEqual([{ name: 'ada' }]);
    expect(db.prepare('PRAGMA user_version').get()).toEqual({ user_version: MIGRATIONS.length });
  });

  it('is not what this version saves', () => {
    const file = join(dir, 'plansays.db');
    addAccount('ada');
    db.exec(DOCUMENT);
    db.exec(OPERATION);
    db.close();
    db = openDatabase(file);
    expect(db.prepare('SELECT COUNT(*) AS n FROM documents').get()).toEqual({ n: 1 });
  });
});

describe('the database of a server from before the new name', () => {
  let folder: string;
  let old: string;
  beforeEach(() => {
    folder = mkdtempSync(join(dir, 'renamed-'));
    old = join(folder, 'openrun.db');
  });

  // As version 1.0.1 made it
  function release(file: string): Database {
    const made = openDatabase(file, MIGRATIONS.slice(0, 5));
    made.exec(`INSERT INTO accounts (name, password_hash, created_at) VALUES ('ada', 'x', 'now')`);
    made.exec(
      `INSERT INTO devices (account_id, key_hash, name, client, created_at)
       VALUES (1, 'k', 'iPhone', 'openrun-app', 'now')`,
    );
    return made;
  }

  it('gets its new name and keeps its devices', () => {
    release(old).close();
    const file = databaseFile(folder);
    expect(file).toBe(join(folder, 'plansays.db'));
    expect(readdirSync(folder)).toEqual(['plansays.db']);
    const opened = openDatabase(file);
    expect(opened.prepare('SELECT name, client FROM devices').all()).toEqual([
      { name: 'iPhone', client: 'plansays-app' },
    ]);
    opened.close();
    expect(databaseFile(folder)).toBe(file);
  });

  it('keeps what was only in the write-ahead log of a server that was killed', () => {
    const live = join(dir, 'killed.db');
    const running = release(live);
    copyFileSync(live, old);
    copyFileSync(`${live}-wal`, `${old}-wal`);
    running.close();
    const opened = openDatabase(databaseFile(folder));
    expect(opened.prepare('SELECT name FROM accounts').all()).toEqual([{ name: 'ada' }]);
    opened.close();
  });

  it('is left alone while another server uses it', () => {
    const running = release(old);
    expect(() => databaseFile(folder)).toThrow('is still in use');
    expect(existsSync(join(folder, 'plansays.db'))).toBe(false);
    expect(running.prepare('SELECT name FROM accounts').all()).toEqual([{ name: 'ada' }]);
    running.close();
    expect(databaseFile(folder)).toBe(join(folder, 'plansays.db'));
  });

  it('is not chosen or dropped when there is one with the new name too', () => {
    release(old).close();
    release(join(folder, 'plansays.db')).close();
    expect(() => databaseFile(folder)).toThrow(UnclearDatabaseError);
    expect(readdirSync(folder).sort()).toEqual(['openrun.db', 'plansays.db']);
  });

  it('is not needed for a new server', () => {
    expect(databaseFile(folder)).toBe(join(folder, 'plansays.db'));
    expect(readdirSync(folder)).toEqual([]);
  });
});

describe('transaction', () => {
  it('commits what the function wrote and returns its result', () => {
    const result = db.transaction(() => {
      addAccount('ada');
      return 42;
    });
    expect(result).toBe(42);
    expect(db.prepare('SELECT COUNT(*) AS n FROM accounts').get()).toEqual({ n: 1 });
  });

  it('rolls everything back and rethrows when the function throws', () => {
    expect(() =>
      db.transaction(() => {
        addAccount('ada');
        throw new Error('boom');
      }),
    ).toThrow('boom');
    expect(db.prepare('SELECT COUNT(*) AS n FROM accounts').get()).toEqual({ n: 0 });
  });

  it('rethrows the original error when the transaction already ended', () => {
    expect(() =>
      db.transaction(() => {
        addAccount('ada');
        db.exec('ROLLBACK');
        throw new Error('boom');
      }),
    ).toThrow('boom');
    expect(db.prepare('SELECT COUNT(*) AS n FROM accounts').get()).toEqual({ n: 0 });
  });
});
