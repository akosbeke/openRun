import { join } from 'node:path';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { openDatabase, type Database } from './db.js';
import { openSetupCode, setupLink } from './invites.js';

let dir: string;
let db: Database;
const now = new Date('2026-12-20T08:00:00Z');

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'plansays-invites-'));
  db = openDatabase(join(dir, 'plansays.db'));
});

afterEach(async () => {
  db.close();
  await rm(dir, { recursive: true, force: true });
});

describe('setupLink', () => {
  it('is a new setup address while the server has no account', () => {
    const first = setupLink(db, new URL('https://run.example.com'), now);
    const second = setupLink(db, new URL('https://run.example.com'), now);
    const code = (link: string | undefined) => new URL(link ?? '').searchParams.get('code') ?? '';
    expect(first).toMatch(/^https:\/\/run\.example\.com\/setup\?code=[A-Za-z0-9_-]{43}$/);
    expect(openSetupCode(db, code(first))).toBeUndefined();
    expect(openSetupCode(db, code(second))).toBeDefined();
  });

  it('is none once an account exists', () => {
    db.prepare(
      "INSERT INTO accounts (name, password_hash, is_admin, created_at) VALUES ('a', 'x', 1, 'now')",
    ).run();
    expect(setupLink(db, new URL('https://run.example.com'), now)).toBeUndefined();
  });
});
