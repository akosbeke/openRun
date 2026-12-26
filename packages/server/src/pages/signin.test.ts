import { createHash } from 'node:crypto';
import { PasswordHasher, type Derive, type ScryptParams } from '../passwords.js';
import {
  ADMIN,
  Browser,
  gatedDerive,
  setUpAdmin,
  signUpRunner,
  startTestServer,
  type TestServer,
} from '../test-helpers.js';

const START = new Date('2026-12-20T08:00:00Z');
const RUNNER = { name: 'Runner', password: 'runner password' };
const minutesLater = (m: number) => new Date(START.getTime() + m * 60_000);

let server: TestServer;

afterEach(async () => {
  await server.close();
});

describe('sign-in', () => {
  beforeEach(async () => {
    server = await startTestServer({ now: START });
    await setUpAdmin(server);
  });

  it('starts a session cookie with the right password', async () => {
    const browser = new Browser(server);
    const form = await browser.get('/signin');
    expect(form.status).toBe(200);
    expect(await form.text()).toContain('<label for="name">Username</label>');
    const res = await browser.post('/signin', ADMIN);
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('/account');
    const cookie = res.headers.getSetCookie()[0];
    expect(cookie).toMatch(/^plansays_session=[A-Za-z0-9_-]{43}; /);
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).toContain('Path=/');
    expect(cookie).not.toContain('Secure');
    expect((await browser.get('/account')).status).toBe(200);
  });

  it('finds the name whatever its case', async () => {
    const res = await new Browser(server).post('/signin', {
      name: 'ADMIN',
      password: ADMIN.password,
    });
    expect(res.status).toBe(303);
  });

  it('gives the same answer to a wrong name and a wrong password', async () => {
    const wrongName = await new Browser(server).post('/signin', {
      name: 'Nobody',
      password: ADMIN.password,
    });
    const wrongPassword = await new Browser(server).post('/signin', {
      name: ADMIN.name,
      password: 'not the password',
    });
    expect(wrongName.status).toBe(401);
    expect(wrongPassword.status).toBe(401);
    const answer = await wrongPassword.text();
    expect(answer).toContain('Wrong username or password.');
    expect(await wrongName.text()).toBe(answer);
    expect(wrongName.headers.getSetCookie()).toEqual([]);
  });

  it('refuses a name longer than any account name like a wrong one, without counting a try', async () => {
    const wrongPassword = await new Browser(server).post('/signin', {
      name: ADMIN.name,
      password: 'not the password',
    });
    for (const name of ['a'.repeat(65), 'b'.repeat(60_000), 'c'.repeat(61), 'd'.repeat(62)]) {
      const res = await new Browser(server).post('/signin', { name, password: 'not the password' });
      expect(res.status).toBe(401);
      expect(await res.text()).toBe(await wrongPassword.clone().text());
    }
    // One failure (the wrong password) counts against this address; four more would be refused
    expect((await new Browser(server).post('/signin', ADMIN)).status).toBe(303);
  });

  it('answers a form over 64 KiB with 413 and counts no try', async () => {
    const res = await new Browser(server).post('/signin', {
      name: 'n'.repeat(64 * 1024),
      password: 'x',
    });
    expect(res.status).toBe(413);
    for (let i = 0; i < 4; i++) {
      await new Browser(server).post('/signin', { name: ADMIN.name, password: 'wrong' });
    }
    expect((await new Browser(server).post('/signin', ADMIN)).status).toBe(303);
  });

  it('refuses the 6th try after 5 failures in 15 minutes, then allows it again', async () => {
    const browser = new Browser(server);
    for (let i = 0; i < 5; i++) {
      server.clock.set(minutesLater(i));
      expect((await browser.post('/signin', { name: ADMIN.name, password: 'wrong' })).status).toBe(
        401,
      );
    }
    server.clock.set(minutesLater(14));
    const refused = await browser.post('/signin', ADMIN);
    expect(refused.status).toBe(429);
    expect(browser.cookie).toBeUndefined();
    server.clock.set(minutesLater(15));
    expect((await browser.post('/signin', ADMIN)).status).toBe(303);
  });

  it('counts failures per name from any address', async () => {
    for (let i = 0; i < 5; i++) {
      await new Browser(server).post(
        '/signin',
        { name: 'admin', password: 'wrong' },
        { headers: { 'X-Forwarded-For': `10.0.0.${i}` } },
      );
    }
    expect((await new Browser(server).post('/signin', ADMIN)).status).toBe(429);
  });

  it('sends a signed-out visitor to sign-in and back to a page of this server', async () => {
    const browser = new Browser(server);
    const res = await browser.get('/admin');
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('/signin?next=%2Fadmin');
    const page = await (await browser.get('/signin?next=%2Fadmin')).text();
    expect(page).toContain('<input type="hidden" name="next" value="/admin" />');
    const signedIn = await browser.post('/signin', { ...ADMIN, next: '/admin' });
    expect(signedIn.headers.get('location')).toBe('/admin');
  });

  it.each(['//evil.example', '/\\evil.example', 'https://evil.example', '/\t/evil.example', 'x'])(
    'ignores a next address %j that could leave the server',
    async (next) => {
      const browser = new Browser(server);
      const page = await (await browser.get(`/signin?next=${encodeURIComponent(next)}`)).text();
      expect(page).not.toContain('evil');
      const res = await browser.post('/signin', { ...ADMIN, next });
      expect(res.headers.get('location')).toBe('/account');
    },
  );

  it('ignores a next address outside printable ASCII instead of failing after sign-in', async () => {
    const browser = new Browser(server);
    const res = await browser.post('/signin', { ...ADMIN, next: '/€' });
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('/account');
    expect(server.db.prepare('SELECT COUNT(*) AS n FROM sessions').get()).toEqual({ n: 2 });
  });

  it('keeps the query of the page a signed-out visitor asked for', async () => {
    const browser = new Browser(server);
    const res = await browser.get('/account?done=password');
    expect(res.headers.get('location')).toBe('/signin?next=%2Faccount%3Fdone%3Dpassword');
    const page = await (await browser.get(res.headers.get('location') ?? '')).text();
    expect(page).toContain('value="/account?done=password"');
    const signedIn = await browser.post('/signin', { ...ADMIN, next: '/account?done=password' });
    expect(signedIn.headers.get('location')).toBe('/account?done=password');
  });

  it('ends the session on sign-out', async () => {
    const browser = new Browser(server);
    await browser.post('/signin', ADMIN);
    const cookie = browser.cookie;
    await browser.get('/account');
    const res = await browser.post('/signout');
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('/signin');
    expect(browser.cookie).toBeUndefined();
    browser.cookie = cookie;
    expect((await browser.get('/account')).status).toBe(303);
  });

  it('ends a session after 14 days', async () => {
    const browser = new Browser(server);
    await browser.post('/signin', ADMIN);
    server.clock.set(new Date(START.getTime() + 14 * 86_400_000 - 1000));
    expect((await browser.get('/account')).status).toBe(200);
    server.clock.set(new Date(START.getTime() + 14 * 86_400_000));
    expect((await browser.get('/account')).status).toBe(303);
  });

  it('refuses a disabled account', async () => {
    const admin = new Browser(server);
    await admin.post('/signin', ADMIN);
    const runner = await signUpRunner(server, admin, RUNNER);
    const id = (
      server.db.prepare('SELECT id FROM accounts WHERE name = ?').get(RUNNER.name) as {
        id: number;
      }
    ).id;
    await admin.get('/admin');
    expect((await admin.post(`/admin/accounts/${id}/disable`)).status).toBe(303);
    expect((await runner.get('/account')).status).toBe(303);
    const res = await new Browser(server).post('/signin', RUNNER);
    expect(res.status).toBe(403);
    expect(await res.text()).toContain('disabled');
  });

  it('logs no name, password, code, cookie or form token', async () => {
    const admin = new Browser(server);
    await admin.post('/signin', ADMIN);
    await admin.get('/account');
    const token = /name="token" value="([^"]*)"/.exec(admin.lastPage)?.[1] ?? 'missing';
    await signUpRunner(server, admin, RUNNER);
    await new Browser(server).post('/signin', { name: 'Nobody', password: 'wrong password' });
    const logged = JSON.stringify(server.logs);
    expect(server.logs.length).toBeGreaterThan(5);
    for (const secret of [
      ADMIN.name,
      ADMIN.password,
      RUNNER.name,
      RUNNER.password,
      'Nobody',
      'wrong password',
      server.setupCode,
      admin.cookie ?? 'missing',
      token,
    ]) {
      expect(logged).not.toContain(secret);
    }
    expect(server.logs.some((line) => line.account !== undefined)).toBe(true);
  });
});

describe('password hashing during sign-in', () => {
  // A fast stand-in for scrypt, so many hashes can run at once.
  const fast: Derive = (password, salt) =>
    Promise.resolve(createHash('sha256').update(password).update(salt).digest());
  const wrong = { name: ADMIN.name, password: 'not the password' };

  it('counts two parallel wrong passwords for one name as two failures', async () => {
    server = await startTestServer({ now: START, hasher: new PasswordHasher({ derive: fast }) });
    await setUpAdmin(server);
    const parallel = await Promise.all(
      [1, 2].map(() => new Browser(server).post('/signin', wrong)),
    );
    expect(parallel.map((r) => r.status)).toEqual([401, 401]);
    for (let i = 0; i < 3; i++) await new Browser(server).post('/signin', wrong);
    expect((await new Browser(server).post('/signin', ADMIN)).status).toBe(429);
  });

  it('refuses the 6th of 6 parallel wrong passwords', async () => {
    const hasher = new PasswordHasher({ derive: fast, maxConcurrent: 10 });
    server = await startTestServer({ now: START, hasher });
    await setUpAdmin(server);
    const answers = await Promise.all(
      [1, 2, 3, 4, 5, 6].map(() => new Browser(server).post('/signin', wrong)),
    );
    expect(answers.map((r) => r.status).sort()).toEqual([401, 401, 401, 401, 401, 429]);
  });

  it('answers busy without hashing while 2 hashes run, and counts no failure', async () => {
    const gate = gatedDerive();
    server = await startTestServer({ now: START, hasher: new PasswordHasher(gate) });
    const running = [1, 2].map(() =>
      new Browser(server).post('/signin', { name: 'nobody', password: 'wrong password' }),
    );
    await vi.waitFor(() => expect(gate.started()).toBe(2));
    const busy = await new Browser(server).post('/signin', {
      name: 'someone',
      password: 'wrong password',
    });
    expect(busy.status).toBe(503);
    expect(await busy.text()).toContain('busy');
    expect(gate.started()).toBe(2);
    gate.release();
    expect((await Promise.all(running)).map((r) => r.status)).toEqual([401, 401]);
    // The two hashed tries count against this address; the busy one does not: 3 more are allowed.
    for (let i = 0; i < 3; i++) {
      const res = new Browser(server).post('/signin', { name: 'someone', password: 'wrong' });
      await vi.waitFor(() => expect(gate.started()).toBe(1));
      gate.release();
      expect((await res).status).toBe(401);
    }
    expect(
      (await new Browser(server).post('/signin', { name: 'someone', password: 'wrong' })).status,
    ).toBe(429);
  });

  it('keeps answering other requests while a hash runs', async () => {
    const gate = gatedDerive();
    server = await startTestServer({ now: START, hasher: new PasswordHasher(gate) });
    const signIn = new Browser(server).post('/signin', {
      name: 'nobody',
      password: 'wrong password',
    });
    await vi.waitFor(() => expect(gate.started()).toBe(1));
    expect((await fetch(`${server.url}/health`)).status).toBe(200);
    expect(gate.started()).toBe(1);
    gate.release();
    expect((await signIn).status).toBe(401);
  });

  it('hashes once, at the same cost, for a wrong name and for a wrong password', async () => {
    const calls: (ScryptParams & { keyBytes: number })[] = [];
    const counting: Derive = (password, salt, keyBytes, params) => {
      calls.push({ keyBytes, ...params });
      return fast(password, salt, keyBytes, params);
    };
    server = await startTestServer({
      now: START,
      hasher: new PasswordHasher({ derive: counting }),
    });
    await setUpAdmin(server);
    calls.length = 0;
    const wrongName = await new Browser(server).post('/signin', {
      name: 'Nobody',
      password: 'wrong password',
    });
    expect(wrongName.status).toBe(401);
    expect(calls).toEqual([{ keyBytes: 32, N: 2 ** 17, r: 8, p: 1 }]);
    const wrongPassword = await new Browser(server).post('/signin', {
      name: ADMIN.name,
      password: 'wrong password',
    });
    expect(wrongPassword.status).toBe(401);
    expect(calls).toHaveLength(2);
    expect(calls[1]).toEqual(calls[0]);
  });
});

describe('the client address for the rate limit', () => {
  async function failFiveTimesFromDifferentForwardedAddresses() {
    for (let i = 0; i < 5; i++) {
      await new Browser(server).post(
        '/signin',
        { name: `nobody${i}`, password: 'wrong' },
        { headers: { 'X-Forwarded-For': `10.0.0.${i}, 127.0.0.1` } },
      );
    }
  }

  it('is the socket address when the server does not trust a proxy', async () => {
    server = await startTestServer({ now: START });
    await setUpAdmin(server);
    await failFiveTimesFromDifferentForwardedAddresses();
    const res = await new Browser(server).post('/signin', ADMIN, {
      headers: { 'X-Forwarded-For': '10.0.0.9' },
    });
    expect(res.status).toBe(429);
  });

  it('is the last X-Forwarded-For entry, the one the proxy added, when it trusts a proxy', async () => {
    server = await startTestServer({ now: START, trustProxy: true });
    await setUpAdmin(server);
    // The client controls the first entries; rotating them does not escape the limit.
    for (let i = 0; i < 5; i++) {
      await new Browser(server).post(
        '/signin',
        { name: `other${i}`, password: 'wrong' },
        { headers: { 'X-Forwarded-For': `192.0.2.${i}, 10.0.0.7` } },
      );
    }
    const limited = await new Browser(server).post('/signin', ADMIN, {
      headers: { 'X-Forwarded-For': '192.0.2.99, 10.0.0.7' },
    });
    expect(limited.status).toBe(429);
    const otherClient = await new Browser(server).post('/signin', ADMIN, {
      headers: { 'X-Forwarded-For': '10.0.0.7, 10.0.0.4' },
    });
    expect(otherClient.status).toBe(303);
  });
});

describe('every form', () => {
  beforeEach(async () => {
    server = await startTestServer({ now: START });
  });

  it.each([
    ['another site', { origin: 'https://evil.example' }],
    ['no Origin header', { origin: null }],
    ['no form token', { noToken: true }],
  ] as const)('refuses a post with %s and changes nothing', async (_, opts) => {
    const admin = await setUpAdmin(server);
    await admin.get('/account');
    const before = server.db.prepare('SELECT password_hash FROM accounts').get();
    const res = await admin.post(
      '/account/password',
      { current: ADMIN.password, password: 'a brand new password' },
      opts,
    );
    expect(res.status).toBe(403);
    expect(server.db.prepare('SELECT password_hash FROM accounts').get()).toEqual(before);
    await admin.get('/admin');
    const invite = await admin.post('/admin/invites', {}, opts);
    expect(invite.status).toBe(403);
    expect(
      server.db.prepare("SELECT COUNT(*) AS n FROM invites WHERE kind = 'invite'").get(),
    ).toEqual({ n: 0 });
  });

  it('refuses a form token from another session', async () => {
    const admin = await setUpAdmin(server);
    const other = new Browser(server);
    await other.post('/signin', ADMIN);
    await other.get('/account');
    const otherToken = /name="token" value="([^"]*)"/.exec(other.lastPage)?.[1] ?? '';
    expect(otherToken).not.toBe('');
    const res = await admin.post('/admin/invites', { token: otherToken });
    expect(res.status).toBe(403);
  });
});
