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
         VALUES (?, 'k2', '<b>Watch</b>', 'openrun-app', ?, '2026-12-21T09:30:00.000Z')`,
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
         VALUES (?, 'k3', 'Admin iPad', 'openrun-app', ?)`,
      )
      .run(adminId, START.toISOString());
    const page = await (await runner.get('/account')).text();
    expect(page).toContain('iPhone');
    expect(page).toContain('&lt;b&gt;Watch&lt;/b&gt;');
    expect(page).toContain('2026-12-21 09:30');
    expect(page).not.toContain('Admin iPad');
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
    expect(await (await runner.get('/account')).text()).not.toContain('iPhone');
  });

  it('deletes the runner’s account with the password, and all of its rows', async () => {
    seedTraining(server.db, runnerId);
    const adminId = (
      server.db.prepare('SELECT id FROM accounts WHERE is_admin = 1').get() as {
        id: number;
      }
    ).id;
    seedTraining(server.db, adminId);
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
  });

  it('does not let the admin delete their own account', async () => {
    await admin.get('/account');
    const res = await admin.post('/account/delete', { password: ADMIN.password });
    expect(res.status).toBe(400);
    expect(count(server.db, 'accounts')).toBe(2);
  });
});
