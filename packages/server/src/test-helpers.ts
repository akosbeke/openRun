import { createHash, randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import type { SQLInputValue } from 'node:sqlite';
import { join } from 'node:path';
import { createApp } from './app.js';
import type { FetchDocument } from './clients.js';
import type { Config } from './config.js';
import { openDatabase, type Database } from './db.js';
import type { LogLine } from './http.js';
import { issueSetupCode } from './invites.js';
import { PasswordHasher, type Derive } from './passwords.js';
import { FetchRefusedError } from './safeFetch.js';
import { MIN_CLIENT_VERSION } from './sync.js';
import { loadWebApp } from './webApp.js';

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
  opts: {
    now?: Date;
    trustProxy?: boolean;
    hasher?: PasswordHasher;
    fetchDocument?: FetchDocument;
    /** Makes the database file the server finds at its start. */
    seed?: (file: string) => void;
    /** The folder of a built web view to serve. */
    webAppDir?: string;
  } = {},
): Promise<TestServer> {
  const webApp = opts.webAppDir === undefined ? undefined : loadWebApp(opts.webAppDir);
  if (opts.webAppDir !== undefined && !webApp) {
    throw new Error(`No index.html in ${opts.webAppDir}`);
  }
  const dataDir = await mkdtemp(join(tmpdir(), 'plansays-server-'));
  const file = join(dataDir, 'plansays.db');
  opts.seed?.(file);
  const db = openDatabase(file);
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
    version: '1.2.3+28247f5b',
    log: (line) => logs.push(line),
    // Tests never reach the internet: a client metadata document is refused unless one is given.
    fetchDocument:
      opts.fetchDocument ??
      (() => Promise.reject(new FetchRefusedError('The client metadata is not fetched in tests'))),
    ...(opts.hasher && { hasher: opts.hasher }),
    ...(webApp && { webApp }),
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
    return this.cookie ? { Cookie: `plansays_session=${this.cookie}` } : {};
  }

  async #keep(res: Response): Promise<Response> {
    for (const header of res.headers.getSetCookie()) {
      const value = /^plansays_session=([^;]*)/.exec(header)?.[1];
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

export function count(
  db: Database,
  table: string,
  where = '1',
  ...params: SQLInputValue[]
): number {
  return (
    db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`).get(...params) as { n: number }
  ).n;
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

/** A fast stand-in for scrypt: a password check costs nothing in tests that are not about it. */
export const fastDerive: Derive = (password, salt, keyBytes) =>
  Promise.resolve(
    createHash('sha256').update(password).update(salt).digest().subarray(0, keyBytes),
  );

/** A fast hasher whose hashes wait for `release` once `hold` was called. */
export function holdableHasher() {
  const gate = gatedDerive();
  let holding = false;
  const hasher = new PasswordHasher({
    derive: async (password, salt, keyBytes, params) => {
      if (holding) await gate.derive();
      return fastDerive(password, salt, keyBytes, params);
    },
  });
  return {
    hasher,
    hold: () => {
      holding = true;
    },
    started: gate.started,
    release: gate.release,
  };
}

export const CLIENT = { client_id: 'plansays-app', redirect_uri: 'run.plansays.app://connected' };

/** A PKCE verifier and its S256 challenge. */
export function pkcePair(): { verifier: string; challenge: string } {
  const verifier = randomBytes(32).toString('base64url');
  return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') };
}

/** The `/authorize` address a client opens, with any field replaced or left out (`null`). */
export function authorizePath(
  challenge: string,
  fields: Record<string, string | null> = {},
): string {
  const query = new URLSearchParams();
  const all: Record<string, string | null> = {
    ...CLIENT,
    state: 'state-1',
    code_challenge: challenge,
    code_challenge_method: 'S256',
    device_name: 'iPhone',
    ...fields,
  };
  for (const [key, value] of Object.entries(all)) if (value !== null) query.set(key, value);
  return `/authorize?${query.toString()}`;
}

/** Opens `/authorize` and presses Connect; returns the redirect address. */
export async function pressConnect(browser: Browser, path: string): Promise<URL> {
  const page = await browser.get(path);
  if (page.status !== 200) throw new Error(`Authorize answered ${page.status}`);
  const fields: Record<string, string> = {};
  for (const [, name, value] of browser.lastPage.matchAll(
    /<input type="hidden" name="([^"]+)" value="([^"]*)"/g,
  )) {
    if (name && name !== 'token') fields[name] = unescapeHtml(value ?? '');
  }
  const res = await browser.post('/authorize', fields);
  const location = res.headers.get('location');
  if (res.status !== 303 || !location) throw new Error(`Connect answered ${res.status}`);
  return new URL(location);
}

/**
 * Opens an assistant's `/authorize` and answers the consent page: the preset categories with
 * `choices` over them, then Connect or Cancel. Returns the redirect address.
 */
export async function pressConsent(
  browser: Browser,
  path: string,
  choices: Record<string, string> = {},
  answer: 'connect' | 'cancel' = 'connect',
): Promise<URL> {
  const page = await browser.get(path);
  if (page.status !== 200) throw new Error(`Authorize answered ${page.status}`);
  const res = await browser.post('/authorize', {
    ...consentFields(browser.lastPage),
    ...choices,
    answer,
  });
  const location = res.headers.get('location');
  if (res.status !== 303 || !location) throw new Error(`Consent answered ${res.status}`);
  return new URL(location);
}

/** The hidden fields and the preset category choices of a consent page. */
export function consentFields(page: string): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const [, name, value] of page.matchAll(
    /<input type="hidden" name="([^"]+)" value="([^"]*)"/g,
  )) {
    if (name && name !== 'token') fields[name] = unescapeHtml(value ?? '');
  }
  for (const [category, choice] of Object.entries(consentRows(page))) {
    fields[category] = choice.selected;
  }
  return fields;
}

/** Each category row of a consent page: the choices it offers and the one preset. */
export function consentRows(page: string): Record<string, { offered: string[]; selected: string }> {
  const rows: Record<string, { offered: string[]; selected: string }> = {};
  for (const [, name, options] of page.matchAll(
    /<select[^>]* name="([^"]+)"[^>]*>(.*?)<\/select>/gs,
  )) {
    const values = [...(options ?? '').matchAll(/<option value="([^"]+)"( selected)?/g)];
    rows[name ?? ''] = {
      offered: values.map((m) => m[1] ?? ''),
      selected: values.find((m) => m[2])?.[1] ?? '',
    };
  }
  return rows;
}

function unescapeHtml(text: string): string {
  return text
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&amp;', '&');
}

export function postToken(server: TestServer, fields: Record<string, string>): Promise<Response> {
  return fetch(`${server.url}/api/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(fields).toString(),
  });
}

export function tokenFields(code: string, verifier: string): Record<string, string> {
  return { grant_type: 'authorization_code', code, code_verifier: verifier, ...CLIENT };
}

/** Signs in on the server's pages, connects a device and returns its key. */
export async function connectDevice(
  server: TestServer,
  opts: { name: string; password: string; deviceName: string },
): Promise<string> {
  const browser = new Browser(server);
  const signIn = await browser.post('/signin', { name: opts.name, password: opts.password });
  if (signIn.status !== 303) throw new Error(`Sign-in answered ${signIn.status}`);
  const { verifier, challenge } = pkcePair();
  const back = await pressConnect(
    browser,
    authorizePath(challenge, { device_name: opts.deviceName }),
  );
  const code = back.searchParams.get('code') ?? '';
  const res = await postToken(server, tokenFields(code, verifier));
  const answer = (await res.json()) as { access_token?: string };
  if (res.status !== 200 || !answer.access_token) throw new Error(`Token answered ${res.status}`);
  return answer.access_token;
}

export const ASSISTANT_CALLBACK = 'https://assistant.example/callback';

export interface AssistantTokens {
  access_token: string;
  token_type: string;
  expires_in: number;
  refresh_token: string;
  scope: string;
}

/** Registers an assistant, which a runner then connects with the preset choices; its tokens. */
export async function connectAssistant(
  server: TestServer,
  opts: { name: string; password: string; clientName?: string },
): Promise<AssistantTokens & { clientId: string }> {
  const registered = await fetch(`${server.url}/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_name: opts.clientName ?? 'Claude',
      redirect_uris: [ASSISTANT_CALLBACK],
    }),
  });
  if (registered.status !== 201) throw new Error(`Register answered ${registered.status}`);
  const clientId = ((await registered.json()) as { client_id: string }).client_id;
  const browser = new Browser(server);
  const signIn = await browser.post('/signin', { name: opts.name, password: opts.password });
  if (signIn.status !== 303) throw new Error(`Sign-in answered ${signIn.status}`);
  const { verifier, challenge } = pkcePair();
  const back = await pressConsent(
    browser,
    authorizePath(challenge, {
      client_id: clientId,
      redirect_uri: ASSISTANT_CALLBACK,
      device_name: null,
      resource: `${server.url}/mcp`,
    }),
  );
  const res = await postToken(server, {
    grant_type: 'authorization_code',
    code: back.searchParams.get('code') ?? '',
    code_verifier: verifier,
    client_id: clientId,
    redirect_uri: ASSISTANT_CALLBACK,
  });
  if (res.status !== 200) throw new Error(`Token answered ${res.status}`);
  return { ...((await res.json()) as AssistantTokens), clientId };
}

/** A GET from an up-to-date app, with the device key when given. */
export function apiGet(server: TestServer, path: string, key?: string): Promise<Response> {
  return fetch(server.url + path, {
    headers: {
      'PlanSays-Client-Version': MIN_CLIENT_VERSION,
      ...(key && { Authorization: `Bearer ${key}` }),
    },
  });
}
