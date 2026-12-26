import { DEFAULT_GRANTS, type Grants } from '@plansays/coach';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createAssistant,
  listAssistants,
  refreshAssistant,
  requireAssistant,
  revokeAssistant,
  type IssuedTokens,
  type RecentRotations,
} from './assistants.js';
import type { Config } from './config.js';
import { openDatabase, type Database } from './db.js';
import { createDevice } from './devices.js';
import type { Reply, Request } from './http.js';

const START = new Date('2026-12-21T08:00:00Z');
const secondsLater = (s: number) => new Date(START.getTime() + s * 1000);
const CONFIG: Config = {
  publicUrl: new URL('https://run.example.com'),
  dataDir: '',
  port: 0,
  trustProxy: false,
};
const RESOURCE = 'https://run.example.com/mcp';
const CHALLENGE =
  'Bearer resource_metadata="https://run.example.com/.well-known/oauth-protected-resource/mcp", ' +
  'scope="plan:change runs:see fitness:see profile:see strength:change"';
const GRANTS: Grants = { ...DEFAULT_GRANTS, runs: 'none' };

let dir: string;
let db: Database;
let accountId: number;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'plansays-assistants-'));
  db = openDatabase(join(dir, 'plansays.db'));
  accountId = addAccount('Ada');
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

function addAccount(name: string): number {
  return Number(
    db
      .prepare("INSERT INTO accounts (name, password_hash, created_at) VALUES (?, 'x', ?)")
      .run(name, START.toISOString()).lastInsertRowid,
  );
}

function connect(
  fields: { accountId?: number; name?: string; resource?: string; now?: Date } = {},
): IssuedTokens {
  return db.transaction(() =>
    createAssistant(
      db,
      {
        accountId: fields.accountId ?? accountId,
        clientId: 'client-1',
        name: fields.name ?? 'Claude',
        grants: GRANTS,
        resource: fields.resource ?? RESOURCE,
      },
      fields.now ?? START,
    ),
  );
}

const bearer = (token: string): Request =>
  ({ headers: { authorization: `Bearer ${token}` } }) as Request;

const isReply = (value: unknown): value is Reply =>
  typeof value === 'object' && value !== null && 'status' in value;

function refused(req: Request, now = START): Reply {
  const answer = requireAssistant(db, CONFIG, req, now);
  if (!isReply(answer)) throw new Error('The request was accepted');
  return answer;
}

describe('requireAssistant', () => {
  it('accepts a live access token and gives the account, the device and the grants', () => {
    const tokens = connect();
    const req = bearer(tokens.accessToken);
    const answer = requireAssistant(db, CONFIG, req, START);
    expect(answer).toEqual({ accountId, deviceId: tokens.deviceId, grants: GRANTS });
    expect(req.account).toBe(accountId);
  });

  it('records its last use at most once a minute', () => {
    const tokens = connect();
    const lastUsed = () =>
      (db.prepare('SELECT last_used_at FROM devices').get() as { last_used_at: string })
        .last_used_at;
    requireAssistant(db, CONFIG, bearer(tokens.accessToken), START);
    expect(lastUsed()).toBe(START.toISOString());
    requireAssistant(db, CONFIG, bearer(tokens.accessToken), secondsLater(59));
    expect(lastUsed()).toBe(START.toISOString());
    requireAssistant(db, CONFIG, bearer(tokens.accessToken), secondsLater(60));
    expect(lastUsed()).toBe(secondsLater(60).toISOString());
  });

  it('answers a request without a token with the challenge', () => {
    const reply = refused({ headers: {} } as Request);
    expect(reply.status).toBe(401);
    expect(reply.headers?.['WWW-Authenticate']).toBe(CHALLENGE);
  });

  it.each([
    ['an unknown token', `Bearer ${'A'.repeat(43)}`],
    ['a malformed header', 'Bearer abc'],
    ['another scheme', `Basic ${'A'.repeat(43)}`],
  ])('answers %s with the challenge and invalid_token', (_, authorization) => {
    connect();
    const reply = refused({ headers: { authorization } } as Request);
    expect(reply.status).toBe(401);
    expect(reply.headers?.['WWW-Authenticate']).toBe(
      CHALLENGE.replace('Bearer ', 'Bearer error="invalid_token", '),
    );
  });

  it('an expired access token is refused', () => {
    const tokens = connect();
    expect(
      isReply(requireAssistant(db, CONFIG, bearer(tokens.accessToken), secondsLater(3599))),
    ).toBe(false);
    expect(refused(bearer(tokens.accessToken), secondsLater(3600)).status).toBe(401);
  });

  it('refuses a refresh token', () => {
    expect(refused(bearer(connect().refreshToken)).status).toBe(401);
  });

  it('a token for another resource is refused', () => {
    const tokens = connect({ resource: 'https://other.example.com/mcp' });
    expect(refused(bearer(tokens.accessToken)).status).toBe(401);
  });

  it('refuses an app device key', () => {
    const key = db.transaction(() =>
      createDevice(db, { accountId, name: 'iPhone', client: 'plansays-app', now: START }),
    );
    expect(refused(bearer(key)).status).toBe(401);
  });

  it('a disabled account’s assistants stop working', () => {
    const tokens = connect();
    db.prepare('UPDATE accounts SET disabled = 1 WHERE id = ?').run(accountId);
    expect(refused(bearer(tokens.accessToken)).status).toBe(401);
  });

  it('refuses the tokens of a disconnected assistant, and deletes them', () => {
    const tokens = connect();
    expect(db.transaction(() => revokeAssistant(db, tokens.deviceId, START))).toBe(true);
    expect(refused(bearer(tokens.accessToken)).status).toBe(401);
    expect(db.prepare('SELECT COUNT(*) AS n FROM assistant_tokens').get()).toEqual({ n: 0 });
    expect(db.transaction(() => revokeAssistant(db, tokens.deviceId, START))).toBe(false);
  });
});

describe('revokeAssistant', () => {
  it('leaves an app device alone', () => {
    db.transaction(() =>
      createDevice(db, { accountId, name: 'iPhone', client: 'plansays-app', now: START }),
    );
    const id = (db.prepare('SELECT id FROM devices').get() as { id: number }).id;
    expect(db.transaction(() => revokeAssistant(db, id, START))).toBe(false);
    expect(db.prepare('SELECT revoked_at FROM devices').get()).toEqual({ revoked_at: null });
  });
});

describe('refreshAssistant', () => {
  const grant = (refreshToken: string) => ({
    refreshToken,
    clientId: 'client-1',
    resource: RESOURCE,
  });

  it('after a restart, the old refresh token within 2 minutes is refused without revoking', () => {
    const tokens = connect();
    const next = db.transaction(() =>
      refreshAssistant(db, new Map(), grant(tokens.refreshToken), START),
    );
    if (!next || next === 'tooFast') throw new Error('The refresh was refused');
    const restarted: RecentRotations = new Map();
    expect(
      db.transaction(() =>
        refreshAssistant(db, restarted, grant(tokens.refreshToken), secondsLater(30)),
      ),
    ).toBeUndefined();
    expect(db.prepare('SELECT revoked_at FROM devices').get()).toEqual({ revoked_at: null });
    expect(
      db.transaction(() =>
        refreshAssistant(db, restarted, grant(next.refreshToken), secondsLater(31)),
      ),
    ).toMatchObject({ deviceId: tokens.deviceId, grants: GRANTS });
  });

  it('keeps no recent pair older than 2 minutes once another is added', () => {
    const recent: RecentRotations = new Map();
    const one = connect();
    const two = connect({ name: 'Other' });
    db.transaction(() => refreshAssistant(db, recent, grant(one.refreshToken), START));
    db.transaction(() => refreshAssistant(db, recent, grant(two.refreshToken), secondsLater(120)));
    expect([...recent.values()].map((e) => e.tokens.deviceId)).toEqual([two.deviceId]);
  });
});

describe('listAssistants', () => {
  it('lists the account’s live assistants only', () => {
    const first = connect({ name: 'Claude' });
    connect({ name: 'ChatGPT', now: secondsLater(60) });
    const gone = connect({ name: 'Gone' });
    connect({ accountId: addAccount('Bo'), name: 'Other' });
    db.transaction(() => {
      createDevice(db, { accountId, name: 'iPhone', client: 'plansays-app', now: START });
      revokeAssistant(db, gone.deviceId, START);
    });
    requireAssistant(db, CONFIG, bearer(first.accessToken), secondsLater(120));
    expect(listAssistants(db, accountId)).toEqual([
      {
        id: first.deviceId,
        name: 'Claude',
        grants: GRANTS,
        createdAt: START.toISOString(),
        lastUsedAt: secondsLater(120).toISOString(),
      },
      expect.objectContaining({ name: 'ChatGPT', lastUsedAt: null }),
    ]);
  });
});
