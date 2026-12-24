import { createServer, type Server } from 'node:http';
import { connect, type AddressInfo } from 'node:net';
import { html } from './html.js';
import {
  MAX_BODY_BYTES,
  MAX_FORM_BYTES,
  MAX_UPLOAD_BYTES,
  Router,
  htmlReply,
  json,
  type LogLine,
} from './http.js';

let server: Server;
let base: string;
let logs: LogLine[];
let failLog = false;

beforeEach(async () => {
  logs = [];
  const router = new Router();
  router.post('/echo', async (req) => json(200, { got: await req.json() }));
  router.post('/big', async (req) => json(200, { got: await req.json(MAX_UPLOAD_BYTES) }));
  router.post('/form', async (req) => json(200, { name: (await req.form()).get('name') }));
  router.get('/page', () => htmlReply(200, html`<p>hi</p>`));
  router.get('/items/:id', (req) => json(200, { id: req.params['id'] }));
  router.get('/mine', (req) => {
    req.account = 7;
    return json(200, {});
  });
  router.post('/twice', async (req) => {
    await req.json();
    await req.json();
    return json(200, {});
  });
  router.get('/bad-header', () => json(200, {}, { Location: '/a\nSet-Cookie: x=1' }));
  router.get('/boom', () => {
    throw new TypeError('secret detail');
  });
  server = createServer(
    router.listener((line) => {
      if (failLog) throw new RangeError('the log is full');
      logs.push(line);
    }),
  );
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

/**
 * Sends a raw request head, then `body.chunk` up to `body.count` times (as fast as the socket
 * takes it), and resolves with what came back once the server closes the socket.
 */
function rawExchange(head: string, body?: { chunk: string; count: number }) {
  return new Promise<{ response: string; sentChunks: number }>((resolve) => {
    const socket = connect(Number(new URL(base).port), '127.0.0.1');
    let response = '';
    let sentChunks = 0;
    socket.on('data', (d) => (response += d.toString()));
    // The server may reset the connection while the client is still sending.
    socket.on('error', () => undefined);
    socket.on('close', () => resolve({ response, sentChunks }));
    const sendMore = () => {
      while (body && sentChunks < body.count && !socket.destroyed) {
        sentChunks++;
        if (!socket.write(body.chunk)) return socket.once('drain', sendMore);
      }
    };
    socket.write(head, sendMore);
  });
}

describe('request bodies', () => {
  it('reads a JSON body', async () => {
    const res = await postJson('/echo', '{"a":1}', 'application/json; charset=utf-8');
    expect(await res.json()).toEqual({ got: { a: 1 } });
  });

  it('answers malformed JSON with 400 invalid and a message', async () => {
    const res = await postJson('/echo', '{"a":');
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ status: 'invalid', message: 'The body is not JSON' });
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

  it('accepts a form of 64 KiB and answers a larger one with 413', async () => {
    const form = (bytes: number) => `name=${'a'.repeat(bytes - 5)}`;
    expect(MAX_FORM_BYTES).toBe(64 * 1024);
    const ok = await postJson('/form', form(MAX_FORM_BYTES), 'application/x-www-form-urlencoded');
    expect(ok.status).toBe(200);
    const res = await postJson(
      '/form',
      form(MAX_FORM_BYTES + 1),
      'application/x-www-form-urlencoded',
    );
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({ status: 'tooLarge' });
  });

  it('accepts a body of exactly 8 MB', async () => {
    const body = JSON.stringify('x'.repeat(MAX_BODY_BYTES - 2));
    const res = await postJson('/echo', body);
    expect(res.status).toBe(200);
  });

  it('lets a route raise the cap for its own body', async () => {
    const body = JSON.stringify('x'.repeat(MAX_BODY_BYTES + 1));
    expect((await postJson('/echo', body)).status).toBe(413);
    expect((await postJson('/big', body)).status).toBe(200);
  });

  it('answers a declared length over 8 MB with 413 at once and closes the connection', async () => {
    // No body is sent: a server that waited for it would never close, and the test would time out
    const { response } = await rawExchange(
      'POST /echo HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\n' +
        `Content-Length: ${MAX_BODY_BYTES + 1}\r\n\r\n`,
    );
    expect(response).toMatch(/^HTTP\/1\.1 413 /);
    expect(response).toMatch(/connection: close/i);
    expect(response).toContain('{"status":"tooLarge"}');
    expect((await postJson('/echo', '1')).status).toBe(200);
  });

  it('answers a streamed body crossing 8 MB with 413 and closes the connection', async () => {
    const chunk = `100000\r\n${' '.repeat(0x100000)}\r\n`;
    // 64 MiB offered: the server must close long before the client gets through it.
    const { response, sentChunks } = await rawExchange(
      'POST /echo HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\n' +
        'Transfer-Encoding: chunked\r\n\r\n',
      { chunk, count: 64 },
    );
    expect(response).toMatch(/^HTTP\/1\.1 413 /);
    expect(response).toContain('{"status":"tooLarge"}');
    expect(sentChunks).toBeLessThan(64);
    expect((await postJson('/echo', '1')).status).toBe(200);
  });

  it('refuses reading one body twice instead of waiting forever', async () => {
    const res = await postJson('/twice', '{}');
    expect(res.status).toBe(500);
    expect(logs[0]).toMatchObject({ status: 500, error: 'Error' });
  });
});

describe('responses', () => {
  it('sends Content-Type and nosniff on every answer', async () => {
    for (const res of [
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

  it('sends a same-origin referrer policy with HTML so its forms carry an Origin', async () => {
    // With no-referrer, browsers send `Origin: null` on a form post and the origin check fails.
    const res = await fetch(`${base}/page`);
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('referrer-policy')).toBe('same-origin');
  });

  it('sends the content security policy with HTML', async () => {
    const res = await fetch(`${base}/page`);
    expect(res.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(res.headers.get('content-security-policy')).toBe(
      "default-src 'self'; form-action 'self'; frame-ancestors 'none'",
    );
    expect(await res.text()).toBe('<p>hi</p>');
  });

  it('answers a header Node refuses with 500 and keeps serving', async () => {
    const res = await fetch(`${base}/bad-header`);
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ status: 'error' });
    expect(logs[0]).toMatchObject({ path: '/bad-header', status: 500, error: 'TypeError' });
    expect((await fetch(`${base}/page`)).status).toBe(200);
  });

  it('answers HEAD like GET without a body', async () => {
    const res = await fetch(`${base}/page`, { method: 'HEAD' });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-security-policy')).toBeTruthy();
    expect(await res.text()).toBe('');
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

  it.each([
    ['/calendar/s3cret.ics', '/calendar/…'],
    ['/calendar/s3cret', '/calendar/…'],
    ['/calendar/s3cret.ics/', '/calendar/…'],
    ['/calendar//s3cret.ics', '/calendar/…'],
    ['/calendar/s3cret.ics?a=1', '/calendar/…'],
    ['/Calendar/s3cret.ics', '/calendar/…'],
    ['/calendar%2Fs3cret.ics', '/calendar/…'],
    ['/run/calendar/s3cret.ics', '/run/calendar/…'],
    ['/assets/calendar-1.js', '/assets/calendar-1.js'],
  ])('leaves out the secret of a calendar address: %s', async (target, path) => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    for (const method of ['GET', 'POST']) {
      logs = [];
      await fetch(base + target, { method });
      expect(logs.map((line) => line.path)).toEqual([path]);
      failLog = true;
      await fetch(base + target, { method }).catch(() => undefined);
      failLog = false;
      expect(error).toHaveBeenLastCalledWith(
        `Could not answer or log ${method} ${path}: RangeError`,
      );
    }
    error.mockRestore();
  });
});
