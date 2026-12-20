import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { html } from './html.js';
import { MAX_BODY_BYTES, Router, htmlReply, json, type LogLine } from './http.js';

let server: Server;
let base: string;
let logs: LogLine[];

beforeEach(async () => {
  logs = [];
  const router = new Router();
  router.post('/echo', async (req) => json(200, { got: await req.json() }));
  router.post('/form', async (req) => json(200, { name: (await req.form()).get('name') }));
  router.get('/page', () => htmlReply(200, html`<p>hi</p>`));
  router.get('/items/:id', (req) => json(200, { id: req.params['id'] }));
  router.get('/mine', (req) => {
    req.account = 7;
    return json(200, {});
  });
  router.get('/boom', () => {
    throw new TypeError('secret detail');
  });
  server = createServer(router.listener((line) => logs.push(line)));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

const postJson = (path: string, body: string, type = 'application/json') =>
  fetch(base + path, { method: 'POST', headers: { 'Content-Type': type }, body });

describe('routing', () => {
  it('answers an unknown route with 404 notFound as JSON', async () => {
    const res = await fetch(`${base}/nowhere`);
    expect(res.status).toBe(404);
    expect(res.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(await res.json()).toEqual({ status: 'notFound' });
  });

  it('answers a known path with the wrong method with 405', async () => {
    const res = await fetch(`${base}/echo`);
    expect(res.status).toBe(405);
    expect(res.headers.get('allow')).toBe('POST');
    expect(await res.json()).toEqual({ status: 'methodNotAllowed' });
  });

  it('passes decoded path parameters', async () => {
    const res = await fetch(`${base}/items/a%20b`);
    expect(await res.json()).toEqual({ id: 'a b' });
  });

  it('refuses a path parameter that is not valid percent-encoding', async () => {
    const res = await fetch(`${base}/items/%E0%A4%A`);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ status: 'invalid' });
  });
});

describe('request bodies', () => {
  it('reads a JSON body', async () => {
    const res = await postJson('/echo', '{"a":1}', 'application/json; charset=utf-8');
    expect(await res.json()).toEqual({ got: { a: 1 } });
  });

  it('answers malformed JSON with 400 invalid', async () => {
    const res = await postJson('/echo', '{"a":');
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ status: 'invalid' });
  });

  it('answers a JSON route given text/plain with 415', async () => {
    const res = await postJson('/echo', '{"a":1}', 'text/plain');
    expect(res.status).toBe(415);
    expect(await res.json()).toEqual({ status: 'unsupportedType' });
  });

  it('reads a form body and refuses JSON on a form route', async () => {
    const ok = await postJson('/form', 'name=a+b%26c', 'application/x-www-form-urlencoded');
    expect(await ok.json()).toEqual({ name: 'a b&c' });
    expect((await postJson('/form', '{}')).status).toBe(415);
  });

  it('answers a body over 8 MB with 413 tooLarge and keeps serving', async () => {
    const res = await postJson('/echo', 'x'.repeat(MAX_BODY_BYTES + 1));
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({ status: 'tooLarge' });
    const next = await postJson('/echo', '{"a":1}');
    expect(await next.json()).toEqual({ got: { a: 1 } });
  });

  it('accepts a body of exactly 8 MB', async () => {
    const body = JSON.stringify('x'.repeat(MAX_BODY_BYTES - 2));
    const res = await postJson('/echo', body);
    expect(res.status).toBe(200);
  });

  it('answers a streamed body over 8 MB with 413 and keeps serving', async () => {
    const chunk = new Uint8Array(1024 * 1024).fill(32);
    let sent = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sent > MAX_BODY_BYTES) controller.close();
        else {
          sent += chunk.length;
          controller.enqueue(chunk);
        }
      },
    });
    const res = await fetch(`${base}/echo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: stream,
      duplex: 'half',
    } as RequestInit);
    expect(res.status).toBe(413);
    expect((await postJson('/echo', '1')).status).toBe(200);
  });
});

describe('responses', () => {
  it('sends Content-Type and nosniff on every answer', async () => {
    for (const res of [
      await fetch(`${base}/page`),
      await fetch(`${base}/nowhere`),
      await postJson('/echo', '{'),
      await fetch(`${base}/boom`),
    ]) {
      expect(res.headers.get('content-type')).toBeTruthy();
      expect(res.headers.get('x-content-type-options')).toBe('nosniff');
      expect(res.headers.get('cache-control')).toBe('no-store');
      expect(res.headers.get('referrer-policy')).toBe('no-referrer');
    }
  });

  it('sends the content security policy with HTML', async () => {
    const res = await fetch(`${base}/page`);
    expect(res.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(res.headers.get('content-security-policy')).toBe(
      "default-src 'self'; form-action 'self'; frame-ancestors 'none'",
    );
    expect(await res.text()).toBe('<p>hi</p>');
  });

  it('answers an unexpected error with 500 without its message', async () => {
    const res = await fetch(`${base}/boom`);
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ status: 'error' });
  });
});

describe('logging', () => {
  it('logs method, path without query, status and time, and no body', async () => {
    await postJson('/echo?code=secret', '{"password":"hunter2hunter2"}');
    expect(logs).toHaveLength(1);
    const [line] = logs;
    if (!line) throw new Error('no log line');
    expect(Object.keys(line).sort()).toEqual(['method', 'ms', 'path', 'status']);
    expect(line).toMatchObject({ method: 'POST', path: '/echo', status: 200 });
    expect(line.ms).toBeGreaterThanOrEqual(0);
    expect(JSON.stringify(logs)).not.toMatch(/secret|hunter2/);
  });

  it('logs the account a handler served', async () => {
    await fetch(`${base}/mine`);
    expect(logs[0]).toMatchObject({ path: '/mine', account: 7 });
  });

  it('logs an unexpected error by name only', async () => {
    await fetch(`${base}/boom`);
    expect(logs[0]).toMatchObject({ status: 500, error: 'TypeError' });
    expect(JSON.stringify(logs)).not.toContain('secret detail');
  });
});
