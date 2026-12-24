import { PasswordHasher } from '../passwords.js';
import {
  Browser,
  apiGet,
  authorizePath,
  connectDevice,
  count,
  createInvite,
  fastDerive,
  holdableHasher,
  pkcePair,
  postToken,
  pressConnect,
  tokenFields,
  setUpAdmin,
  signUpRunner,
  startTestServer,
  type TestServer,
} from '../test-helpers.js';

const START = new Date('2026-12-20T08:00:00Z');
const RUNNER = { name: 'Runner', password: 'runner password' };

let server: TestServer;
let admin: Browser;

beforeEach(async () => {
  server = await startTestServer({ now: START });
  admin = await setUpAdmin(server);
});

afterEach(async () => {
  await server.close();
});

/** The server again, with a hasher whose hashes can be held so two posts meet in the middle. */
async function restartWithHeldHashes() {
  const held = holdableHasher();
  await server.close();
  server = await startTestServer({ now: START, hasher: held.hasher });
  admin = await setUpAdmin(server);
  return held;
}

/** Posts each field set to /invite at once, with their hashes held until both have started. */
async function postTogether(
  held: ReturnType<typeof holdableHasher>,
  posts: Record<string, string>[],
): Promise<Response[]> {
  held.hold();
  const answers = posts.map((fields) => new Browser(server).post('/invite', fields));
  await vi.waitFor(() => expect(held.started()).toBe(posts.length));
  held.release();
  return Promise.all(answers);
}

const accountId = (name: string) =>
  (server.db.prepare('SELECT id FROM accounts WHERE name = ?').get(name) as { id: number }).id;

describe('invites', () => {
  it('creates a runner who is signed in, not an admin', async () => {
    const code = await createInvite(admin);
    const browser = new Browser(server);
    const form = await browser.get(`/invite?code=${code}`);
    expect(form.status).toBe(200);
    const page = await form.text();
    expect(page).toContain('Choose a username and a password.');
    expect(page).toContain(
      'You sign in with this. It can&#39;t be the same as another runner&#39;s.',
    );
    const res = await browser.post('/invite', { code, ...RUNNER });
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('/account');
    const account = await browser.get('/account');
    expect(account.status).toBe(200);
    expect(await account.text()).toContain('Runner');
    expect(
      server.db.prepare('SELECT is_admin FROM accounts WHERE name = ?').get(RUNNER.name),
    ).toEqual({ is_admin: 0 });
    expect((await browser.get('/admin')).status).toBe(404);
  });

  it('is created by the admin only', async () => {
    const runner = await signUpRunner(server, admin, RUNNER);
    const before = count(server.db, 'invites');
    await runner.get('/account');
    expect((await runner.post('/admin/invites')).status).toBe(404);
    expect((await new Browser(server).post('/admin/invites')).status).toBe(303);
    expect(count(server.db, 'invites')).toBe(before);
  });

  it('revokes no device', async () => {
    await signUpRunner(server, admin, RUNNER);
    const key = await connectDevice(server, { ...RUNNER, deviceName: 'iPhone' });
    await signUpRunner(server, admin, { name: 'Second', password: 'second password' });
    expect((await apiGet(server, '/api/status', key)).status).toBe(200);
    expect(count(server.db, 'devices', 'revoked_at IS NOT NULL')).toBe(0);
  });

  it('works once', async () => {
    const code = await createInvite(admin);
    await new Browser(server).post('/invite', { code, ...RUNNER });
    const second = new Browser(server);
    expect((await second.get(`/invite?code=${code}`)).status).toBe(404);
    const res = await second.post('/invite', { code, name: 'Other', password: 'other password' });
    expect(res.status).toBe(404);
    expect(count(server.db, 'accounts')).toBe(2);
  });

  it('creates one account when it is used twice at once', async () => {
    const held = await restartWithHeldHashes();
    const code = await createInvite(admin);
    const answers = await postTogether(held, [
      { code, name: 'First', password: RUNNER.password },
      { code, name: 'Second', password: RUNNER.password },
    ]);
    expect(answers.map((r) => r.status).sort()).toEqual([303, 404]);
    expect(count(server.db, 'accounts')).toBe(2);
    expect(count(server.db, 'invites', "kind = 'invite' AND used_at IS NOT NULL")).toBe(1);
  });

  it('refuses a name taken by a parallel invite, and keeps that invite', async () => {
    const held = await restartWithHeldHashes();
    const codes = [await createInvite(admin), await createInvite(admin)];
    const answers = await postTogether(
      held,
      codes.map((code) => ({ code, ...RUNNER })),
    );
    const refused = answers.find((r) => r.status === 400);
    expect(answers.map((r) => r.status).sort()).toEqual([303, 400]);
    expect(await refused?.text()).toContain('This username is taken.');
    expect(count(server.db, 'accounts')).toBe(2);
    expect(count(server.db, 'invites', "kind = 'invite' AND used_at IS NULL")).toBe(1);
  });

  it('expires after 48 hours', async () => {
    const code = await createInvite(admin);
    server.clock.set(new Date(START.getTime() + 48 * 3_600_000));
    const browser = new Browser(server);
    expect((await browser.get(`/invite?code=${code}`)).status).toBe(404);
    expect((await browser.post('/invite', { code, ...RUNNER })).status).toBe(404);
    expect(count(server.db, 'accounts')).toBe(1);
  });

  it('refuses a name taken in any case and keeps the invite', async () => {
    const code = await createInvite(admin);
    const browser = new Browser(server);
    const res = await browser.post('/invite', { code, name: 'ADMIN', password: 'other password' });
    expect(res.status).toBe(400);
    expect(await res.text()).toContain('taken');
    expect(count(server.db, 'accounts')).toBe(1);
    expect((await browser.post('/invite', { code, ...RUNNER })).status).toBe(303);
  });

  it('refuses a password of 9 characters', async () => {
    const code = await createInvite(admin);
    const res = await new Browser(server).post('/invite', {
      code,
      name: 'Runner',
      password: '123456789',
    });
    expect(res.status).toBe(400);
    expect(count(server.db, 'accounts')).toBe(1);
  });

  it('can be revoked while unused', async () => {
    const code = await createInvite(admin);
    const id = (
      server.db.prepare("SELECT id FROM invites WHERE kind = 'invite'").get() as {
        id: number;
      }
    ).id;
    await admin.get('/admin');
    expect((await admin.post(`/admin/invites/${id}/revoke`)).status).toBe(303);
    expect((await new Browser(server).get(`/invite?code=${code}`)).status).toBe(404);
  });

  it('shows the link once, as an address of the server', async () => {
    await admin.get('/admin');
    const page = await (await admin.post('/admin/invites')).text();
    expect(page).toMatch(new RegExp(`${server.url}/invite\\?code=[A-Za-z0-9_-]{43}`));
    expect(await (await admin.get('/admin')).text()).not.toMatch(/invite\?code=/);
  });
});

describe('password-reset links', () => {
  it('set a new password once, and the old one stops working', async () => {
    const runner = await signUpRunner(server, admin, RUNNER);
    await admin.get('/admin');
    const answer = await admin.post(`/admin/accounts/${accountId(RUNNER.name)}/reset`);
    const code = /\/invite\?code=([A-Za-z0-9_-]+)/.exec(await answer.text())?.[1] ?? '';
    const browser = new Browser(server);
    const form = await browser.get(`/invite?code=${code}`);
    expect(form.status).toBe(200);
    expect(await form.text()).toContain('Runner');
    const res = await browser.post('/invite', { code, password: 'a new runner password' });
    expect(res.status).toBe(303);
    expect((await browser.get('/account')).status).toBe(200);
    expect((await runner.get('/account')).status).toBe(303);
    expect((await new Browser(server).post('/signin', RUNNER)).status).toBe(401);
    expect(
      (
        await new Browser(server).post('/signin', {
          name: RUNNER.name,
          password: 'a new runner password',
        })
      ).status,
    ).toBe(303);
    const again = await new Browser(server).post('/invite', { code, password: 'third password!' });
    expect(again.status).toBe(404);
    expect(count(server.db, 'accounts')).toBe(2);
  });

  it('disconnect every device of the account, and say so on the page', async () => {
    await signUpRunner(server, admin, RUNNER);
    const other = { name: 'Other', password: 'other password' };
    await signUpRunner(server, admin, other);
    const keys = [
      await connectDevice(server, { ...RUNNER, deviceName: 'iPhone' }),
      await connectDevice(server, { ...RUNNER, deviceName: 'iPad' }),
    ];
    const otherKey = await connectDevice(server, { ...other, deviceName: 'iPhone' });
    for (const key of [...keys, otherKey]) {
      expect((await apiGet(server, '/api/status', key)).status).toBe(200);
    }
    await admin.get('/admin');
    const answer = await admin.post(`/admin/accounts/${accountId(RUNNER.name)}/reset`);
    const code = /\/invite\?code=([A-Za-z0-9_-]+)/.exec(await answer.text())?.[1] ?? '';
    const browser = new Browser(server);
    const text = await (await browser.get(`/invite?code=${code}`)).text();
    expect(text).toContain('This link was made by the admin of this Plan Says Run server.');
    expect(text).toContain(
      'Setting a new password disconnects every device and assistant connected to Runner. It also removes the account’s calendar link.',
    );
    expect(
      (await browser.post('/invite', { code, password: 'a new runner password' })).status,
    ).toBe(303);
    for (const key of keys) expect((await apiGet(server, '/api/status', key)).status).toBe(401);
    expect((await apiGet(server, '/api/status', otherKey)).status).toBe(200);
    expect(count(server.db, 'devices', 'revoked_at IS NOT NULL')).toBe(2);
  });

  it('set one password when used twice at once', async () => {
    const held = await restartWithHeldHashes();
    await signUpRunner(server, admin, RUNNER);
    await admin.get('/admin');
    const answer = await admin.post(`/admin/accounts/${accountId(RUNNER.name)}/reset`);
    const code = /\/invite\?code=([A-Za-z0-9_-]+)/.exec(await answer.text())?.[1] ?? '';
    const passwords = ['first new password', 'second new password'];
    const answers = await postTogether(
      held,
      passwords.map((password) => ({ code, password })),
    );
    expect(answers.map((r) => r.status).sort()).toEqual([303, 404]);
    const winner = passwords[answers.findIndex((r) => r.status === 303)] ?? '';
    const loser = passwords.find((p) => p !== winner) ?? '';
    const { password_hash: stored } = server.db
      .prepare('SELECT password_hash FROM accounts WHERE name = ?')
      .get(RUNNER.name) as { password_hash: string };
    const check = new PasswordHasher({ derive: fastDerive });
    expect(await check.verify(winner, stored)).toBe(true);
    expect(await check.verify(loser, stored)).toBe(false);
    expect(count(server.db, 'invites', "kind = 'reset' AND used_at IS NOT NULL")).toBe(1);
  });

  it('make a connect code issued before the reset useless', async () => {
    const runner = await signUpRunner(server, admin, RUNNER);
    const { verifier, challenge } = pkcePair();
    const back = await pressConnect(runner, authorizePath(challenge));
    const code = back.searchParams.get('code') ?? '';
    await admin.get('/admin');
    const answer = await admin.post(`/admin/accounts/${accountId(RUNNER.name)}/reset`);
    const reset = /\/invite\?code=([A-Za-z0-9_-]+)/.exec(await answer.text())?.[1] ?? '';
    const browser = new Browser(server);
    await browser.get(`/invite?code=${reset}`);
    expect(
      (await browser.post('/invite', { code: reset, password: 'a new runner password' })).status,
    ).toBe(303);
    const res = await postToken(server, tokenFields(code, verifier));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'invalid_grant' });
    expect(count(server.db, 'devices')).toBe(0);
  });

  it('expire after 48 hours', async () => {
    await signUpRunner(server, admin, RUNNER);
    await admin.get('/admin');
    const answer = await admin.post(`/admin/accounts/${accountId(RUNNER.name)}/reset`);
    const code = /\/invite\?code=([A-Za-z0-9_-]+)/.exec(await answer.text())?.[1] ?? '';
    server.clock.set(new Date(START.getTime() + 48 * 3_600_000));
    expect((await new Browser(server).get(`/invite?code=${code}`)).status).toBe(404);
  });
});
