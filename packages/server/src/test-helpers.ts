import { mkdtemp, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from './app.js';
import type { Config } from './config.js';
import { openDatabase, type Database } from './db.js';
import type { LogLine } from './http.js';
import { issueSetupCode } from './invites.js';
import type { PasswordHasher } from './passwords.js';

export interface TestServer {
  url: string;
  db: Database;
  clock: { set(d: Date): void; now(): Date };
  logs: LogLine[];
  setupCode: string;
  close(): Promise<void>;
}

/** The real server on a free port with a fresh database in a temporary folder. */
export async function startTestServer(
  opts: { now?: Date; trustProxy?: boolean; hasher?: PasswordHasher } = {},
): Promise<TestServer> {
  const dataDir = await mkdtemp(join(tmpdir(), 'openrun-server-'));
  const db = openDatabase(join(dataDir, 'openrun.db'));
  let now = opts.now ?? new Date();
  const logs: LogLine[] = [];
  // The address is known once the server listens; routes read the config per request.
  const config: Config = {
    publicUrl: new URL('http://localhost'),
    dataDir,
    port: 0,
    trustProxy: opts.trustProxy ?? false,
  };
  const server = createApp({
    config,
    db,
    clock: () => now,
    log: (line) => logs.push(line),
    ...(opts.hasher && { hasher: opts.hasher }),
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  config.port = (server.address() as AddressInfo).port;
  config.publicUrl = new URL(`http://localhost:${config.port}`);
  return {
    url: config.publicUrl.origin,
    db,
    clock: {
      set(d) {
        now = d;
      },
      now: () => now,
    },
    logs,
    setupCode: issueSetupCode(db, now),
    async close() {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
      db.close();
      await rm(dataDir, { recursive: true, force: true });
    },
  };
}

interface PostOptions {
  /** The Origin header; `null` leaves it out. Defaults to the server's address. */
  origin?: string | null;
  /** Leave out the form token the last page carried. */
  noToken?: boolean;
  headers?: Record<string, string>;
}

/** A browser for the server's pages: keeps the session cookie and the last form token. */
export class Browser {
  cookie: string | undefined;
  lastPage = '';

  constructor(readonly server: TestServer) {}

  async get(path: string, headers: Record<string, string> = {}): Promise<Response> {
    return this.#keep(
      await fetch(this.server.url + path, {
        redirect: 'manual',
        headers: { ...this.#cookieHeader(), ...headers },
      }),
    );
  }

  async post(
    path: string,
    fields: Record<string, string> = {},
    opts: PostOptions = {},
  ): Promise<Response> {
    const body = new URLSearchParams(fields);
    const token = /name="token" value="([^"]*)"/.exec(this.lastPage)?.[1];
    if (!opts.noToken && token && !body.has('token')) body.set('token', token);
    const origin = opts.origin === undefined ? this.server.url : opts.origin;
    return this.#keep(
      await fetch(this.server.url + path, {
        method: 'POST',
        redirect: 'manual',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          ...(origin !== null && { Origin: origin }),
          ...this.#cookieHeader(),
          ...opts.headers,
        },
        body: body.toString(),
      }),
    );
  }

  #cookieHeader(): Record<string, string> {
    return this.cookie ? { Cookie: `openrun_session=${this.cookie}` } : {};
  }

  async #keep(res: Response): Promise<Response> {
    for (const header of res.headers.getSetCookie()) {
      const value = /^openrun_session=([^;]*)/.exec(header)?.[1];
      if (value === undefined) continue;
      this.cookie = /Max-Age=0/i.test(header) ? undefined : value;
    }
    const text = await res.text();
    if (res.headers.get('content-type')?.startsWith('text/html')) this.lastPage = text;
    // The body is read once here; hand back a response that can be read again.
    return new Response(res.status === 204 || res.status === 304 ? null : text, {
      status: res.status,
      headers: res.headers,
    });
  }
}

export const ADMIN = { name: 'Admin', password: 'admin password 1' };

/** Claims the server with its setup code; the browser is signed in as the admin. */
export async function setUpAdmin(server: TestServer): Promise<Browser> {
  const admin = new Browser(server);
  await admin.get(`/setup?code=${server.setupCode}`);
  const res = await admin.post('/setup', { code: server.setupCode, ...ADMIN });
  if (res.status !== 303) throw new Error(`Setup answered ${res.status}`);
  return admin;
}

/** An invite link's code, created through the admin page. */
export async function createInvite(admin: Browser): Promise<string> {
  await admin.get('/admin');
  const res = await admin.post('/admin/invites');
  const code = /\/invite\?code=([A-Za-z0-9_-]+)/.exec(await res.text())?.[1];
  if (!code) throw new Error(`No invite link in the answer (${res.status})`);
  return code;
}

/** A new runner through an invite; the browser is signed in as them. */
export async function signUpRunner(
  server: TestServer,
  admin: Browser,
  runner: { name: string; password: string },
): Promise<Browser> {
  const code = await createInvite(admin);
  const browser = new Browser(server);
  await browser.get(`/invite?code=${code}`);
  const res = await browser.post('/invite', { code, ...runner });
  if (res.status !== 303) throw new Error(`Invite answered ${res.status}`);
  return browser;
}

export function count(db: Database, table: string, where = '1'): number {
  return (db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`).get() as { n: number }).n;
}

/** A derive step the test releases by hand. */
export function gatedDerive() {
  const waiting: (() => void)[] = [];
  return {
    started: () => waiting.length,
    release() {
      for (const go of waiting.splice(0)) go();
    },
    derive: () => new Promise<Buffer>((resolve) => waiting.push(() => resolve(Buffer.alloc(32)))),
  };
}
