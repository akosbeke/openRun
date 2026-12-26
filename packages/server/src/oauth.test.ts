import {
  ADMIN,
  Browser,
  CLIENT,
  apiGet,
  authorizePath,
  connectAssistant,
  connectDevice,
  consentFields,
  consentRows,
  count,
  pkcePair,
  postToken,
  pressConnect,
  pressConsent,
  setUpAdmin,
  signUpRunner,
  startTestServer,
  tokenFields,
  type AssistantTokens,
  type TestServer,
} from './test-helpers.js';
import { DEFAULT_GRANTS } from '@plansays/coach';
import { createAssistant } from './assistants.js';
import { FetchRefusedError } from './safeFetch.js';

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

/** Assistants connected straight in the database to the runner's account. */
function seedAssistants(n: number) {
  const { id } = server.db.prepare('SELECT id FROM accounts WHERE name = ?').get(RUNNER.name) as {
    id: number;
  };
  server.db.transaction(() => {
    for (let i = 0; i < n; i++) {
      createAssistant(
        server.db,
        {
          accountId: id,
          clientId: 'seeded',
          name: `Seeded ${i}`,
          grants: DEFAULT_GRANTS,
          resource: 'r',
        },
        START,
      );
    }
  });
}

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
    expect(text).toContain('Plan Says Run app');
    expect(text).toContain('&lt;b&gt;Ann’s &quot;iPhone&quot;&lt;/b&gt;');
    expect(text).not.toContain('<b>Ann');
    expect(text).toContain('Connect');
    expect(text).toContain(
      'Only connect if you just started connecting from the Plan Says Run app.',
    );
  });

  it('lets the Connect form go to the app’s address', async () => {
    const res = await runner.get(authorizePath(pkcePair().challenge));
    expect(res.headers.get('content-security-policy')).toContain(
      "form-action 'self' run.plansays.app:",
    );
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
    ['a longer redirect address', { redirect_uri: 'run.plansays.app://connected/x' }],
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
    const path = `${authorizePath(pkcePair().challenge)}&client_id=plansays-app`;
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
    expect(`${back.protocol}//${back.host}${back.pathname}`).toBe('run.plansays.app://connected');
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
    expect(await status.json()).toMatchObject({ server: '0.6.0' });
  });

  it('stores the key only as its hash, with the device name and client', async () => {
    const key = await connectDevice(server, { ...RUNNER, deviceName: 'Ann’s iPhone' });
    const rows = server.db.prepare('SELECT * FROM devices').all();
    expect(JSON.stringify(rows)).not.toContain(key);
    expect(rows).toEqual([
      expect.objectContaining({ name: 'Ann’s iPhone', client: 'plansays-app', revoked_at: null }),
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
    ['another redirect address', { redirect_uri: 'run.plansays.app://other' }],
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

const CALLBACK = 'https://assistant.example/callback';

async function registerClient(name: string, redirectUris = [CALLBACK]): Promise<string> {
  const res = await fetch(`${server.url}/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_name: name, redirect_uris: redirectUris }),
  });
  if (res.status !== 201) throw new Error(`Register answered ${res.status}`);
  return ((await res.json()) as { client_id: string }).client_id;
}

/** An assistant's `/authorize` address, with any field replaced or left out (`null`). */
const assistantPath = (
  clientId: string,
  challenge: string,
  fields: Record<string, string | null> = {},
) =>
  authorizePath(challenge, {
    client_id: clientId,
    redirect_uri: CALLBACK,
    device_name: null,
    resource: `${server.url}/mcp`,
    response_type: 'code',
    ...fields,
  });

const queryOf = (url: URL) => Object.fromEntries(url.searchParams);

describe('an assistant’s authorise page', () => {
  let clientId: string;

  beforeEach(async () => {
    clientId = await registerClient('Claude');
  });

  it('names the client as given by it and the redirect host', async () => {
    const id = await registerClient('<b>Plan Says Run app</b>', [
      'https://assistant.example:8443/cb',
    ]);
    const res = await runner.get(
      assistantPath(id, pkcePair().challenge, {
        redirect_uri: 'https://assistant.example:8443/cb',
      }),
    );
    expect(res.status).toBe(200);
    const text = (await res.text()).replace(/\s+/g, ' ');
    expect(text).toContain('<h1>Connect an assistant</h1>');
    expect(text).toContain(
      '“&lt;b&gt;Plan Says Run app&lt;/b&gt;” wants to read and change your training. The name comes from the assistant and isn’t checked.',
    );
    expect(text).not.toContain('<b>Plan Says Run');
    expect(text).toContain('After you connect, you go back to assistant.example:8443.');
    expect(text).toContain('What it may use');
    expect(text).not.toContain(
      'Only connect if you just started connecting from the Plan Says Run app.',
    );
    const plain = await runner.get(assistantPath(clientId, pkcePair().challenge));
    expect((await plain.text()).replace(/\s+/g, ' ')).toContain(
      'After you connect, you go back to assistant.example.',
    );
  });

  it('lets the form go to the redirect’s origin only', async () => {
    const res = await runner.get(assistantPath(clientId, pkcePair().challenge));
    expect(res.headers.get('content-security-policy')).toContain(
      "form-action 'self' https://assistant.example;",
    );
  });

  it('starts the category rows from the defaults without a scope', async () => {
    await runner.get(assistantPath(clientId, pkcePair().challenge));
    const rows = consentRows(runner.lastPage);
    expect(Object.keys(rows)).toEqual(['plan', 'runs', 'fitness', 'profile', 'strength']);
    expect(rows).toMatchObject({
      plan: { offered: ['none', 'see', 'change'], selected: 'change' },
      runs: { offered: ['none', 'see'], selected: 'see' },
      fitness: { offered: ['none', 'see'], selected: 'see' },
      profile: { offered: ['none', 'see'], selected: 'see' },
      strength: { offered: ['none', 'see', 'change'], selected: 'change' },
    });
    for (const label of ['Plan', 'Runs', 'Fitness', 'Profile', 'Strength']) {
      expect(runner.lastPage).toContain(`>${label}</label>`);
    }
    for (const choice of ['Nothing', 'See', 'See and change']) {
      expect(runner.lastPage).toContain(`>${choice}</option>`);
    }
  });

  it('starts the category rows from the requested scopes', async () => {
    await runner.get(
      assistantPath(clientId, pkcePair().challenge, { scope: 'plan:see runs:see strength:change' }),
    );
    const selected = Object.fromEntries(
      Object.entries(consentRows(runner.lastPage)).map(([c, row]) => [c, row.selected]),
    );
    expect(selected).toEqual({
      plan: 'see',
      runs: 'see',
      fitness: 'none',
      profile: 'none',
      strength: 'change',
    });
  });

  it('makes the runner’s choice the code’s grants', async () => {
    const { challenge } = pkcePair();
    const back = await pressConsent(runner, assistantPath(clientId, challenge), {
      runs: 'none',
      profile: 'none',
    });
    const row = server.db.prepare('SELECT * FROM auth_codes').get() as Record<string, unknown>;
    expect(row).toMatchObject({
      client_id: clientId,
      redirect_uri: CALLBACK,
      code_challenge: challenge,
      device_name: 'Claude',
      resource: `${server.url}/mcp`,
      expires_at: secondsLater(60).toISOString(),
    });
    expect(JSON.parse(row['grants'] as string)).toEqual({
      plan: 'change',
      runs: 'none',
      fitness: 'see',
      profile: 'none',
      strength: 'change',
    });
    expect(JSON.stringify(row)).not.toContain(back.searchParams.get('code'));
  });

  it('redirects with the code, the state and the issuer', async () => {
    const state = 'a&b=c/?#%2B+~"<>';
    const back = await pressConsent(
      runner,
      assistantPath(clientId, pkcePair().challenge, { state }),
    );
    expect(`${back.origin}${back.pathname}`).toBe(CALLBACK);
    expect(Object.keys(queryOf(back)).sort()).toEqual(['code', 'iss', 'state']);
    expect(back.searchParams.get('code')).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(back.searchParams.get('state')).toBe(state);
    expect(back.searchParams.get('iss')).toBe(server.url);
  });

  it('keeps the query the redirect address already has', async () => {
    const id = await registerClient('Claude', [`${CALLBACK}?tenant=1`]);
    const back = await pressConsent(
      runner,
      assistantPath(id, pkcePair().challenge, { redirect_uri: `${CALLBACK}?tenant=1` }),
    );
    expect(back.search).toMatch(/^\?tenant=1&code=/);
  });

  it('accepts a loopback redirect on another port', async () => {
    const id = await registerClient('CLI', ['http://127.0.0.1:1/callback']);
    const back = await pressConsent(
      runner,
      assistantPath(id, pkcePair().challenge, { redirect_uri: 'http://127.0.0.1:33418/callback' }),
    );
    expect(back.origin).toBe('http://127.0.0.1:33418');
  });

  it('allows granting nothing at all', async () => {
    const none = { plan: 'none', runs: 'none', fitness: 'none', profile: 'none', strength: 'none' };
    const back = await pressConsent(runner, assistantPath(clientId, pkcePair().challenge), none);
    expect(back.searchParams.has('code')).toBe(true);
    const row = server.db.prepare('SELECT grants FROM auth_codes').get() as { grants: string };
    expect(JSON.parse(row.grants)).toEqual(none);
  });

  it('refuses a 21st assistant on the account with a message and no code', async () => {
    seedAssistants(19);
    expect(
      (await pressConsent(runner, assistantPath(clientId, pkcePair().challenge))).searchParams.has(
        'code',
      ),
    ).toBe(true);
    seedAssistants(1);
    await runner.get(assistantPath(clientId, pkcePair().challenge));
    const res = await runner.post('/authorize', {
      ...consentFields(runner.lastPage),
      answer: 'connect',
    });
    expect(res.status).toBe(409);
    expect(res.headers.get('location')).toBeNull();
    expect(await res.text()).toContain(
      'You have 20 assistants connected. Disconnect one on your account page first.',
    );
    expect(count(server.db, 'auth_codes', 'used_at IS NULL')).toBe(1);
  });

  it('sends Cancel back as access_denied without a code', async () => {
    const back = await pressConsent(
      runner,
      assistantPath(clientId, pkcePair().challenge),
      {},
      'cancel',
    );
    expect(`${back.origin}${back.pathname}`).toBe(CALLBACK);
    expect(queryOf(back)).toEqual({ error: 'access_denied', state: 'state-1', iss: server.url });
    expect(count(server.db, 'auth_codes')).toBe(0);
  });

  it.each([
    ['an unknown scope', 'plan:see runs:change'],
    ['a scope given twice', null],
  ])('refuses %s with an error page and no redirect', async (_, scope) => {
    const path =
      scope === null
        ? `${assistantPath(clientId, pkcePair().challenge, { scope: 'plan:see' })}&scope=runs:see`
        : assistantPath(clientId, pkcePair().challenge, { scope });
    const res = await runner.get(path);
    expect(res.status).toBe(400);
    expect(res.headers.get('location')).toBeNull();
    expect(await res.text()).toContain('asks for access this server doesn’t offer');
    const stranger = await new Browser(server).get(path);
    expect(stranger.headers.get('location')).toMatch(/^\/signin\?next=/);
  });

  it.each([
    ['no resource', { resource: null }],
    ['another server’s resource', { resource: 'https://evil.example/mcp' }],
    ['the server itself as resource', { resource: 'SERVER' }],
    ['a resource with a trailing slash', { resource: 'SERVER/mcp/' }],
    ['an unknown client', { client_id: 'nobody' }],
    ['an unlisted redirect address', { redirect_uri: 'https://assistant.example/other' }],
    ['the app’s redirect address', { redirect_uri: 'run.plansays.app://connected' }],
    ['the plain method', { code_challenge_method: 'plain' }],
    ['no challenge', { code_challenge: null }],
    ['no state', { state: null }],
    ['another response type', { response_type: 'token' }],
  ] as [string, Record<string, string | null>][])(
    'refuses %s with an error page and no redirect',
    async (_, fields) => {
      const resource = fields['resource']?.replace('SERVER', server.url);
      const path = assistantPath(clientId, pkcePair().challenge, {
        ...fields,
        ...(resource !== undefined && { resource }),
      });
      for (const browser of [runner, new Browser(server)]) {
        const res = await browser.get(path);
        expect(res.status).toBe(400);
        expect(res.headers.get('location')).toBeNull();
        expect(res.headers.get('content-type')).toMatch(/^text\/html/);
      }
    },
  );

  it('refuses a resource given twice', async () => {
    const path = `${assistantPath(clientId, pkcePair().challenge)}&resource=${encodeURIComponent(`${server.url}/mcp`)}`;
    const res = await runner.get(path);
    expect(res.status).toBe(400);
    expect(res.headers.get('location')).toBeNull();
  });

  it('checks the posted form again and never redirects elsewhere', async () => {
    const path = assistantPath(clientId, pkcePair().challenge);
    const tries: Record<string, string>[] = [
      { redirect_uri: 'https://evil.example/cb' },
      { resource: 'https://evil.example/mcp' },
      { client_id: 'nobody' },
      { runs: 'change' },
      { fitness: 'all' },
      { plan: '' },
      { answer: 'maybe' },
    ];
    for (const change of tries) {
      await runner.get(path);
      const res = await runner.post('/authorize', {
        ...consentFields(runner.lastPage),
        answer: 'connect',
        ...change,
      });
      expect(res.status, JSON.stringify(change)).toBe(400);
      expect(res.headers.get('location')).toBeNull();
    }
    await runner.get(path);
    const fields = consentFields(runner.lastPage);
    delete fields['profile'];
    const missing = await runner.post('/authorize', { ...fields, answer: 'connect' });
    expect(missing.status).toBe(400);
    expect(count(server.db, 'auth_codes')).toBe(0);
  });

  it('refuses a post from another site or without the form token', async () => {
    const path = assistantPath(clientId, pkcePair().challenge);
    await runner.get(path);
    const fields = { ...consentFields(runner.lastPage), answer: 'connect' };
    const foreign = await runner.post('/authorize', fields, { origin: 'https://evil.example' });
    expect(foreign.status).toBe(403);
    await runner.get(path);
    const noToken = await runner.post('/authorize', fields, { noToken: true });
    expect(noToken.status).toBe(403);
    const cancel = await runner.post(
      '/authorize',
      { ...fields, answer: 'cancel' },
      { noToken: true },
    );
    expect(cancel.status).toBe(403);
    expect(count(server.db, 'auth_codes')).toBe(0);
  });

  it('refuses the 31st client lookup from one address in 15 minutes', async () => {
    const path = assistantPath(clientId, pkcePair().challenge);
    for (let i = 0; i < 30; i++) expect((await runner.get(path)).status).toBe(200);
    const refused = await runner.get(path);
    expect(refused.status).toBe(429);
    expect(refused.headers.get('location')).toBeNull();
    expect(
      (await runner.get(authorizePath(pkcePair().challenge))).status,
      'the app’s own client is not limited',
    ).toBe(200);
    server.clock.set(secondsLater(15 * 60));
    expect((await runner.get(path)).status).toBe(200);
  });

  it('counts a lookup whose client_id is given twice, the app’s first', async () => {
    const path = `${authorizePath(pkcePair().challenge)}&client_id=${clientId}`;
    for (let i = 0; i < 30; i++) expect((await runner.get(path)).status).toBe(400);
    expect((await runner.get(path)).status).toBe(429);
  });

  it('never logs the code, the state or the client', async () => {
    const back = await pressConsent(
      runner,
      assistantPath(clientId, pkcePair().challenge, { state: 'secret-state-value' }),
    );
    const logs = JSON.stringify(server.logs);
    for (const secret of [back.searchParams.get('code') ?? '', 'secret-state-value', clientId]) {
      expect(logs).not.toContain(secret);
    }
  });
});

describe('an assistant with a client metadata document', () => {
  const DOC_URL = 'https://assistant.example/oauth/client.json';
  let docServer: TestServer;
  let docRunner: Browser;
  const fetchDocument = vi.fn((url: string) =>
    Promise.resolve({ client_id: url, client_name: 'Doc Assistant', redirect_uris: [CALLBACK] }),
  );

  beforeEach(async () => {
    fetchDocument.mockClear();
    docServer = await startTestServer({ now: START, fetchDocument });
    docRunner = await setUpAdmin(docServer);
  });

  afterEach(async () => {
    await docServer.close();
  });

  const docPath = (fields: Record<string, string | null> = {}) =>
    authorizePath(pkcePair().challenge, {
      client_id: DOC_URL,
      redirect_uri: CALLBACK,
      device_name: null,
      resource: `${docServer.url}/mcp`,
      ...fields,
    });

  it('shows the name from the document and issues a code', async () => {
    const res = await docRunner.get(docPath());
    expect(await res.text()).toContain('“Doc Assistant” wants to read and change your training.');
    expect(fetchDocument).toHaveBeenCalledWith(DOC_URL);
    const back = await pressConsent(docRunner, docPath());
    expect(back.searchParams.get('iss')).toBe(docServer.url);
  });

  it('refuses a document that can’t be fetched without redirecting', async () => {
    fetchDocument.mockRejectedValueOnce(new FetchRefusedError('The client metadata answered 404'));
    const res = await docRunner.get(docPath());
    expect(res.status).toBe(400);
    expect(res.headers.get('location')).toBeNull();
  });
});

describe('an assistant’s tokens', () => {
  const DAY = 24 * 60 * 60;
  const resource = () => `${server.url}/mcp`;

  async function assistantCode(choices: Record<string, string> = {}) {
    const clientId = await registerClient('Claude');
    const { verifier, challenge } = pkcePair();
    const back = await pressConsent(runner, assistantPath(clientId, challenge), choices);
    return { code: back.searchParams.get('code') ?? '', verifier, clientId };
  }

  const codeFields = (c: { code: string; verifier: string; clientId: string }) => ({
    grant_type: 'authorization_code',
    code: c.code,
    code_verifier: c.verifier,
    client_id: c.clientId,
    redirect_uri: CALLBACK,
  });

  const refresh = (refreshToken: string, clientId: string, fields: Record<string, string> = {}) =>
    postToken(server, {
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
      client_id: clientId,
      ...fields,
    });

  const tokenRows = () =>
    server.db.prepare('SELECT * FROM assistant_tokens ORDER BY rowid').all() as {
      hash: string;
      kind: string;
      expires_at: string;
      rotated_at: string | null;
    }[];

  const errorOf = async (res: Response) => ((await res.json()) as { error: string }).error;

  it('redeeming an assistant’s code returns access and refresh tokens with expires_in 3600', async () => {
    const res = await postToken(server, codeFields(await assistantCode({ runs: 'none' })));
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const answer = (await res.json()) as Record<string, unknown>;
    expect(Object.keys(answer).sort()).toEqual([
      'access_token',
      'expires_in',
      'refresh_token',
      'scope',
      'token_type',
    ]);
    expect(answer).toMatchObject({
      token_type: 'Bearer',
      expires_in: 3600,
      scope: 'plan:change fitness:see profile:see strength:change',
    });
    expect(answer['access_token']).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(answer['refresh_token']).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(answer['access_token']).not.toBe(answer['refresh_token']);
  });

  it('the assistant’s device row is named after the client, client ‘assistant’', async () => {
    const c = await assistantCode({ runs: 'none' });
    const tokens = (await (await postToken(server, codeFields(c))).json()) as Record<
      string,
      string
    >;
    const devices = server.db.prepare('SELECT * FROM devices').all() as Record<string, unknown>[];
    expect(devices).toEqual([
      expect.objectContaining({ name: 'Claude', client: 'assistant', revoked_at: null }),
    ]);
    const connection = server.db.prepare('SELECT * FROM assistants').get() as Record<
      string,
      unknown
    >;
    expect(connection).toMatchObject({
      device_id: devices[0]?.['id'],
      client_id: c.clientId,
      resource: resource(),
    });
    expect(JSON.parse(connection['grants'] as string)).toMatchObject({ runs: 'none' });
    expect(tokenRows()).toEqual([
      expect.objectContaining({ kind: 'access', expires_at: secondsLater(3600).toISOString() }),
      expect.objectContaining({
        kind: 'refresh',
        expires_at: secondsLater(30 * DAY).toISOString(),
      }),
    ]);
    const stored = JSON.stringify([devices, tokenRows()]);
    expect(stored).not.toContain(tokens['access_token']);
    expect(stored).not.toContain(tokens['refresh_token']);
  });

  it.each([
    ['another redirect address', { redirect_uri: 'https://assistant.example/other' }],
    ['another client', { client_id: 'plansays-app' }],
    ['a wrong verifier', { code_verifier: pkcePair().verifier }],
  ])('refuses %s and burns the code', async (_, fields) => {
    const c = await assistantCode();
    const wrong = await postToken(server, { ...codeFields(c), ...fields });
    expect(wrong.status).toBe(400);
    expect(await errorOf(wrong)).toBe('invalid_grant');
    expect((await postToken(server, codeFields(c))).status).toBe(400);
    expect(count(server.db, 'devices')).toBe(0);
  });

  it('refuses a code used once already', async () => {
    const c = await assistantCode();
    expect((await postToken(server, codeFields(c))).status).toBe(200);
    const again = await postToken(server, codeFields(c));
    expect(again.status).toBe(400);
    expect(await errorOf(again)).toBe('invalid_grant');
    expect(count(server.db, 'devices')).toBe(1);
  });

  it('burns a code sent with another resource', async () => {
    const c = await assistantCode();
    const wrong = await postToken(server, {
      ...codeFields(c),
      resource: 'https://other.example/mcp',
    });
    expect(await errorOf(wrong)).toBe('invalid_target');
    expect((await postToken(server, codeFields(c))).status).toBe(400);
    expect(count(server.db, 'devices')).toBe(0);
  });

  it('keeps a registered client for 29 days without use', async () => {
    const clientId = await registerClient('Claude');
    server.clock.set(secondsLater(29 * DAY));
    await registerClient('Other');
    const browser = new Browser(server);
    expect((await browser.post('/signin', RUNNER)).status).toBe(303);
    const { verifier, challenge } = pkcePair();
    const back = await pressConsent(browser, assistantPath(clientId, challenge));
    const res = await postToken(server, {
      ...codeFields({ code: back.searchParams.get('code') ?? '', verifier, clientId }),
    });
    expect(res.status).toBe(200);
  });

  it('records a client’s use when it signs in and refreshes', async () => {
    const first = await connectAssistant(server, RUNNER);
    const lastUsed = () =>
      (
        server.db
          .prepare('SELECT last_used_at FROM oauth_clients WHERE id = ?')
          .get(first.clientId) as {
          last_used_at: string;
        }
      ).last_used_at;
    expect(lastUsed()).toBe(START.toISOString());
    server.clock.set(secondsLater(DAY));
    expect((await refresh(first.refresh_token, first.clientId)).status).toBe(200);
    expect(lastUsed()).toBe(secondsLater(DAY).toISOString());
  });

  it('accepts the code’s resource and refuses another one', async () => {
    const right = await postToken(server, {
      ...codeFields(await assistantCode()),
      resource: resource(),
    });
    expect(right.status).toBe(200);
    const other = await postToken(server, {
      ...codeFields(await assistantCode()),
      resource: 'https://other.example/mcp',
    });
    expect(other.status).toBe(400);
    expect(await errorOf(other)).toBe('invalid_target');
  });

  it('refuses an app code sent with a resource', async () => {
    const { verifier, challenge } = pkcePair();
    const code = await codeFor(runner, challenge);
    const res = await postToken(server, { ...tokenFields(code, verifier), resource: resource() });
    expect(await errorOf(res)).toBe('invalid_grant');
    expect(count(server.db, 'devices')).toBe(0);
  });

  it('a refresh rotates both tokens and extends 30 days from now', async () => {
    const first = await connectAssistant(server, RUNNER);
    server.clock.set(secondsLater(10 * DAY));
    const res = await refresh(first.refresh_token, first.clientId);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const second = (await res.json()) as AssistantTokens;
    expect(second).toMatchObject({
      token_type: 'Bearer',
      expires_in: 3600,
      scope: first.scope,
    });
    expect(second.access_token).not.toBe(first.access_token);
    expect(second.refresh_token).not.toBe(first.refresh_token);
    const newest = tokenRows().at(-1);
    expect(newest).toMatchObject({
      kind: 'refresh',
      expires_at: secondsLater(40 * DAY).toISOString(),
    });
    server.clock.set(secondsLater(39 * DAY));
    expect((await refresh(second.refresh_token, first.clientId)).status).toBe(200);
  });

  it('the old refresh token within 2 minutes returns the same new pair', async () => {
    const first = await connectAssistant(server, RUNNER);
    const [a, b] = await Promise.all([
      refresh(first.refresh_token, first.clientId),
      refresh(first.refresh_token, first.clientId),
    ]);
    const pair = await a.json();
    expect(await b.json()).toEqual(pair);
    server.clock.set(secondsLater(119));
    const retry = await refresh(first.refresh_token, first.clientId);
    expect(retry.status).toBe(200);
    expect(await retry.json()).toEqual({ ...pair, expires_in: 3600 - 119 });
    expect(count(server.db, 'devices', 'revoked_at IS NULL')).toBe(1);
  });

  it('the old refresh token after 2 minutes revokes the connection', async () => {
    const first = await connectAssistant(server, RUNNER);
    const second = (await (await refresh(first.refresh_token, first.clientId)).json()) as {
      refresh_token: string;
    };
    server.clock.set(secondsLater(120));
    const reuse = await refresh(first.refresh_token, first.clientId);
    expect(reuse.status).toBe(400);
    expect(await errorOf(reuse)).toBe('invalid_grant');
    expect(count(server.db, 'devices', 'revoked_at IS NOT NULL')).toBe(1);
    expect(count(server.db, 'assistant_tokens')).toBe(0);
    expect(await errorOf(await refresh(second.refresh_token, first.clientId))).toBe(
      'invalid_grant',
    );
  });

  it('an older refresh token than the last rotated one revokes the connection at once', async () => {
    const first = await connectAssistant(server, RUNNER);
    const second = (await (await refresh(first.refresh_token, first.clientId)).json()) as {
      refresh_token: string;
    };
    expect((await refresh(second.refresh_token, first.clientId)).status).toBe(200);
    expect(await errorOf(await refresh(first.refresh_token, first.clientId))).toBe('invalid_grant');
    expect(count(server.db, 'devices', 'revoked_at IS NOT NULL')).toBe(1);
  });

  it('refuses a refresh token after 30 days and clears expired tokens', async () => {
    const first = await connectAssistant(server, RUNNER);
    server.clock.set(secondsLater(30 * DAY));
    expect(await errorOf(await refresh(first.refresh_token, first.clientId))).toBe('invalid_grant');
    expect(count(server.db, 'assistant_tokens')).toBe(0);
  });

  it('refuses a refresh for another client or resource without revoking', async () => {
    const first = await connectAssistant(server, RUNNER);
    const other = await registerClient('Other');
    expect(await errorOf(await refresh(first.refresh_token, other))).toBe('invalid_grant');
    const otherResource = await refresh(first.refresh_token, first.clientId, {
      resource: 'https://other.example/mcp',
    });
    expect(await errorOf(otherResource)).toBe('invalid_target');
    const noClient = await postToken(server, {
      grant_type: 'refresh_token',
      refresh_token: first.refresh_token,
    });
    expect(await errorOf(noClient)).toBe('invalid_request');
    const right = await refresh(first.refresh_token, first.clientId, { resource: resource() });
    expect(right.status).toBe(200);
  });

  it('refuses an access token or an unknown token as a refresh token', async () => {
    const first = await connectAssistant(server, RUNNER);
    expect(await errorOf(await refresh(first.access_token, first.clientId))).toBe('invalid_grant');
    expect(await errorOf(await refresh('A'.repeat(43), first.clientId))).toBe('invalid_grant');
    expect(count(server.db, 'devices', 'revoked_at IS NULL')).toBe(1);
  });

  it('a disabled account’s assistants stop refreshing', async () => {
    const first = await connectAssistant(server, RUNNER);
    const runnerId = (
      server.db.prepare('SELECT id FROM accounts WHERE name = ?').get(RUNNER.name) as {
        id: number;
      }
    ).id;
    await admin.get('/admin');
    expect((await admin.post(`/admin/accounts/${runnerId}/disable`)).status).toBe(303);
    expect(await errorOf(await refresh(first.refresh_token, first.clientId))).toBe('invalid_grant');
  });

  it('does not count failed refreshes toward the token limit', async () => {
    const first = await connectAssistant(server, RUNNER);
    for (let i = 0; i < 6; i++) {
      expect((await refresh('A'.repeat(43), first.clientId)).status).toBe(400);
    }
    expect((await refresh(first.refresh_token, first.clientId)).status).toBe(200);
    expect((await postToken(server, codeFields(await assistantCode()))).status).toBe(200);
  });

  it('refuses a 7th rotation of one assistant within a minute, not counting retries', async () => {
    const first = await connectAssistant(server, RUNNER);
    let token = first.refresh_token;
    let previous = token;
    const rotate = async () => {
      const res = await refresh(token, first.clientId);
      expect(res.status).toBe(200);
      previous = token;
      token = ((await res.json()) as AssistantTokens).refresh_token;
    };
    for (let i = 0; i < 5; i++) await rotate();
    expect((await refresh(previous, first.clientId)).status, 'a retry').toBe(200);
    await rotate();
    const tooFast = await refresh(token, first.clientId);
    expect(tooFast.status).toBe(429);
    expect(tooFast.headers.get('retry-after')).toBe('60');
    expect(await errorOf(tooFast)).toBe('too_many_requests');
    expect(count(server.db, 'devices', 'revoked_at IS NULL')).toBe(1);
    const other = await connectAssistant(server, RUNNER);
    expect((await refresh(other.refresh_token, other.clientId)).status, 'another').toBe(200);
    server.clock.set(secondsLater(60));
    await rotate();
  });

  it('forgets a rotated refresh token a day after, refusing it without revoking', async () => {
    const first = await connectAssistant(server, RUNNER);
    const res = await refresh(first.refresh_token, first.clientId);
    const second = (await res.json()) as AssistantTokens;
    server.clock.set(secondsLater(DAY - 1));
    await refresh('A'.repeat(43), first.clientId);
    expect(count(server.db, 'assistant_tokens', 'rotated_at IS NOT NULL')).toBe(1);
    server.clock.set(secondsLater(DAY));
    expect(await errorOf(await refresh(first.refresh_token, first.clientId))).toBe('invalid_grant');
    expect(count(server.db, 'assistant_tokens', 'rotated_at IS NOT NULL')).toBe(0);
    expect(count(server.db, 'devices', 'revoked_at IS NULL')).toBe(1);
    expect((await refresh(second.refresh_token, first.clientId)).status).toBe(200);
  });

  it('refuses a code when the account has 20 assistants by the time it is redeemed', async () => {
    const code = await assistantCode();
    seedAssistants(20);
    const res = await postToken(server, codeFields(code));
    expect(await errorOf(res)).toBe('invalid_grant');
    expect(count(server.db, 'assistants')).toBe(20);
  });

  it('never logs a token', async () => {
    const first = await connectAssistant(server, RUNNER);
    const second = (await (await refresh(first.refresh_token, first.clientId)).json()) as Record<
      string,
      string
    >;
    const logs = JSON.stringify(server.logs);
    for (const secret of [
      first.access_token,
      first.refresh_token,
      second['access_token'] ?? '',
      second['refresh_token'] ?? '',
    ]) {
      expect(logs).not.toContain(secret);
    }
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
