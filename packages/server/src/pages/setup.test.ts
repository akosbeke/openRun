import { issueSetupCode } from '../invites.js';
import {
  ADMIN,
  Browser,
  count,
  holdableHasher,
  startTestServer,
  type TestServer,
} from '../test-helpers.js';

let server: TestServer;

beforeEach(async () => {
  server = await startTestServer({ now: new Date('2026-12-20T08:00:00Z') });
});

afterEach(async () => {
  await server.close();
});

describe('the setup link', () => {
  it('answers a 404 page without the code or with a wrong one, and creates no account', async () => {
    const browser = new Browser(server);
    for (const path of ['/setup', '/setup?code=wrong']) {
      const res = await browser.get(path);
      expect(res.status).toBe(404);
      expect(res.headers.get('content-type')).toBe('text/html; charset=utf-8');
    }
    const res = await browser.post('/setup', { code: 'wrong', ...ADMIN });
    expect(res.status).toBe(404);
    expect(count(server.db, 'accounts')).toBe(0);
  });

  it('creates the first account as the admin and signs it in', async () => {
    const browser = new Browser(server);
    const form = await browser.get(`/setup?code=${server.setupCode}`);
    expect(form.status).toBe(200);
    expect(await form.text()).toContain('<form method="post" action="/setup">');
    const res = await browser.post('/setup', { code: server.setupCode, ...ADMIN });
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('/admin');
    expect(browser.cookie).toBeDefined();
    expect(server.db.prepare('SELECT name, is_admin FROM accounts').all()).toEqual([
      { name: 'Admin', is_admin: 1 },
    ]);
    expect((await browser.get('/admin')).status).toBe(200);
  });

  it('works once', async () => {
    const browser = new Browser(server);
    await browser.post('/setup', { code: server.setupCode, ...ADMIN });
    const other = new Browser(server);
    expect((await other.get(`/setup?code=${server.setupCode}`)).status).toBe(404);
    const res = await other.post('/setup', {
      code: server.setupCode,
      name: 'Second',
      password: 'second password',
    });
    expect(res.status).toBe(404);
    expect(count(server.db, 'accounts')).toBe(1);
  });

  it('creates one account when it is posted twice at once', async () => {
    const held = holdableHasher();
    await server.close();
    server = await startTestServer({ now: new Date('2026-12-20T08:00:00Z'), hasher: held.hasher });
    held.hold();
    const posts = ['First', 'Second'].map((name) =>
      new Browser(server).post('/setup', {
        code: server.setupCode,
        name,
        password: ADMIN.password,
      }),
    );
    await vi.waitFor(() => expect(held.started()).toBe(2));
    held.release();
    const answers = await Promise.all(posts);
    expect(answers.map((r) => r.status).sort()).toEqual([303, 404]);
    expect(count(server.db, 'accounts')).toBe(1);
    expect(count(server.db, 'invites', "kind = 'setup' AND used_at IS NOT NULL")).toBe(1);
  });

  it('stops working when a restart prints a new code', async () => {
    const newCode = issueSetupCode(server.db, server.clock.now());
    const browser = new Browser(server);
    expect((await browser.get(`/setup?code=${server.setupCode}`)).status).toBe(404);
    expect((await browser.post('/setup', { code: server.setupCode, ...ADMIN })).status).toBe(404);
    expect((await browser.post('/setup', { code: newCode, ...ADMIN })).status).toBe(303);
  });

  it('refuses a password of 9 characters and keeps the code', async () => {
    const browser = new Browser(server);
    const res = await browser.post('/setup', {
      code: server.setupCode,
      name: 'Admin',
      password: '123456789',
    });
    expect(res.status).toBe(400);
    expect(await res.text()).toContain('at least 10 characters');
    expect(count(server.db, 'accounts')).toBe(0);
    expect((await browser.post('/setup', { code: server.setupCode, ...ADMIN })).status).toBe(303);
  });

  it('refuses an empty name', async () => {
    const res = await new Browser(server).post('/setup', {
      code: server.setupCode,
      name: '  ',
      password: 'long enough password',
    });
    expect(res.status).toBe(400);
    expect(await res.text()).toContain('Choose a username.');
    expect(count(server.db, 'accounts')).toBe(0);
  });

  it('asks for a username and says it is unique', async () => {
    const page = await (await new Browser(server).get(`/setup?code=${server.setupCode}`)).text();
    expect(page).toContain('<label for="name">Username</label>');
    expect(page).toContain(
      'You sign in with this. It can&#39;t be the same as another runner&#39;s.',
    );
  });

  it('refuses a post from another site', async () => {
    const res = await new Browser(server).post(
      '/setup',
      { code: server.setupCode, ...ADMIN },
      { origin: 'https://evil.example' },
    );
    expect(res.status).toBe(403);
    expect(count(server.db, 'accounts')).toBe(0);
  });

  it('refuses wrong codes after 5 tries from one address, even the right one', async () => {
    const browser = new Browser(server);
    for (let i = 0; i < 5; i++) await browser.get(`/setup?code=wrong${i}`);
    expect((await browser.get(`/setup?code=${server.setupCode}`)).status).toBe(429);
    expect((await browser.post('/setup', { code: server.setupCode, ...ADMIN })).status).toBe(429);
    server.clock.set(new Date('2026-12-20T08:15:00Z'));
    expect((await browser.post('/setup', { code: server.setupCode, ...ADMIN })).status).toBe(303);
  });
});
