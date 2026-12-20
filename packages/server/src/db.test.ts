import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase, type Database } from './db.js';

let dir: string;
let db: Database;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'openrun-db-'));
  db = openDatabase(join(dir, 'openrun.db'));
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
      'auth_codes',
      'devices',
      'documents',
      'invites',
      'operations',
      'sessions',
      'tracks',
    ]);
  });

  it('opens an existing file again without losing data', () => {
    addAccount('ada');
    db.close();
    db = openDatabase(join(dir, 'openrun.db'));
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

  it('treats sign-in names as unique regardless of case', () => {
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
      `INSERT INTO devices (account_id, key_hash, name, client, created_at) VALUES (?, 'k', 'iPhone', 'openrun-app', ?)`,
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
