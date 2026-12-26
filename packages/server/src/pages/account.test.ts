import { request } from 'node:http';
import { DEFAULT_GRANTS, type Grants } from '@plansays/coach';
import { createAssistant } from '../assistants.js';
import {
  ADMIN,
  Browser,
  count,
  setUpAdmin,
  signUpRunner,
  startTestServer,
  type TestServer,
} from '../test-helpers.js';
import { TRAINING_TABLES, seedTraining } from './seed.test-helpers.js';

const START = new Date('2026-12-20T08:00:00Z');
const RUNNER = { name: 'Runner', password: 'runner password' };

let server: TestServer;
let admin: Browser;
let runner: Browser;
let runnerId: number;

beforeEach(async () => {
  server = await startTestServer({ now: START });
  admin = await setUpAdmin(server);
  runner = await signUpRunner(server, admin, RUNNER);
  runnerId = (
    server.db.prepare('SELECT id FROM accounts WHERE name = ?').get(RUNNER.name) as { id: number }
  ).id;
});

afterEach(async () => {
  await server.close();
});

function connectAssistant(
  accountId: number,
  name: string,
  grants: Grants = { ...DEFAULT_GRANTS, plan: 'change', runs: 'see', fitness: 'none' },
): number {
  return server.db.transaction(
    () =>
      createAssistant(
        server.db,
        { accountId, clientId: 'client-1', name, grants, resource: 'https://plansays.example/mcp' },
        START,
      ).deviceId,
  );
}

describe('the account page', () => {
  it('sends a signed-out visitor to sign-in', async () => {
    const res = await new Browser(server).get('/account');
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('/signin?next=%2Faccount');
  });

  it('lists the runner’s own devices with name and last use, escaped', async () => {
    seedTraining(server.db, runnerId);
    server.db
      .prepare(
        `INSERT INTO devices (account_id, key_hash, name, client, created_at, last_used_at)
         VALUES (?, 'k2', '<b>Watch</b>', 'plansays-app', ?, '2026-12-21T09:30:00.000Z')`,
      )
      .run(runnerId, START.toISOString());
    const adminId = (
      server.db.prepare('SELECT id FROM accounts WHERE is_admin = 1').get() as {
        id: number;
      }
    ).id;
    server.db
      .prepare(
        `INSERT INTO devices (account_id, key_hash, name, client, created_at)
         VALUES (?, 'k3', 'Admin iPad', 'plansays-app', ?)`,
      )
      .run(adminId, START.toISOString());
    const page = await (await runner.get('/account')).text();
    expect(page).toContain('iPhone');
    expect(page).toContain('&lt;b&gt;Watch&lt;/b&gt;');
    expect(page).toContain('2026-12-21 09:30');
    expect(page).not.toContain('Admin iPad');
  });

  it('lists assistants with their categories, connected and last used dates', async () => {
    const own = connectAssistant(runnerId, '<i>Claude</i>');
    server.db
      .prepare('UPDATE devices SET last_used_at = ? WHERE id = ?')
      .run('2026-12-21T09:30:00.000Z', own);
    const adminId = (
      server.db.prepare('SELECT id FROM accounts WHERE is_admin = 1').get() as { id: number }
    ).id;
    connectAssistant(adminId, 'Other assistant');
    const page = await (await runner.get('/account')).text();
    expect(page).toContain('&lt;i&gt;Claude&lt;/i&gt;');
    expect(page).toContain('Plan: see and change');
    expect(page).toContain('Runs: see');
    expect(page).not.toContain('Fitness');
    expect(page).toContain('Connected 2026-12-20 08:00 UTC');
    expect(page).toContain('last used 2026-12-21 09:30 UTC');
    expect(page).not.toContain('Other assistant');
    expect(page.match(/<h2>Devices<\/h2>\s*<p>No devices are connected\./)).not.toBeNull();
  });

  it('says Nothing for an assistant granted nothing', async () => {
    const none: Grants = {
      plan: 'none',
      runs: 'none',
      fitness: 'none',
      profile: 'none',
      strength: 'none',
    };
    connectAssistant(runnerId, 'Claude', none);
    const page = await (await runner.get('/account')).text();
    expect(page).toMatch(/Claude\. Nothing\. Connected/);
  });

  it('says when no assistants are connected', async () => {
    expect(await (await runner.get('/account')).text()).toContain('No assistants connected.');
  });

  it('disconnects all of an assistant’s tokens at once', async () => {
    const id = connectAssistant(runnerId, 'Claude');
    await runner.get('/account');
    expect((await runner.post(`/account/assistants/${id}/revoke`)).status).toBe(303);
    expect(count(server.db, 'assistant_tokens')).toBe(0);
    expect(server.db.prepare('SELECT revoked_at FROM devices WHERE id = ?').get(id)).toEqual({
      revoked_at: START.toISOString(),
    });
    expect(await (await runner.get('/account')).text()).toContain('No assistants connected.');
  });

  it('refuses to disconnect another account’s assistant', async () => {
    const adminId = (
      server.db.prepare('SELECT id FROM accounts WHERE is_admin = 1').get() as { id: number }
    ).id;
    const others = connectAssistant(adminId, 'Other assistant');
    await runner.get('/account');
    expect((await runner.post(`/account/assistants/${others}/revoke`)).status).toBe(404);
    expect(count(server.db, 'assistant_tokens')).toBe(2);
  });

  it('refuses to disconnect a device key through the assistants route and the reverse', async () => {
    const device = seedTraining(server.db, runnerId);
    const assistant = connectAssistant(runnerId, 'Claude');
    await runner.get('/account');
    expect((await runner.post(`/account/assistants/${device}/revoke`)).status).toBe(404);
    await runner.get('/account');
    expect((await runner.post(`/account/devices/${assistant}/revoke`)).status).toBe(404);
    expect(count(server.db, 'assistant_tokens')).toBe(2);
  });

  it('changes the password with the current one and ends the other sessions', async () => {
    const elsewhere = new Browser(server);
    await elsewhere.post('/signin', RUNNER);
    await runner.get('/account');
    const wrong = await runner.post('/account/password', {
      current: 'not my password',
      password: 'a new runner password',
    });
    expect(wrong.status).toBe(400);
    await runner.get('/account');
    const res = await runner.post('/account/password', {
      current: RUNNER.password,
      password: 'a new runner password',
    });
    expect(res.status).toBe(303);
    expect((await runner.get('/account')).status).toBe(200);
    expect((await elsewhere.get('/account')).status).toBe(303);
    expect((await new Browser(server).post('/signin', RUNNER)).status).toBe(401);
  });

  it('refuses a new password of 9 characters', async () => {
    await runner.get('/account');
    const res = await runner.post('/account/password', {
      current: RUNNER.password,
      password: '123456789',
    });
    expect(res.status).toBe(400);
    expect((await new Browser(server).post('/signin', RUNNER)).status).toBe(303);
  });

  it('revokes the runner’s own device only', async () => {
    const own = seedTraining(server.db, runnerId);
    const adminId = (
      server.db.prepare('SELECT id FROM accounts WHERE is_admin = 1').get() as {
        id: number;
      }
    ).id;
    const others = seedTraining(server.db, adminId);
    await runner.get('/account');
    expect((await runner.post(`/account/devices/${others}/revoke`)).status).toBe(404);
    await runner.get('/account');
    expect((await runner.post(`/account/devices/${own}/revoke`)).status).toBe(303);
    expect(server.db.prepare('SELECT id, revoked_at FROM devices ORDER BY id').all()).toEqual([
      { id: own, revoked_at: START.toISOString() },
      { id: others, revoked_at: null },
    ]);
    expect(await (await runner.get('/account')).text()).toContain('No devices are connected.');
  });

  it('deletes the runner’s account with the password, and all of its rows', async () => {
    seedTraining(server.db, runnerId);
    const adminId = (
      server.db.prepare('SELECT id FROM accounts WHERE is_admin = 1').get() as {
        id: number;
      }
    ).id;
    seedTraining(server.db, adminId);
    connectAssistant(runnerId, 'Claude');
    connectAssistant(adminId, 'Other assistant');
    await runner.get('/account');
    expect((await runner.post('/account/delete', { password: 'wrong password' })).status).toBe(400);
    await runner.get('/account');
    const res = await runner.post('/account/delete', { password: RUNNER.password });
    expect(res.status).toBe(200);
    expect(runner.cookie).toBeUndefined();
    expect(count(server.db, 'accounts', `id = ${runnerId}`)).toBe(0);
    for (const table of TRAINING_TABLES) {
      expect(count(server.db, table, `account_id = ${runnerId}`), table).toBe(0);
      expect(count(server.db, table, `account_id = ${adminId}`), table).toBeGreaterThan(0);
    }
    const adminDevice = `device_id IN (SELECT id FROM devices WHERE account_id = ${adminId})`;
    for (const table of ['assistants', 'assistant_tokens']) {
      expect(count(server.db, table, `NOT ${adminDevice}`), table).toBe(0);
      expect(count(server.db, table, adminDevice), table).toBeGreaterThan(0);
    }
  });

  it('does not let the admin delete their own account', async () => {
    await admin.get('/account');
    const res = await admin.post('/account/delete', { password: ADMIN.password });
    expect(res.status).toBe(400);
    expect(count(server.db, 'accounts')).toBe(2);
  });
});

describe('the calendar link on the account page', () => {
  const MAKE = 'action="/account/calendar#calendar"';
  const REMOVE = 'action="/account/calendar/remove"';

  const addressIn = (page: string) =>
    /<input[^>]* value="([^"]*\/calendar\/[^"]*)"[^>]*>/.exec(page)?.[1];

  async function makeLink(browser = runner): Promise<string> {
    await browser.get('/account');
    const res = await browser.post('/account/calendar');
    expect(res.status).toBe(200);
    return addressIn(await res.text()) ?? '';
  }

  const feed = async (address: string) => (await fetch(address)).status;

  it('offers only to make one while there is none', async () => {
    const page = await (await runner.get('/account')).text();
    expect(page).toContain('<h2 id="calendar">Calendar link</h2>');
    expect(page).toContain(
      'Anyone with the link can see your sessions, and when and how far you ran.',
    );
    expect(page).toMatch(/<p>\s*If the calendar is turned on in the iPhone app, turn it off there/);
    expect(page).toContain(MAKE);
    expect(page).toContain('Make a link');
    expect(page).not.toContain(REMOVE);
    expect(page).not.toMatch(/Replace the link|You made a link|Copy|<script/);
  });

  it('shows a new address once, in a field that can be selected without the script', async () => {
    const address = await makeLink();
    const page = runner.lastPage;
    expect(address).toMatch(/^http:\/\/localhost:\d+\/calendar\/[\w-]{43}\.ics$/);
    expect(await feed(address)).toBe(200);
    expect(/<input[^>]*\/calendar\/[^>]*>/.exec(page)?.[0]).toMatch(/type="text"[^>]* readonly/);
    expect(page).toContain('Copy it now: it is shown only once.');
    expect(page).toMatch(/<button[^>]* hidden>\s*Copy\s*<\/button>/);
    expect(page).toContain('<script src="/copy.js" defer></script>');

    server.clock.set(new Date('2026-12-21T09:30:00Z'));
    const later = await (await runner.get('/account')).text();
    expect(addressIn(later)).toBeUndefined();
    expect(later).not.toContain(/calendar\/([\w-]{43})/.exec(address)?.[1]);
    expect(later).toContain('You made a link on 2026-12-20 08:00 UTC.');
    expect(later).toContain('the old one stops working at once.');
    expect(later).toContain('Replace the link');
    expect(later).toContain('Remove the link');
    expect(later).not.toMatch(/Make a link|<script/);
  });

  it('replaces the address, and the old one stops working at once', async () => {
    const old = await makeLink();
    const next = await makeLink();
    expect(next).not.toBe(old);
    expect(await feed(old)).toBe(404);
    expect(await feed(next)).toBe(200);
  });

  it('removes it and says so', async () => {
    const address = await makeLink();
    const adminAddress = await makeLink(admin);
    const res = await runner.post('/account/calendar/remove');
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('/account?done=calendar');
    expect(await feed(address)).toBe(404);
    expect(await feed(adminAddress)).toBe(200);
    const page = await (await runner.get('/account?done=calendar')).text();
    expect(page).toContain('<p role="status">The calendar link no longer works.</p>');
    expect(page).toContain('Make a link');
  });

  it.each([
    ['without the form token', { noToken: true }],
    ['from another site', { origin: 'https://evil.example' }],
    ['without an origin', { origin: null }],
  ])('changes nothing for a post %s', async (_, opts) => {
    await runner.get('/account');
    expect((await runner.post('/account/calendar', {}, opts)).status).toBe(403);
    expect(count(server.db, 'calendar_links')).toBe(0);
    const address = await makeLink();
    for (const path of ['/account/calendar', '/account/calendar/remove']) {
      await runner.get('/account');
      expect((await runner.post(path, {}, opts)).status).toBe(403);
    }
    expect(await feed(address)).toBe(200);
  });

  /** A post whose body ends only after `between`, which runs once the server knows the session. */
  async function postAround(path: string, between: () => void) {
    await runner.get('/account');
    const token = /name="token" value="([^"]*)"/.exec(runner.lastPage)?.[1] ?? '';
    const body = new URLSearchParams({ token }).toString();
    const at = new Date('2026-12-20T09:00:00Z');
    server.clock.set(at);
    const seen = () =>
      server.db.prepare('SELECT last_active_at FROM accounts WHERE id = ?').get(runnerId);
    return new Promise<{ status: number | undefined; location: string | undefined }>(
      (resolve, reject) => {
        const req = request(server.url + path, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            'Content-Length': body.length,
            Origin: server.url,
            Cookie: `plansays_session=${runner.cookie}`,
          },
        });
        req.on('response', (res) => {
          res.resume();
          resolve({ status: res.statusCode, location: res.headers.location });
        });
        req.on('error', reject);
        req.write(body.slice(0, 1));
        vi.waitFor(() => expect(seen()).toEqual({ last_active_at: at.toISOString() })).then(() => {
          between();
          req.end(body.slice(1));
        }, reject);
      },
    );
  }
  const endSessions = () =>
    server.db.prepare('DELETE FROM sessions WHERE account_id = ?').run(runnerId);

  it('makes no link for a session that ended while the post was on its way', async () => {
    const answer = await postAround('/account/calendar', endSessions);
    expect(answer).toEqual({ status: 303, location: '/signin' });
    expect(count(server.db, 'calendar_links')).toBe(0);
  });

  it('keeps the link when the session ended while its removal was on its way', async () => {
    const address = await makeLink();
    const answer = await postAround('/account/calendar/remove', endSessions);
    expect(answer).toEqual({ status: 303, location: '/signin' });
    expect(await feed(address)).toBe(200);
  });

  it('goes to the account page from the address a new link is shown at', async () => {
    const res = await runner.get('/account/calendar?ui_locales=hu-HU');
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('/account?ui_locales=hu-HU');
  });

  it('sends a signed-out visitor to sign-in', async () => {
    for (const path of ['/account/calendar', '/account/calendar/remove']) {
      const res = await new Browser(server).post(path);
      expect(res.headers.get('location')).toBe('/signin');
    }
    expect(count(server.db, 'calendar_links')).toBe(0);
  });

  it('keeps the link when the runner changes the password', async () => {
    const address = await makeLink();
    const change = { current: RUNNER.password, password: 'a new runner password' };
    expect((await runner.post('/account/password', change)).status).toBe(303);
    expect(await feed(address)).toBe(200);
  });
});
