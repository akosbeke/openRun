import {
  Browser,
  count,
  createInvite,
  setUpAdmin,
  signUpRunner,
  startTestServer,
  type TestServer,
} from '../test-helpers.js';
import { TRAINING, TRAINING_TABLES, seedTraining } from './seed.test-helpers.js';

const START = new Date('2026-12-20T08:00:00Z');
const RUNNER = { name: '<i>Runner</i>', password: 'runner password' };

let server: TestServer;
let admin: Browser;
let runner: Browser;
let runnerId: number;
let adminId: number;

beforeEach(async () => {
  server = await startTestServer({ now: START });
  admin = await setUpAdmin(server);
  runner = await signUpRunner(server, admin, RUNNER);
  const id = (name: string) =>
    (server.db.prepare('SELECT id FROM accounts WHERE name = ?').get(name) as { id: number }).id;
  runnerId = id(RUNNER.name);
  adminId = id('Admin');
});

afterEach(async () => {
  await server.close();
});

describe('the admin page', () => {
  it('lists accounts with name, created, last active and disabled, escaped', async () => {
    server.clock.set(new Date('2026-12-22T10:05:00Z'));
    await runner.get('/account');
    const page = await (await admin.get('/admin')).text();
    expect(page).toContain('<th>Username</th>');
    expect(page).toContain('&lt;i&gt;Runner&lt;/i&gt;');
    expect(page).not.toContain('<i>Runner</i>');
    expect(page).toContain('2026-12-20 08:00');
    expect(page).toContain('2026-12-22 10:05');
  });

  it('names the product version', async () => {
    const page = await (await admin.get('/admin')).text();
    expect(page).toContain('Plan Says Run 1.2.3+28247f5b');
  });

  it('is not found for a runner', async () => {
    expect((await runner.get('/admin')).status).toBe(404);
    for (const path of [
      `/admin/accounts/${adminId}/reset`,
      `/admin/accounts/${adminId}/disable`,
      `/admin/accounts/${adminId}/delete`,
    ]) {
      await runner.get('/account');
      expect((await runner.post(path)).status).toBe(404);
    }
    expect(count(server.db, 'accounts', 'disabled = 0')).toBe(2);
    expect(count(server.db, 'invites', "kind = 'reset'")).toBe(0);
  });

  it('lists unused invites and can revoke one', async () => {
    await createInvite(admin);
    const page = await (await admin.get('/admin')).text();
    expect(page).toContain('2026-12-22 08:00');
    const id = (
      server.db
        .prepare("SELECT id FROM invites WHERE kind = 'invite' AND used_at IS NULL")
        .get() as {
        id: number;
      }
    ).id;
    expect(page).toContain(`action="/admin/invites/${id}/revoke"`);
    expect((await admin.post(`/admin/invites/${id}/revoke`)).status).toBe(303);
    expect(count(server.db, 'invites', `id = ${id}`)).toBe(0);
  });

  it('disables an account, ending its sessions', async () => {
    await admin.get('/admin');
    expect((await admin.post(`/admin/accounts/${runnerId}/disable`)).status).toBe(303);
    expect(count(server.db, 'accounts', `id = ${runnerId} AND disabled = 1`)).toBe(1);
    expect(count(server.db, 'sessions', `account_id = ${runnerId}`)).toBe(0);
    expect(await (await admin.get('/admin')).text()).toContain('Disabled');
  });

  it('deletes an account and all of its rows', async () => {
    seedTraining(server.db, runnerId);
    seedTraining(server.db, adminId);
    await admin.get('/admin');
    expect((await admin.post(`/admin/accounts/${runnerId}/delete`)).status).toBe(303);
    expect(count(server.db, 'accounts', `id = ${runnerId}`)).toBe(0);
    for (const table of TRAINING_TABLES) {
      expect(count(server.db, table, `account_id = ${runnerId}`), table).toBe(0);
      expect(count(server.db, table, `account_id = ${adminId}`), table).toBeGreaterThan(0);
    }
  });

  it('does not disable or delete the admin', async () => {
    for (const action of ['disable', 'delete']) {
      await admin.get('/admin');
      expect((await admin.post(`/admin/accounts/${adminId}/${action}`)).status).toBe(400);
    }
    expect(count(server.db, 'accounts', 'disabled = 0')).toBe(2);
  });

  it('answers 404 for an account or invite that does not exist', async () => {
    for (const path of [
      '/admin/accounts/999/reset',
      '/admin/accounts/999/disable',
      '/admin/accounts/abc/delete',
      '/admin/invites/999/revoke',
    ]) {
      await admin.get('/admin');
      expect((await admin.post(path)).status, path).toBe(404);
    }
  });
});

describe('the admin', () => {
  it('never sees training', async () => {
    seedTraining(server.db, runnerId);
    const prepare = vi.spyOn(server.db, 'prepare');
    const page = await (await admin.get('/admin')).text();
    for (const value of Object.values(TRAINING)) expect(page).not.toContain(value);

    await createInvite(admin);
    const inviteId = (
      server.db
        .prepare("SELECT id FROM invites WHERE kind = 'invite' AND used_at IS NULL")
        .get() as {
        id: number;
      }
    ).id;
    const routes = [
      `/admin/invites/${inviteId}/revoke`,
      `/admin/accounts/${runnerId}/reset`,
      `/admin/accounts/${runnerId}/disable`,
      `/admin/accounts/${runnerId}/delete`,
    ];
    for (const path of routes) {
      const pageBefore = await (await admin.get('/admin')).text();
      for (const value of Object.values(TRAINING)) expect(pageBefore).not.toContain(value);
      const res = await admin.post(path);
      expect(res.status, path).toBeLessThan(400);
      const answer = await res.text();
      for (const value of Object.values(TRAINING)) expect(answer).not.toContain(value);
    }

    const statements = prepare.mock.calls.map(([sql]) => sql);
    expect(statements.length).toBeGreaterThan(10);
    expect(statements.filter((sql) => /\b(documents|operations|tracks)\b/i.test(sql))).toEqual([]);
    expect(count(server.db, 'documents')).toBe(0);
  });
});
