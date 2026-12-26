import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request, type IncomingHttpHeaders } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { ConfigError } from './config.js';
import { Browser, setUpAdmin, startTestServer, type TestServer } from './test-helpers.js';
import { configuredWebApp, loadWebApp } from './webApp.js';

const INLINE = "\n      document.title = 'é';\n    ";
const INDEX = `<!doctype html>
<html>
  <head>
    <script>${INLINE}</script>
    <script type="module" crossorigin src="/assets/index-1.js"></script>
  </head>
  <body><script data-src="x">go()</script></body>
</html>
`;
const FONT = Buffer.from([0, 255, 254, 13, 10, 128]);
const FILES: Record<string, string | Buffer> = {
  'index.html': INDEX,
  'favicon.svg': '<svg/>',
  'apple-touch-icon.png': FONT,
  'assets/index-1.js': 'console.log(1);',
  'assets/index-1.css': 'body{}',
  'assets/data-1.json': '{}',
  'assets/inter-1.woff': FONT,
  'assets/inter-1.woff2': FONT,
};

const folders: string[] = [];

function folder(files: Record<string, string | Buffer>): string {
  const dir = mkdtempSync(join(tmpdir(), 'plansays-web-app-'));
  folders.push(dir);
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), content);
  }
  return dir;
}

let server: TestServer;

afterEach(() => {
  for (const dir of folders.splice(0)) rmSync(dir, { recursive: true });
});

interface Raw {
  status: number;
  headers: IncomingHttpHeaders;
  body: Buffer;
}

/** A request whose path and encoding go out exactly as given, which fetch would change. */
function rawGet(
  path: string,
  { method = 'GET', headers = {} }: { method?: string; headers?: Record<string, string> } = {},
): Promise<Raw> {
  return new Promise((resolve, reject) => {
    const { hostname, port } = new URL(server.url);
    request({ hostname, port, path, method, headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => chunks.push(chunk));
      res.on('end', () =>
        resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks) }),
      );
    })
      .on('error', reject)
      .end();
  });
}

const cookie = (browser: Browser) => ({ Cookie: `plansays_session=${browser.cookie}` });
const sha256 = (text: string) => `'sha256-${createHash('sha256').update(text).digest('base64')}'`;

describe('a server with the web view', () => {
  let admin: Browser;

  beforeEach(async () => {
    server = await startTestServer({ webAppDir: folder(FILES) });
    admin = await setUpAdmin(server);
  });

  afterEach(async () => {
    await server.close();
  });

  it('gives the page to a signed-in runner, and never lets it be stored', async () => {
    const res = await rawGet('/', { headers: cookie(admin) });
    expect(res.status).toBe(200);
    expect(res.body.toString()).toBe(INDEX);
    expect(res.headers).toMatchObject({
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'referrer-policy': 'same-origin',
      'x-content-type-options': 'nosniff',
    });
  });

  it('allows only its own scripts and the page’s inline ones, by hash', async () => {
    const res = await rawGet('/', { headers: cookie(admin) });
    expect(res.headers['content-security-policy']).toBe(
      [
        "default-src 'self'",
        `script-src 'self' ${sha256(INLINE)} ${sha256('go()')}`,
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob:",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
        "frame-ancestors 'none'",
      ].join('; '),
    );
  });

  it('sends a signed-out visitor to sign-in and back to the page', async () => {
    const visitor = new Browser(server);
    const res = await visitor.get('/');
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('/signin?next=/');
    await visitor.get('/signin?next=/');
    const signedIn = await visitor.post('/signin', {
      name: 'Admin',
      password: 'admin password 1',
      next: '/',
    });
    expect(signedIn.headers.get('location')).toBe('/');
    expect((await visitor.get('/')).status).toBe(200);
  });

  it('sends a disabled account to sign-in', async () => {
    server.db.prepare('UPDATE accounts SET disabled = 1').run();
    expect((await admin.get('/')).status).toBe(303);
  });

  it('gives its files to anyone, with their types', async () => {
    const types = {
      '/favicon.svg': 'image/svg+xml',
      '/apple-touch-icon.png': 'image/png',
      '/assets/index-1.js': 'text/javascript; charset=utf-8',
      '/assets/index-1.css': 'text/css; charset=utf-8',
      '/assets/data-1.json': 'application/json; charset=utf-8',
      '/assets/inter-1.woff': 'font/woff',
      '/assets/inter-1.woff2': 'font/woff2',
    };
    for (const [path, type] of Object.entries(types)) {
      const res = await rawGet(path);
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toBe(type);
      expect(res.body).toEqual(Buffer.from(FILES[path.slice(1)] ?? ''));
      expect(res.headers['cache-control']).toBe(
        path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-store',
      );
    }
  });

  it('compresses text for a browser that accepts gzip', async () => {
    for (const accept of ['gzip', 'br, GZIP;q=0.5', 'gzip, deflate, br']) {
      const headers = { 'Accept-Encoding': accept };
      const js = await rawGet('/assets/index-1.js', { headers });
      expect(js.headers).toMatchObject({ 'content-encoding': 'gzip', vary: 'Accept-Encoding' });
      expect(js.headers['content-length']).toBe(String(js.body.length));
      expect(gunzipSync(js.body).toString()).toBe('console.log(1);');
    }
    const page = await rawGet('/', { headers: { ...cookie(admin), 'Accept-Encoding': 'gzip' } });
    expect(gunzipSync(page.body).toString()).toBe(INDEX);
  });

  it('sends text as it is to a browser that does not accept gzip', async () => {
    for (const headers of [{}, { 'Accept-Encoding': 'br' }, { 'Accept-Encoding': 'gzip;q=0' }]) {
      const res = await rawGet('/assets/index-1.js', { headers });
      expect(res.headers['content-encoding']).toBeUndefined();
      // A shared cache must keep the two apart
      expect(res.headers.vary).toBe('Accept-Encoding');
      expect(res.body.toString()).toBe('console.log(1);');
    }
  });

  it('never compresses an image or a font', async () => {
    const res = await rawGet('/assets/inter-1.woff2', { headers: { 'Accept-Encoding': 'gzip' } });
    expect(res.headers['content-encoding']).toBeUndefined();
    expect(res.headers.vary).toBeUndefined();
    expect(res.body).toEqual(FONT);
  });

  it('answers HEAD with the headers only', async () => {
    for (const path of ['/', '/assets/index-1.js']) {
      const get = await rawGet(path, { headers: cookie(admin) });
      const head = await rawGet(path, { method: 'HEAD', headers: cookie(admin) });
      expect(head.status).toBe(200);
      expect(head.headers['content-length']).toBe(get.headers['content-length']);
      expect(head.body.length).toBe(0);
    }
  });

  it('answers 404 for a file it does not have, and for any way out of the folder', async () => {
    for (const path of [
      '/index.html',
      '/assets',
      '/assets/',
      '/assets/index-2.js',
      '/assets/../index.html',
      '/assets/../../package.json',
      '/assets/%2e%2e/index.html',
      '/assets/..%2findex.html',
      '/assets/..%5cindex.html',
      '//etc/passwd',
      '/../../../../etc/passwd',
      '/assets/index-1.js%00',
    ]) {
      const res = await rawGet(path, { headers: cookie(admin) });
      expect([path, res.status]).toEqual([path, 404]);
    }
  });

  it('takes no POST', async () => {
    expect((await rawGet('/', { method: 'POST' })).status).toBe(405);
  });

  it('keeps its own pages, and goes to the account after a sign-in without next', async () => {
    expect((await rawGet('/health')).status).toBe(200);
    const res = await new Browser(server).post('/signin', {
      name: 'Admin',
      password: 'admin password 1',
    });
    expect(res.headers.get('location')).toBe('/account');
  });

  it('reads the files once: a later change on disk is not served', async () => {
    const dir = folders.at(-1) ?? '';
    writeFileSync(join(dir, 'assets/index-1.js'), 'changed');
    writeFileSync(join(dir, 'assets/new.js'), 'new');
    expect((await rawGet('/assets/index-1.js')).body.toString()).toBe('console.log(1);');
    expect((await rawGet('/assets/new.js')).status).toBe(404);
  });

  it('links to the app from the account page, in the runner’s language', async () => {
    for (const [language, words] of [
      ['en', 'Open Plan Says Run'],
      ['hu', 'A Plan Says Run megnyitása'],
      ['de', 'Plan Says Run öffnen'],
    ]) {
      const page = await (await admin.get(`/account?ui_locales=${language}`)).text();
      expect(page).toContain(`<a href="/">${words}</a>`);
    }
  });
});

describe('a server without the web view', () => {
  it('has no start page, and no link to one', async () => {
    server = await startTestServer();
    const admin = await setUpAdmin(server);
    expect((await admin.get('/')).status).toBe(404);
    expect(await (await admin.get('/account')).text()).not.toContain('href="/"');
    await server.close();
  });
});

describe('loading the web view', () => {
  it('finds none in a folder without index.html, or no folder', () => {
    expect(loadWebApp(folder({ 'favicon.svg': '<svg/>' }))).toBeUndefined();
    expect(loadWebApp(join(folder({}), 'missing'))).toBeUndefined();
  });

  it('refuses a file of a type it does not know', () => {
    const dir = folder({ 'index.html': INDEX, 'assets/a.exe': '' });
    expect(() => loadWebApp(dir)).toThrow(/assets\/a\.exe/);
  });

  it('must find it where APP_DIR says, but not in the usual place', () => {
    const empty = folder({});
    const built = folder(FILES);
    expect(configuredWebApp(built, empty)).toBeDefined();
    expect(configuredWebApp(undefined, built)).toBeDefined();
    expect(configuredWebApp(undefined, empty)).toBeUndefined();
    expect(() => configuredWebApp(empty, built)).toThrow(ConfigError);
  });
});
