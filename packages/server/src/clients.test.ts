import { DEFAULT_GRANTS } from '@plansays/coach';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  SCOPES,
  findClient,
  grantedScope,
  parseScopes,
  redirectAllowed,
  type Client,
  type FetchDocument,
} from './clients.js';
import { createAssistant } from './assistants.js';
import { openDatabase, type Database } from './db.js';
import { FetchRefusedError } from './safeFetch.js';
import { count, startTestServer, type TestServer } from './test-helpers.js';

const DAY_MINUTES = 24 * 60;

const START = new Date('2026-12-21T08:00:00Z');
const minutesLater = (m: number) => new Date(START.getTime() + m * 60_000);
const DOC_URL = 'https://assistant.example.com/oauth/client.json';
const DOC = {
  client_id: DOC_URL,
  client_name: 'Example Assistant',
  redirect_uris: ['https://assistant.example.com/callback'],
};

/** Unused registered clients, created at `at`. */
function addClients(db: Database, n: number, at: Date, prefix = 'old') {
  db.transaction(() => {
    const insert = db.prepare(
      `INSERT INTO oauth_clients (id, name, redirect_uris, kind, created_at)
       VALUES (?, 'Old', '["https://a.example/cb"]', 'registered', ?)`,
    );
    for (let i = 0; i < n; i++) insert.run(`${prefix}-${i}`, at.toISOString());
  });
}

/** An assistant connected with the client, on a new account. */
function connectWith(db: Database, clientId: string, at: Date) {
  db.transaction(() => {
    const accountId = db
      .prepare("INSERT INTO accounts (name, password_hash, created_at) VALUES (?, 'x', ?)")
      .run(`Runner ${clientId}`, at.toISOString()).lastInsertRowid;
    createAssistant(
      db,
      {
        accountId: Number(accountId),
        clientId,
        name: 'Claude',
        grants: DEFAULT_GRANTS,
        resource: 'r',
      },
      at,
    );
  });
}

describe('scopes', () => {
  it('lists one scope per category and access', () => {
    expect(SCOPES).toEqual([
      'plan:see',
      'plan:change',
      'runs:see',
      'fitness:see',
      'profile:see',
      'strength:see',
      'strength:change',
    ]);
  });

  it('gives the default grants when no scope is asked', () => {
    expect(parseScopes(null)).toEqual(DEFAULT_GRANTS);
    expect(parseScopes(undefined)).toEqual(DEFAULT_GRANTS);
    expect(parseScopes('')).toEqual(DEFAULT_GRANTS);
    expect(parseScopes('  ')).toEqual(DEFAULT_GRANTS);
  });

  it('narrows to the categories asked; change implies see', () => {
    expect(parseScopes('plan:change runs:see')).toEqual({
      plan: 'change',
      runs: 'see',
      fitness: 'none',
      profile: 'none',
      strength: 'none',
    });
    expect(parseScopes('strength:see  strength:change plan:see')).toEqual({
      plan: 'see',
      runs: 'none',
      fitness: 'none',
      profile: 'none',
      strength: 'change',
    });
  });

  it('refuses an unknown scope', () => {
    expect(parseScopes('plan:see runs:change')).toBeUndefined();
    expect(parseScopes('offline_access')).toBeUndefined();
  });

  it('writes grants as one scope per category at its access', () => {
    expect(grantedScope(DEFAULT_GRANTS)).toBe(
      'plan:change runs:see fitness:see profile:see strength:change',
    );
    expect(
      grantedScope({
        plan: 'see',
        runs: 'none',
        fitness: 'none',
        profile: 'none',
        strength: 'none',
      }),
    ).toBe('plan:see');
  });
});

describe('redirectAllowed', () => {
  const client = (redirectUris: string[]): Client => ({
    id: 'c',
    name: 'C',
    redirectUris,
    firstParty: false,
  });

  it('matches an https address exactly', () => {
    const c = client(['https://a.example/cb']);
    expect(redirectAllowed(c, 'https://a.example/cb')).toBe(true);
    expect(redirectAllowed(c, 'https://a.example/cb/')).toBe(false);
    expect(redirectAllowed(c, 'https://a.example/cb?x=1')).toBe(false);
    expect(redirectAllowed(c, 'https://a.example:444/cb')).toBe(false);
    expect(redirectAllowed(c, 'https://b.example/cb')).toBe(false);
  });

  it('lets a loopback address use any port', () => {
    const c = client(['http://127.0.0.1/callback', 'http://localhost:3000/cb', 'http://[::1]/cb']);
    expect(redirectAllowed(c, 'http://127.0.0.1:53682/callback')).toBe(true);
    expect(redirectAllowed(c, 'http://127.0.0.1/callback')).toBe(true);
    expect(redirectAllowed(c, 'http://localhost:9999/cb')).toBe(true);
    expect(redirectAllowed(c, 'http://[::1]:8080/cb')).toBe(true);
    expect(redirectAllowed(c, 'http://127.0.0.1:53682/other')).toBe(false);
    expect(redirectAllowed(c, 'http://localhost:9999/callback')).toBe(false);
    expect(redirectAllowed(c, 'https://127.0.0.1:53682/callback')).toBe(false);
    expect(redirectAllowed(c, 'http://127.0.0.1.evil.example:53682/callback')).toBe(false);
  });
});

describe('findClient', () => {
  let dir: string;
  let db: Database;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'plansays-clients-'));
    db = openDatabase(join(dir, 'plansays.db'));
  });

  afterEach(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const fetchOnce = (doc: unknown) => vi.fn<FetchDocument>(() => Promise.resolve(doc));

  it('forgets the oldest unused client to keep a new document over 1000', async () => {
    addClients(db, 1, minutesLater(-1), 'oldest');
    addClients(db, 999, START);
    const refused = vi.fn<FetchDocument>(() => Promise.reject(new FetchRefusedError('down')));
    await expect(findClient(db, DOC_URL, START, refused)).resolves.toBeUndefined();
    expect(count(db, 'oauth_clients')).toBe(1000);
    await expect(findClient(db, DOC_URL, START, fetchOnce(DOC))).resolves.toMatchObject({
      name: 'Example Assistant',
    });
    expect(count(db, 'oauth_clients')).toBe(1000);
    expect(count(db, 'oauth_clients', "id = 'oldest-0'")).toBe(0);
  });

  it('does not keep a registered client longer for being looked up', async () => {
    addClients(db, 1, START);
    await findClient(db, 'old-0', minutesLater(10 * DAY_MINUTES));
    const row = db.prepare('SELECT last_used_at FROM oauth_clients').get();
    expect(row).toEqual({ last_used_at: null });
  });

  it('knows the app as the first-party client', async () => {
    await expect(findClient(db, 'plansays-app', START)).resolves.toEqual({
      id: 'plansays-app',
      name: 'Plan Says Run app',
      redirectUris: ['run.plansays.app://connected'],
      firstParty: true,
    });
  });

  it('knows nobody else without a registration', async () => {
    const fetch = fetchOnce(DOC);
    await expect(findClient(db, 'someone', START, fetch)).resolves.toBeUndefined();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('fetches an https client id and uses its client_name', async () => {
    const fetch = fetchOnce(DOC);
    await expect(findClient(db, DOC_URL, START, fetch)).resolves.toEqual({
      id: DOC_URL,
      name: 'Example Assistant',
      redirectUris: ['https://assistant.example.com/callback'],
      firstParty: false,
    });
    expect(fetch).toHaveBeenCalledWith(DOC_URL);
  });

  it('refuses a document whose client_id differs from the url', async () => {
    for (const clientId of [
      'https://assistant.example.com/oauth/other.json',
      `${DOC_URL}/`,
      DOC_URL.toUpperCase(),
    ]) {
      const fetch = fetchOnce({ ...DOC, client_id: clientId });
      await expect(findClient(db, DOC_URL, START, fetch)).resolves.toBeUndefined();
    }
    expect(count(db, 'oauth_clients')).toBe(0);
  });

  it('caches it for an hour', async () => {
    const fetch = fetchOnce(DOC);
    await findClient(db, DOC_URL, START, fetch);
    await findClient(db, DOC_URL, minutesLater(59), fetch);
    expect(fetch).toHaveBeenCalledTimes(1);
    fetch.mockResolvedValue({ ...DOC, client_name: 'Renamed' });
    await expect(findClient(db, DOC_URL, minutesLater(61), fetch)).resolves.toHaveProperty(
      'name',
      'Renamed',
    );
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(count(db, 'oauth_clients')).toBe(1);
  });

  it('forgets a document that can no longer be fetched once the hour is over', async () => {
    const fetch = fetchOnce(DOC);
    await findClient(db, DOC_URL, START, fetch);
    fetch.mockRejectedValue(new FetchRefusedError('The client metadata answered 404'));
    await expect(findClient(db, DOC_URL, minutesLater(61), fetch)).resolves.toBeUndefined();
  });

  it('cleans the client name of controls and caps its length', async () => {
    const fetch = fetchOnce({ ...DOC, client_name: ` Evil\u202e\u0007 ${'x'.repeat(200)} ` });
    const client = await findClient(db, DOC_URL, START, fetch);
    expect(client?.name).toBe(`Evil ${'x'.repeat(95)}`);
  });

  it.each([
    ['no name', { ...DOC, client_name: undefined }],
    ['a blank name', { ...DOC, client_name: ' \u0007 ' }],
    ['a name that is not text', { ...DOC, client_name: 7 }],
    ['no redirect addresses', { ...DOC, redirect_uris: [] }],
    ['redirect addresses that are not a list', { ...DOC, redirect_uris: 'https://a.example/cb' }],
    ['a plain-http redirect', { ...DOC, redirect_uris: ['http://assistant.example.com/cb'] }],
    ['a redirect with a fragment', { ...DOC, redirect_uris: ['https://a.example/cb#x'] }],
    ['a client secret method', { ...DOC, token_endpoint_auth_method: 'client_secret_basic' }],
    ['a document that is not an object', ['https://a.example/cb']],
  ])('refuses a document with %s', async (_what, doc) => {
    await expect(findClient(db, DOC_URL, START, fetchOnce(doc))).resolves.toBeUndefined();
  });

  it('accepts a document that names the "none" auth method', async () => {
    const fetch = fetchOnce({ ...DOC, token_endpoint_auth_method: 'none' });
    await expect(findClient(db, DOC_URL, START, fetch)).resolves.toBeDefined();
  });

  it.each([
    'https://assistant.example.com/',
    'https://assistant.example.com',
    'https://assistant.example.com/client.json#x',
    'https://user@assistant.example.com/client.json',
    'https://assistant.example.com/a/../client.json',
  ])('does not fetch the client id %s', async (clientId) => {
    const fetch = fetchOnce({ ...DOC, client_id: clientId });
    await expect(findClient(db, clientId, START, fetch)).resolves.toBeUndefined();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('lets other errors through', async () => {
    const fetch = vi.fn(() => Promise.reject(new TypeError('bug')));
    await expect(findClient(db, DOC_URL, START, fetch)).rejects.toThrow(TypeError);
  });
});

describe('dynamic client registration', () => {
  let server: TestServer;

  beforeEach(async () => {
    server = await startTestServer({ now: START });
  });

  afterEach(async () => {
    await server.close();
  });

  const register = (body: unknown, headers: Record<string, string> = {}) =>
    fetch(`${server.url}/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });

  it('registers a public client and returns its id', async () => {
    const res = await register({
      client_name: 'Claude',
      redirect_uris: ['https://claude.ai/api/mcp/auth_callback', 'http://localhost/callback'],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    });
    expect(res.status).toBe(201);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const answer = (await res.json()) as Record<string, unknown>;
    expect(answer).toEqual({
      client_id: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
      client_id_issued_at: START.getTime() / 1000,
      client_name: 'Claude',
      redirect_uris: ['https://claude.ai/api/mcp/auth_callback', 'http://localhost/callback'],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    });
    const client = await findClient(server.db, answer['client_id'] as string, START);
    expect(client).toEqual({
      id: answer['client_id'],
      name: 'Claude',
      redirectUris: ['https://claude.ai/api/mcp/auth_callback', 'http://localhost/callback'],
      firstParty: false,
    });
  });

  it('names a client that gives no name', async () => {
    const res = await register({ redirect_uris: ['https://a.example/cb'] });
    expect(res.status).toBe(201);
    expect(await res.json()).toHaveProperty('client_name', 'Unnamed assistant');
  });

  it.each([
    [[]],
    [undefined],
    ['https://a.example/cb'],
    [['http://a.example/cb']],
    [['https://a.example/cb#frag']],
    [['run.plansays.app://connected']],
    [['javascript:alert(1)']],
    [['https://user:pw@a.example/cb']],
    [[7]],
    [Array.from({ length: 11 }, (_, i) => `https://a.example/cb${i}`)],
  ])('refuses redirect uris that are not https or loopback: %j', async (uris) => {
    const res = await register({ client_name: 'X', redirect_uris: uris });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: 'invalid_redirect_uri',
      error_description: expect.any(String),
    });
    expect(count(server.db, 'oauth_clients')).toBe(0);
  });

  it.each([
    [{ token_endpoint_auth_method: 'client_secret_basic' }],
    [{ token_endpoint_auth_method: 'client_secret_post' }],
    [{ grant_types: ['client_credentials'] }],
    [{ grant_types: 'authorization_code' }],
    [{ response_types: ['token'] }],
    [{ client_name: 42 }],
  ])('refuses client secrets / other auth methods: %j', async (fields) => {
    const res = await register({ redirect_uris: ['https://a.example/cb'], ...fields });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: 'invalid_client_metadata',
      error_description: expect.any(String),
    });
    expect(count(server.db, 'oauth_clients')).toBe(0);
  });

  it('refuses a body that is not a JSON object', async () => {
    for (const body of ['[1]', 'null', '{"redirect_uris":']) {
      const res = await fetch(`${server.url}/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
      });
      expect(res.status).toBe(400);
      expect(await res.json()).toHaveProperty('error', 'invalid_client_metadata');
    }
  });

  it('refuses a body over 16 KiB', async () => {
    const res = await register({
      redirect_uris: ['https://a.example/cb'],
      client_name: 'x'.repeat(17 * 1024),
    });
    expect(res.status).toBe(413);
  });

  it('cleans the client name', async () => {
    const res = await register({
      redirect_uris: ['https://a.example/cb'],
      client_name: `\u0000Bad\u202e ${'n'.repeat(150)}`,
    });
    expect(((await res.json()) as { client_name: string }).client_name).toBe(
      `Bad ${'n'.repeat(96)}`,
    );
  });

  const ids = () =>
    (server.db.prepare('SELECT id FROM oauth_clients').all() as { id: string }[]).map((r) => r.id);
  const registerOne = async () =>
    expect((await register({ redirect_uris: ['https://a.example/cb'] })).status).toBe(201);

  it('forgets a registered client 30 days after its last use unless a connected assistant uses it', async () => {
    addClients(server.db, 4, START);
    connectWith(server.db, 'old-0', START);
    connectWith(server.db, 'old-1', START);
    server.db
      .prepare(
        "UPDATE devices SET revoked_at = ? WHERE id = (SELECT device_id FROM assistants WHERE client_id = 'old-1')",
      )
      .run(START.toISOString());
    // A connection made at day 10 and since disconnected: its use keeps the client 30 days more.
    connectWith(server.db, 'old-2', minutesLater(10 * DAY_MINUTES));
    server.db
      .prepare(
        "UPDATE devices SET revoked_at = ? WHERE id = (SELECT device_id FROM assistants WHERE client_id = 'old-2')",
      )
      .run(minutesLater(10 * DAY_MINUTES).toISOString());
    await findClient(server.db, 'old-3', minutesLater(10 * DAY_MINUTES));
    server.clock.set(minutesLater(30 * DAY_MINUTES - 1));
    await registerOne();
    expect(ids()).toEqual(expect.arrayContaining(['old-0', 'old-1', 'old-2', 'old-3']));
    server.clock.set(minutesLater(30 * DAY_MINUTES));
    await registerOne();
    expect(ids()).toEqual(expect.arrayContaining(['old-0', 'old-2']));
    expect(ids()).not.toContain('old-1');
    expect(ids()).not.toContain('old-3');
    server.clock.set(minutesLater(40 * DAY_MINUTES));
    await registerOne();
    expect(ids()).toContain('old-0');
    expect(ids()).not.toContain('old-2');
  });

  it('forgets a fetched client document a day old unless a connected assistant uses it', async () => {
    server.db
      .prepare(
        `INSERT INTO oauth_clients (id, name, redirect_uris, kind, fetched_at, created_at)
         VALUES (?, 'Doc', '["https://a.example/cb"]', 'metadata', ?, ?)`,
      )
      .run(DOC_URL, START.toISOString(), START.toISOString());
    server.clock.set(minutesLater(DAY_MINUTES - 1));
    await registerOne();
    expect(ids()).toContain(DOC_URL);
    server.clock.set(minutesLater(DAY_MINUTES));
    await registerOne();
    expect(ids()).not.toContain(DOC_URL);
  });

  it('forgets the oldest unused client to register one over 1000, never a connected one', async () => {
    addClients(server.db, 5, minutesLater(-2), 'used');
    for (let i = 0; i < 5; i++) connectWith(server.db, `used-${i}`, minutesLater(-2));
    addClients(server.db, 1, minutesLater(-1), 'oldest');
    addClients(server.db, 999, START);
    for (let i = 0; i < 2; i++) {
      expect((await register({ redirect_uris: ['https://a.example/cb'] })).status).toBe(201);
      expect(count(server.db, 'oauth_clients')).toBe(1005);
    }
    expect(ids()).not.toContain('oldest-0');
    expect(count(server.db, 'oauth_clients', "id LIKE 'used-%'")).toBe(5);
  });

  it('rate limits registrations per address', async () => {
    const limited = await startTestServer({ now: START, trustProxy: true });
    try {
      const from = (address: string) =>
        fetch(`${limited.url}/register`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': address },
          body: JSON.stringify({ redirect_uris: ['https://a.example/cb'] }),
        });
      for (let i = 0; i < 60; i++) expect((await from('203.0.113.1')).status).toBe(201);
      const refused = await from('203.0.113.1');
      expect(refused.status).toBe(429);
      expect(await refused.json()).toHaveProperty('error', 'too_many_requests');
      expect((await from('203.0.113.2')).status).toBe(201);
      limited.clock.set(minutesLater(60));
      expect((await from('203.0.113.1')).status).toBe(201);
      expect(count(limited.db, 'oauth_clients')).toBe(62);
    } finally {
      await limited.close();
    }
  });

  it('rate limits registrations per IPv6 /64', async () => {
    const limited = await startTestServer({ now: START, trustProxy: true });
    try {
      const from = (address: string) =>
        fetch(`${limited.url}/register`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': address },
          body: JSON.stringify({ redirect_uris: ['https://a.example/cb'] }),
        });
      for (let i = 0; i < 60; i++) expect((await from(`2001:db8:1:2::${i}`)).status).toBe(201);
      expect((await from('2001:db8:1:2:ffff:ffff:ffff:ffff')).status).toBe(429);
      expect((await from('2001:db8:1:3::1')).status).toBe(201);
    } finally {
      await limited.close();
    }
  });
});
