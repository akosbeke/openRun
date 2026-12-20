import {
  ADMIN,
  Browser,
  CLIENT,
  apiGet,
  authorizePath,
  connectDevice,
  count,
  pkcePair,
  postToken,
  pressConnect,
  setUpAdmin,
  signUpRunner,
  startTestServer,
  tokenFields,
  type TestServer,
} from './test-helpers.js';

const START = new Date('2026-12-20T08:00:00Z');
const RUNNER = { name: 'Runner', password: 'runner password' };
const secondsLater = (s: number) => new Date(START.getTime() + s * 1000);

let server: TestServer;
let admin: Browser;
let runner: Browser;

beforeEach(async () => {
  server = await startTestServer({ now: START });
  admin = await setUpAdmin(server);
  runner = await signUpRunner(server, admin, RUNNER);
});

afterEach(async () => {
  await server.close();
});

async function codeFor(browser: Browser, challenge: string, state = 'state-1') {
  const back = await pressConnect(browser, authorizePath(challenge, { state }));
  return back.searchParams.get('code') ?? '';
}

describe('the authorise page', () => {
  it('names the client and the device, escaped, and asks to connect', async () => {
    const { challenge } = pkcePair();
    const res = await runner.get(
      authorizePath(challenge, { device_name: '<b>Ann’s "iPhone"</b>' }),
    );
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain('openRun app');
    expect(text).toContain('&lt;b&gt;Ann’s &quot;iPhone&quot;&lt;/b&gt;');
    expect(text).not.toContain('<b>Ann');
    expect(text).toContain('Connect');
    expect(text).toContain('Only connect if you just started connecting from the openRun app.');
  });

  it('lets the Connect form go to the app’s address', async () => {
    const res = await runner.get(authorizePath(pkcePair().challenge));
    expect(res.headers.get('content-security-policy')).toContain("form-action 'self' openrun:");
  });

  it('sends a signed-out visitor through sign-in and back', async () => {
    const browser = new Browser(server);
    const path = authorizePath(pkcePair().challenge);
    const first = await browser.get(path);
    expect(first.status).toBe(303);
    const signIn = first.headers.get('location') ?? '';
    expect(signIn).toBe(`/signin?next=${encodeURIComponent(path)}`);
    await browser.get(signIn);
    const res = await browser.post('/signin', {
      next: new URL(signIn, server.url).searchParams.get('next') ?? '',
      ...RUNNER,
    });
    expect(res.headers.get('location')).toBe(path);
    expect((await browser.get(path)).status).toBe(200);
  });

  it.each([
    ['another client', { client_id: 'other-app' }],
    ['no client', { client_id: null }],
    ['another redirect address', { redirect_uri: 'https://evil.example/cb' }],
    ['a longer redirect address', { redirect_uri: 'openrun://connected/x' }],
    ['no redirect address', { redirect_uri: null }],
    ['the plain method', { code_challenge_method: 'plain' }],
    ['no method', { code_challenge_method: null }],
    ['a short challenge', { code_challenge: 'abc' }],
    ['a challenge with padding', { code_challenge: `${'A'.repeat(42)}=` }],
    ['no state', { state: null }],
    ['an empty state', { state: '' }],
    ['a state with a line break', { state: 'a\r\nb' }],
    ['a long state', { state: 'x'.repeat(513) }],
    ['a state outside ASCII', { state: 'café' }],
    ['a state with a space', { state: 'a b' }],
    ['a device name with a direction override', { device_name: 'iPhone\u202Eevil' }],
    ['no device name', { device_name: null }],
    ['a blank device name', { device_name: '   ' }],
    ['a long device name', { device_name: 'x'.repeat(65) }],
    ['a device name with a control character', { device_name: 'a\u0007b' }],
    ['another response type', { response_type: 'token' }],
  ])('refuses %s with an error page and no redirect', async (_, fields) => {
    for (const browser of [runner, new Browser(server)]) {
      const res = await browser.get(authorizePath(pkcePair().challenge, fields));
      expect(res.status).toBe(400);
      expect(res.headers.get('location')).toBeNull();
      expect(res.headers.get('content-type')).toMatch(/^text\/html/);
    }
  });

  it('refuses a parameter given twice', async () => {
    const path = `${authorizePath(pkcePair().challenge)}&client_id=openrun-app`;
    const res = await runner.get(path);
    expect(res.status).toBe(400);
    expect(res.headers.get('location')).toBeNull();
  });

  it('accepts response_type=code', async () => {
    const res = await runner.get(authorizePath(pkcePair().challenge, { response_type: 'code' }));
    expect(res.status).toBe(200);
  });
});

describe('the Connect button', () => {
  it('redirects to the app with a code and the state echoed exactly', async () => {
    const state = 'a&b=c/?#%2B+~"<>';
    const back = await pressConnect(runner, authorizePath(pkcePair().challenge, { state }));
    expect(`${back.protocol}//${back.host}${back.pathname}`).toBe('openrun://connected');
    expect(back.searchParams.get('code')).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(back.searchParams.get('state')).toBe(state);
    expect([...back.searchParams.keys()].sort()).toEqual(['code', 'state']);
  });

  it('stores the code only as its hash, bound to the account and the request', async () => {
    const { challenge } = pkcePair();
    const code = await codeFor(runner, challenge);
    const row = server.db.prepare('SELECT * FROM auth_codes').get() as Record<string, unknown>;
    expect(JSON.stringify(row)).not.toContain(code);
    expect(row).toMatchObject({
      client_id: CLIENT.client_id,
      redirect_uri: CLIENT.redirect_uri,
      code_challenge: challenge,
      device_name: 'iPhone',
      expires_at: secondsLater(60).toISOString(),
      used_at: null,
    });
  });

  it('clears used and expired codes when it issues a new one', async () => {
    await codeFor(runner, pkcePair().challenge);
    server.clock.set(secondsLater(30));
    await codeFor(runner, pkcePair().challenge);
    server.clock.set(secondsLater(61));
    await codeFor(runner, pkcePair().challenge);
    const rows = server.db.prepare('SELECT created_at FROM auth_codes ORDER BY created_at').all();
    expect(rows).toEqual([
      { created_at: secondsLater(30).toISOString() },
      { created_at: secondsLater(61).toISOString() },
    ]);
  });

  it('clears a used code when it issues a new one', async () => {
    const { verifier, challenge } = pkcePair();
    const code = await codeFor(runner, challenge);
    expect((await postToken(server, tokenFields(code, verifier))).status).toBe(200);
    await codeFor(runner, pkcePair().challenge);
    expect(count(server.db, 'auth_codes', 'used_at IS NOT NULL')).toBe(0);
    expect(count(server.db, 'auth_codes')).toBe(1);
  });

  it('refuses a post from another site or without the form token', async () => {
    const path = authorizePath(pkcePair().challenge);
    await runner.get(path);
    const fields = Object.fromEntries(new URL(path, server.url).searchParams);
    const foreign = await runner.post('/authorize', fields, { origin: 'https://evil.example' });
    expect(foreign.status).toBe(403);
    await runner.get(path);
    const noToken = await runner.post('/authorize', fields, { noToken: true });
    expect(noToken.status).toBe(403);
    expect(count(server.db, 'auth_codes')).toBe(0);
  });

  it('checks the posted fields again and never redirects elsewhere', async () => {
    const path = authorizePath(pkcePair().challenge);
    await runner.get(path);
    const fields = Object.fromEntries(new URL(path, server.url).searchParams);
    const res = await runner.post('/authorize', {
      ...fields,
      redirect_uri: 'https://evil.example/cb',
    });
    expect(res.status).toBe(400);
    expect(res.headers.get('location')).toBeNull();
    await runner.get(path);
    const plain = await runner.post('/authorize', { ...fields, code_challenge_method: 'plain' });
    expect(plain.status).toBe(400);
    expect(count(server.db, 'auth_codes')).toBe(0);
  });

  it('sends a signed-out post to sign-in without a code', async () => {
    const path = authorizePath(pkcePair().challenge);
    const fields = Object.fromEntries(new URL(path, server.url).searchParams);
    const res = await new Browser(server).post('/authorize', fields);
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('/signin');
    expect(count(server.db, 'auth_codes')).toBe(0);
  });
});

describe('the token endpoint', () => {
  it('returns a device key that the API accepts', async () => {
    const { verifier, challenge } = pkcePair();
    const code = await codeFor(runner, challenge);
    const res = await postToken(server, tokenFields(code, verifier));
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('content-type')).toMatch(/^application\/json/);
    const answer = (await res.json()) as { access_token: string; token_type: string };
    expect(Object.keys(answer).sort()).toEqual(['access_token', 'token_type']);
    expect(answer.token_type).toBe('Bearer');
    expect(answer.access_token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const status = await apiGet(server, '/api/status', answer.access_token);
    expect(status.status).toBe(200);
    expect(await status.json()).toMatchObject({ server: '0.1.0' });
  });

  it('stores the key only as its hash, with the device name and client', async () => {
    const key = await connectDevice(server, { ...RUNNER, deviceName: 'Ann’s iPhone' });
    const rows = server.db.prepare('SELECT * FROM devices').all();
    expect(JSON.stringify(rows)).not.toContain(key);
    expect(rows).toEqual([
      expect.objectContaining({ name: 'Ann’s iPhone', client: 'openrun-app', revoked_at: null }),
    ]);
  });

  it('refuses a wrong verifier and burns the code', async () => {
    const { verifier, challenge } = pkcePair();
    const code = await codeFor(runner, challenge);
    const wrong = await postToken(server, tokenFields(code, pkcePair().verifier));
    expect(wrong.status).toBe(400);
    expect(await wrong.json()).toEqual({ error: 'invalid_grant' });
    const right = await postToken(server, tokenFields(code, verifier));
    expect(await right.json()).toEqual({ error: 'invalid_grant' });
    expect(count(server.db, 'devices')).toBe(0);
  });

  it('refuses a code used twice', async () => {
    const { verifier, challenge } = pkcePair();
    const code = await codeFor(runner, challenge);
    expect((await postToken(server, tokenFields(code, verifier))).status).toBe(200);
    const again = await postToken(server, tokenFields(code, verifier));
    expect(again.status).toBe(400);
    expect(await again.json()).toEqual({ error: 'invalid_grant' });
    expect(count(server.db, 'devices')).toBe(1);
  });

  it('gives one key to two posts of the same code at once', async () => {
    const { verifier, challenge } = pkcePair();
    const code = await codeFor(runner, challenge);
    const answers = await Promise.all(
      Array.from({ length: 5 }, () => postToken(server, tokenFields(code, verifier))),
    );
    expect(answers.map((r) => r.status).sort()).toEqual([200, 400, 400, 400, 400]);
    expect(count(server.db, 'devices')).toBe(1);
  });

  it('accepts a code at 59 seconds and refuses one older than 60', async () => {
    const fresh = pkcePair();
    const freshCode = await codeFor(runner, fresh.challenge);
    server.clock.set(secondsLater(59));
    expect((await postToken(server, tokenFields(freshCode, fresh.verifier))).status).toBe(200);
    server.clock.set(START);
    const old = pkcePair();
    const oldCode = await codeFor(runner, old.challenge);
    server.clock.set(secondsLater(61));
    const res = await postToken(server, tokenFields(oldCode, old.verifier));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'invalid_grant' });
    expect(count(server.db, 'devices')).toBe(1);
  });

  it.each([
    ['another client', { client_id: 'other-app' }],
    ['another redirect address', { redirect_uri: 'openrun://other' }],
    ['an unknown code', { code: 'A'.repeat(43) }],
    ['a short verifier', { code_verifier: 'A'.repeat(42) }],
    ['a long verifier', { code_verifier: 'A'.repeat(129) }],
    ['a verifier with other characters', { code_verifier: `${'A'.repeat(42)}+` }],
  ])('refuses %s with invalid_grant', async (_, fields) => {
    const { verifier, challenge } = pkcePair();
    const code = await codeFor(runner, challenge);
    const res = await postToken(server, { ...tokenFields(code, verifier), ...fields });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'invalid_grant' });
    expect(count(server.db, 'devices')).toBe(0);
  });

  it('refuses the code of a disabled account', async () => {
    const { verifier, challenge } = pkcePair();
    const code = await codeFor(runner, challenge);
    server.db.prepare('UPDATE accounts SET disabled = 1 WHERE name = ?').run(RUNNER.name);
    const res = await postToken(server, tokenFields(code, verifier));
    expect(await res.json()).toEqual({ error: 'invalid_grant' });
    expect(count(server.db, 'devices')).toBe(0);
  });

  it('refuses another grant type', async () => {
    const res = await postToken(server, { ...tokenFields('x', 'y'), grant_type: 'password' });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'unsupported_grant_type' });
  });

  it.each(['grant_type', 'code', 'code_verifier', 'client_id', 'redirect_uri'])(
    'refuses a request without %s as invalid',
    async (field) => {
      const fields = Object.entries(tokenFields('A'.repeat(43), 'B'.repeat(43)));
      const res = await postToken(server, Object.fromEntries(fields.filter(([k]) => k !== field)));
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'invalid_request' });
    },
  );

  it('refuses a field given twice as invalid', async () => {
    const body = `${new URLSearchParams(tokenFields('A'.repeat(43), 'B'.repeat(43)))}&code=x`;
    const res = await fetch(`${server.url}/api/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'invalid_request' });
  });

  it('refuses a JSON body', async () => {
    const res = await fetch(`${server.url}/api/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(tokenFields('A'.repeat(43), 'B'.repeat(43))),
    });
    expect(res.status).toBe(415);
  });

  it('answers an oversized body with 413', async () => {
    const res = await fetch(`${server.url}/api/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `code=${'A'.repeat(9 * 1024 * 1024)}`,
    });
    expect(res.status).toBe(413);
  });

  it('refuses the 6th try after 5 failed grants in 15 minutes, then allows it again', async () => {
    for (let i = 0; i < 5; i++) {
      const res = await postToken(server, tokenFields('A'.repeat(43), 'B'.repeat(43)));
      expect(res.status).toBe(400);
    }
    const { verifier, challenge } = pkcePair();
    const code = await codeFor(runner, challenge);
    const refused = await postToken(server, tokenFields(code, verifier));
    expect(refused.status).toBe(429);
    expect(await refused.json()).toEqual({ error: 'too_many_requests' });
    server.clock.set(new Date(START.getTime() + 15 * 60_000));
    const later = pkcePair();
    const laterCode = await codeFor(runner, later.challenge);
    expect((await postToken(server, tokenFields(laterCode, later.verifier))).status).toBe(200);
  });

  it('does not count a malformed request toward the limit', async () => {
    for (let i = 0; i < 6; i++) {
      await postToken(server, { grant_type: 'authorization_code' });
    }
    const { verifier, challenge } = pkcePair();
    const code = await codeFor(runner, challenge);
    expect((await postToken(server, tokenFields(code, verifier))).status).toBe(200);
  });

  it('never logs a code, verifier, key or state', async () => {
    const { verifier, challenge } = pkcePair();
    const state = 'secret-state-value';
    const code = await codeFor(runner, challenge, state);
    const res = await postToken(server, tokenFields(code, verifier));
    const { access_token: key } = (await res.json()) as { access_token: string };
    await apiGet(server, '/api/status', key);
    const logs = JSON.stringify(server.logs);
    for (const secret of [code, verifier, key, state, challenge]) {
      expect(logs).not.toContain(secret);
    }
    expect(server.logs.at(-1)).toMatchObject({ path: '/api/status', status: 200 });
  });
});

describe('the device key', () => {
  let key: string;
  let runnerId: number;

  beforeEach(async () => {
    key = await connectDevice(server, { ...RUNNER, deviceName: 'iPhone' });
    runnerId = (
      server.db.prepare('SELECT id FROM accounts WHERE name = ?').get(RUNNER.name) as {
        id: number;
      }
    ).id;
  });

  it('is refused without a key or with a wrong one', async () => {
    for (const res of [
      await apiGet(server, '/api/status'),
      await apiGet(server, '/api/status', 'A'.repeat(43)),
      await fetch(`${server.url}/api/status`, { headers: { Authorization: `Basic ${key}` } }),
    ]) {
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ status: 'unauthorized' });
      expect(res.headers.get('www-authenticate')).toBe('Bearer');
    }
  });

  it('stops working once the runner disconnects the device on the account page', async () => {
    expect((await apiGet(server, '/api/status', key)).status).toBe(200);
    const page = await runner.get('/account');
    const action = /action="(\/account\/devices\/\d+\/revoke)"/.exec(await page.text())?.[1];
    expect((await runner.post(action ?? '')).status).toBe(303);
    expect((await apiGet(server, '/api/status', key)).status).toBe(401);
  });

  it('stops working when the admin disables the account', async () => {
    await admin.get('/admin');
    expect((await admin.post(`/admin/accounts/${runnerId}/disable`)).status).toBe(303);
    expect((await apiGet(server, '/api/status', key)).status).toBe(401);
  });

  it('stops working when the account is deleted', async () => {
    await admin.get('/admin');
    expect((await admin.post(`/admin/accounts/${runnerId}/delete`)).status).toBe(303);
    expect((await apiGet(server, '/api/status', key)).status).toBe(401);
  });

  it('records its last use at most once a minute', async () => {
    const lastUsed = () =>
      (server.db.prepare('SELECT last_used_at FROM devices').get() as { last_used_at: string })
        .last_used_at;
    await apiGet(server, '/api/status', key);
    expect(lastUsed()).toBe(START.toISOString());
    server.clock.set(secondsLater(59));
    await apiGet(server, '/api/status', key);
    expect(lastUsed()).toBe(START.toISOString());
    server.clock.set(secondsLater(60));
    await apiGet(server, '/api/status', key);
    expect(lastUsed()).toBe(secondsLater(60).toISOString());
  });

  it('logs the account a key belongs to', async () => {
    await apiGet(server, '/api/status', key);
    expect(server.logs.at(-1)).toMatchObject({ path: '/api/status', account: runnerId });
  });

  it('works for the admin too', async () => {
    const adminKey = await connectDevice(server, { ...ADMIN, deviceName: 'Mac' });
    expect((await apiGet(server, '/api/status', adminKey)).status).toBe(200);
  });
});
