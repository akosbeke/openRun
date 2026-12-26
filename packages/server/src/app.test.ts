import { SYNC_VERSION } from '@plansays/training';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { startTestServer, type TestServer } from './test-helpers.js';

let server: TestServer;

beforeEach(async () => {
  server = await startTestServer({ now: new Date('2026-12-20T08:00:00Z') });
});

afterEach(async () => {
  await server.close();
});

describe('the app', () => {
  it('health names the server as Plan Says Run', async () => {
    const res = await fetch(`${server.url}/health`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      status: 'ok',
      app: 'plansays',
      server: SYNC_VERSION,
      version: '1.2.3+28247f5b',
    });
    expect(server.logs).toEqual([
      { method: 'GET', path: '/health', status: 200, ms: expect.any(Number) },
    ]);
  });

  it('answers an unknown route with 404 notFound', async () => {
    const res = await fetch(`${server.url}/api/nothing`);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ status: 'notFound' });
  });

  it('serves the stylesheet the pages link', async () => {
    const res = await fetch(`${server.url}/style.css`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/css; charset=utf-8');
  });

  it('serves the script of the copy button', async () => {
    const res = await fetch(`${server.url}/copy.js`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/javascript; charset=utf-8');
  });

  it('runs on a fresh database at a localhost address', async () => {
    expect(server.url).toMatch(/^http:\/\/localhost:\d+$/);
    expect(server.db.prepare('SELECT COUNT(*) AS n FROM accounts').get()).toEqual({ n: 0 });
  });
});

describe('createApp', () => {
  it('limits how long one request may take to 60 seconds', () => {
    const app = createApp({
      config: loadConfig({ PUBLIC_URL: 'http://localhost:8080' }),
      db: server.db,
      clock: () => new Date(),
      log: () => undefined,
      version: '1.2.3',
    });
    expect(app.requestTimeout).toBe(60_000);
  });
});
