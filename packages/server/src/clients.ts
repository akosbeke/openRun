import { DEFAULT_GRANTS, type Access, type Category, type Grants } from '@plansays/coach';
import type { Database } from './db.js';
import { HttpError, json, type Reply, type Request, type Router } from './http.js';
import { CLIENT_ID, CLIENT_NAME, REDIRECT_URI } from './oauth.js';
import { networkKey, type PageDeps } from './pages/common.js';
import { FetchRefusedError, fetchJson } from './safeFetch.js';
import { newSecret } from './secrets.js';

export interface Client {
  id: string;
  name: string;
  redirectUris: string[];
  firstParty: boolean;
}

export type FetchDocument = (url: string) => Promise<unknown>;

export const CATEGORIES: readonly Category[] = ['plan', 'runs', 'fitness', 'profile', 'strength'];

export const SCOPES = [
  'plan:see',
  'plan:change',
  'runs:see',
  'fitness:see',
  'profile:see',
  'strength:see',
  'strength:change',
] as const;

export const GRANT_TYPES = ['authorization_code', 'refresh_token'] as const;

const DOCUMENT_CACHE_MS = 60 * 60_000;
const MAX_CLIENT_NAME_LENGTH = 100;
const MAX_REDIRECT_URIS = 10;
const MAX_URL_LENGTH = 2048;
const MAX_REGISTRATION_BYTES = 16 * 1024;
/** Stored as the name of an assistant that gave none; the pages show it in the runner's language. */
export const UNNAMED = 'Unnamed assistant';
const DAY_MS = 24 * 60 * 60_000;
// A fetched document can be fetched again; a registered client id may be kept by its assistant.
const UNUSED_DOCUMENT_MS = DAY_MS;
const UNUSED_REGISTERED_MS = 30 * DAY_MS;
const MAX_UNUSED_CLIENTS = 1000;
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * The grants a `scope` parameter asks for: the defaults when it is missing or blank, undefined when
 * it names an unknown scope. `<category>:change` implies see; categories not named get none.
 */
export function parseScopes(raw: string | null | undefined): Grants | undefined {
  const scopes = (raw ?? '').split(' ').filter(Boolean);
  if (!scopes.length) return DEFAULT_GRANTS;
  const grants: Record<Category, Access> = {
    plan: 'none',
    runs: 'none',
    fitness: 'none',
    profile: 'none',
    strength: 'none',
  };
  for (const scope of scopes) {
    if (!(SCOPES as readonly string[]).includes(scope)) return undefined;
    const [category, access] = scope.split(':') as [Category, Access];
    if (grants[category] !== 'change') grants[category] = access;
  }
  return grants;
}

/** The `scope` value for grants: one scope per category at its access. */
export function grantedScope(grants: Grants): string {
  return CATEGORIES.filter((c) => grants[c] !== 'none')
    .map((c) => `${c}:${grants[c]}`)
    .join(' ');
}

function parseUrl(raw: string): URL | undefined {
  if (raw.length > MAX_URL_LENGTH) return undefined;
  try {
    return new URL(raw);
  } catch {
    return undefined;
  }
}

const isLoopback = (url: URL) => url.protocol === 'http:' && LOOPBACK_HOSTS.has(url.hostname);

/** An https address, or a loopback http one, without a fragment or credentials. */
function validRedirectUri(raw: unknown): raw is string {
  if (typeof raw !== 'string' || raw.includes('#')) return false;
  const url = parseUrl(raw);
  if (!url || url.username || url.password) return false;
  return url.protocol === 'https:' || isLoopback(url);
}

const withoutPort = (url: URL) => {
  const copy = new URL(url);
  copy.port = '';
  return copy.href;
};

/** Exact match, except that a loopback address may use any port (RFC 8252). */
export function redirectAllowed(client: Client, uri: string): boolean {
  if (client.redirectUris.includes(uri)) return true;
  const asked = parseUrl(uri);
  if (!asked || !isLoopback(asked) || uri.includes('#')) return false;
  return client.redirectUris.some((registered) => {
    const url = parseUrl(registered);
    return url !== undefined && isLoopback(url) && withoutPort(url) === withoutPort(asked);
  });
}

/** Without controls or format characters (direction overrides could disguise it), trimmed, capped. */
function cleanClientName(raw: string): string {
  const name = raw
    .normalize('NFC')
    .replace(/[\p{Cc}\p{Cf}]/gu, '')
    .trim();
  return [...name].slice(0, MAX_CLIENT_NAME_LENGTH).join('').trim();
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const validRedirectList = (value: unknown): value is string[] =>
  Array.isArray(value) &&
  value.length > 0 &&
  value.length <= MAX_REDIRECT_URIS &&
  value.every(validRedirectUri);

/** A client id worth fetching: https with a path, no fragment or credentials, already canonical. */
function documentUrl(clientId: string): URL | undefined {
  const url = parseUrl(clientId);
  if (!url || url.protocol !== 'https:' || url.href !== clientId) return undefined;
  if (url.pathname === '/' || url.hash || url.username || url.password) return undefined;
  return url;
}

function readDocument(clientId: string, doc: unknown): Client | undefined {
  if (!isRecord(doc) || doc['client_id'] !== clientId) return undefined;
  const method = doc['token_endpoint_auth_method'];
  if (method !== undefined && method !== 'none') return undefined;
  const rawName = doc['client_name'];
  const name = typeof rawName === 'string' ? cleanClientName(rawName) : '';
  const redirectUris = doc['redirect_uris'];
  if (!name || !validRedirectList(redirectUris)) return undefined;
  return { id: clientId, name, redirectUris, firstParty: false };
}

interface ClientRow {
  name: string;
  redirect_uris: string;
  fetched_at: string | null;
}

const fromRow = (id: string, row: ClientRow): Client => ({
  id,
  name: row.name,
  redirectUris: JSON.parse(row.redirect_uris) as string[],
  firstParty: false,
});

function clientRow(db: Database, id: string, kind: 'registered' | 'metadata') {
  return db
    .prepare('SELECT name, redirect_uris, fetched_at FROM oauth_clients WHERE id = ? AND kind = ?')
    .get(id, kind) as ClientRow | undefined;
}

const UNUSED = `NOT EXISTS (
  SELECT 1 FROM assistants s JOIN devices d ON d.id = s.device_id
  WHERE s.client_id = oauth_clients.id AND d.revoked_at IS NULL)`;

/**
 * Records that an assistant connected with or refreshed through a registered client, which keeps it
 * for another 30 days.
 */
export function touchClient(db: Database, clientId: string, now: Date): void {
  db.prepare("UPDATE oauth_clients SET last_used_at = ? WHERE id = ? AND kind = 'registered'").run(
    now.toISOString(),
    clientId,
  );
}

/**
 * Makes room for another client: forgets those no connected assistant uses (fetched documents a day
 * old, registered clients 30 days after their last use), then, while 1000 such are still kept, the
 * least recently used of them, so registrations and fetched documents can't fill the database.
 */
function makeRoomForClient(db: Database, now: Date): void {
  const before = (ms: number) => new Date(now.getTime() - ms).toISOString();
  db.prepare(
    `DELETE FROM oauth_clients WHERE ${UNUSED} AND (
       (kind = 'metadata' AND created_at <= ?) OR
       (kind = 'registered' AND COALESCE(last_used_at, created_at) <= ?))`,
  ).run(before(UNUSED_DOCUMENT_MS), before(UNUSED_REGISTERED_MS));
  const { n } = db.prepare(`SELECT COUNT(*) AS n FROM oauth_clients WHERE ${UNUSED}`).get() as {
    n: number;
  };
  if (n < MAX_UNUSED_CLIENTS) return;
  db.prepare(
    `DELETE FROM oauth_clients WHERE id IN (
       SELECT id FROM oauth_clients WHERE ${UNUSED}
       ORDER BY COALESCE(last_used_at, fetched_at, created_at), id LIMIT ?)`,
  ).run(n - MAX_UNUSED_CLIENTS + 1);
}

/**
 * The client behind a `client_id`: the app, a client id metadata document (fetched, then kept for
 * an hour), or a registered client. Undefined when nobody is known by that id.
 */
export async function findClient(
  db: Database,
  clientId: string,
  now: Date,
  fetchDocument: FetchDocument = fetchJson,
): Promise<Client | undefined> {
  if (clientId === CLIENT_ID) {
    return { id: CLIENT_ID, name: CLIENT_NAME, redirectUris: [REDIRECT_URI], firstParty: true };
  }
  if (!clientId.startsWith('https:')) {
    const row = clientRow(db, clientId, 'registered');
    return row && fromRow(clientId, row);
  }
  if (!documentUrl(clientId)) return undefined;
  const cached = clientRow(db, clientId, 'metadata');
  if (cached?.fetched_at && now.getTime() - Date.parse(cached.fetched_at) < DOCUMENT_CACHE_MS) {
    return fromRow(clientId, cached);
  }
  let doc: unknown;
  try {
    doc = await fetchDocument(clientId);
  } catch (e) {
    if (e instanceof FetchRefusedError) return undefined;
    throw e;
  }
  const client = readDocument(clientId, doc);
  if (!client) return undefined;
  if (!cached) makeRoomForClient(db, now);
  db.prepare(
    `INSERT INTO oauth_clients (id, name, redirect_uris, kind, fetched_at, created_at)
     VALUES (?, ?, ?, 'metadata', ?, ?)
     ON CONFLICT (id) DO UPDATE SET
       name = excluded.name, redirect_uris = excluded.redirect_uris, fetched_at = excluded.fetched_at`,
  ).run(
    clientId,
    client.name,
    JSON.stringify(client.redirectUris),
    now.toISOString(),
    now.toISOString(),
  );
  return client;
}

const registrationError = (error: string, description: string): Reply =>
  json(400, { error, error_description: description });

const subsetOf = (value: unknown, allowed: readonly string[]) =>
  value === undefined ||
  (Array.isArray(value) && value.every((v) => typeof v === 'string' && allowed.includes(v)));

/** Dynamic client registration (RFC 7591) for public clients. */
export function registerClients(router: Router, deps: PageDeps): void {
  const limiter = deps.limits.register;

  router.post('/register', async (req: Request) => {
    let body: unknown;
    try {
      body = await req.json(MAX_REGISTRATION_BYTES);
    } catch (e) {
      if (e instanceof HttpError && e.status === 400) {
        return registrationError('invalid_client_metadata', 'The body is not JSON.');
      }
      throw e;
    }
    // Every registration counts, kept or refused, so one address can't fill the database.
    const keys = [networkKey(deps, req)];
    const now = deps.clock();
    if (!limiter.check(keys, now)) return json(429, { error: 'too_many_requests' });
    limiter.fail(keys, now);
    if (!isRecord(body)) {
      return registrationError('invalid_client_metadata', 'The body is not a JSON object.');
    }
    const redirectUris = body['redirect_uris'];
    if (!validRedirectList(redirectUris)) {
      return registrationError(
        'invalid_redirect_uri',
        `Give 1 to ${MAX_REDIRECT_URIS} redirect_uris, each https or http on localhost, without a fragment.`,
      );
    }
    const method = body['token_endpoint_auth_method'];
    if (method !== undefined && method !== 'none') {
      return registrationError(
        'invalid_client_metadata',
        'Only public clients can register: token_endpoint_auth_method must be "none".',
      );
    }
    if (!subsetOf(body['grant_types'], GRANT_TYPES)) {
      return registrationError(
        'invalid_client_metadata',
        'grant_types may hold only authorization_code and refresh_token.',
      );
    }
    if (!subsetOf(body['response_types'], ['code'])) {
      return registrationError('invalid_client_metadata', 'response_types may hold only code.');
    }
    const rawName = body['client_name'];
    if (rawName !== undefined && typeof rawName !== 'string') {
      return registrationError('invalid_client_metadata', 'client_name must be text.');
    }
    const name = (rawName !== undefined && cleanClientName(rawName)) || UNNAMED;
    makeRoomForClient(deps.db, now);
    const clientId = newSecret();
    deps.db
      .prepare(
        `INSERT INTO oauth_clients (id, name, redirect_uris, kind, created_at)
         VALUES (?, ?, ?, 'registered', ?)`,
      )
      .run(clientId, name, JSON.stringify(redirectUris), now.toISOString());
    return json(201, {
      client_id: clientId,
      client_id_issued_at: Math.floor(now.getTime() / 1000),
      client_name: name,
      redirect_uris: redirectUris,
      grant_types: GRANT_TYPES,
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    });
  });
}
