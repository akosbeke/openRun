import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { accountToday, accountWaiting, parseWaiting, validTimeZone } from './today.js';
import { setUpAdmin, signUpRunner, startTestServer, type TestServer } from './test-helpers.js';

let server: TestServer;

beforeEach(async () => {
  server = await startTestServer({ now: new Date('2026-12-21T23:30:00Z') });
  await signUpRunner(server, await setUpAdmin(server), { name: 'Ada', password: 'ada password 1' });
});

afterEach(async () => {
  await server.close();
});

const accountId = () =>
  Number(
    (server.db.prepare('SELECT id FROM accounts WHERE name = ?').get('Ada') as { id: number }).id,
  );

describe('accountToday', () => {
  it("follows the account's time zone", () => {
    server.db
      .prepare('UPDATE accounts SET time_zone = ? WHERE id = ?')
      .run('Europe/Budapest', accountId());
    expect(accountToday(server.db, accountId(), server.clock.now())).toBe('2026-12-22');
  });

  it("is the server's date without a stored zone", () => {
    expect(accountToday(server.db, accountId(), server.clock.now())).toBe('2026-12-21');
  });
});

describe('accountWaiting', () => {
  it('is empty until a phone reports', () => {
    expect(accountWaiting(server.db, accountId())).toEqual([]);
  });
});

describe('validTimeZone', () => {
  it('accepts an IANA zone and refuses anything else', () => {
    expect(validTimeZone('Europe/Budapest')).toBe('Europe/Budapest');
    expect(validTimeZone('Mars/Olympus')).toBeUndefined();
    expect(validTimeZone('UTC')).toBe('UTC');
    expect(validTimeZone('Asia/Kolkata')).toBe('Asia/Kolkata');
    expect(validTimeZone('x'.repeat(65))).toBeUndefined();
    expect(validTimeZone('')).toBeUndefined();
    expect(validTimeZone(undefined)).toBeUndefined();
  });
});

describe('parseWaiting', () => {
  it('reads a comma-separated list; empty means none', () => {
    expect(parseWaiting('a,b')).toEqual(['a', 'b']);
    expect(parseWaiting('')).toEqual([]);
  });

  it('refuses an empty id, a long id and more than 100 ids', () => {
    expect(parseWaiting('a,,b')).toBeUndefined();
    expect(parseWaiting('x'.repeat(201))).toBeUndefined();
    expect(parseWaiting(Array.from({ length: 101 }, (_, i) => `r${i}`).join(','))).toBeUndefined();
    expect(parseWaiting(Array.from({ length: 100 }, (_, i) => `r${i}`).join(','))).toHaveLength(
      100,
    );
  });
});
