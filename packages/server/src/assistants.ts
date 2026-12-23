import { DEFAULT_GRANTS, type Grants } from '@plansays/coach';
import { grantedScope, touchClient } from './clients.js';
import type { Config } from './config.js';
import type { Database } from './db.js';
import { recordDeviceUse } from './devices.js';
import { json, type Reply, type Request } from './http.js';
import { hashSecret, newSecret } from './secrets.js';
import { issuer, mcpResource } from './wellKnown.js';

const ASSISTANT_CLIENT = 'assistant';

const ACCESS_MS = 60 * 60_000;
const REFRESH_MS = 30 * 24 * 60 * 60_000;
// A lost answer to a refresh may be retried this long with the old token.
const RETRY_MS = 2 * 60_000;
// A rotated token is kept this long to spot its reuse; later it is refused like an unknown one.
const ROTATED_MS = 24 * 60 * 60_000;
const MAX_ROTATIONS_PER_MINUTE = 6;
export const MAX_ASSISTANTS = 20;
const BEARER = /^Bearer ([A-Za-z0-9_-]{43})$/i;

export interface IssuedTokens {
  deviceId: number;
  grants: Grants;
  accessToken: string;
  refreshToken: string;
  accessExpiresAt: Date;
}

/** Pairs issued in the last two minutes, by the hash of the refresh token they replaced. */
export type RecentRotations = Map<string, { tokens: IssuedTokens; at: number }>;

export interface AssistantRow {
  id: number;
  name: string;
  grants: Grants;
  createdAt: string;
  lastUsedAt: string | null;
}

/** Inside a transaction: a new access and refresh token for the assistant's device. */
function issueTokens(db: Database, deviceId: number, grants: Grants, now: Date): IssuedTokens {
  const accessToken = newSecret();
  const refreshToken = newSecret();
  const accessExpiresAt = new Date(now.getTime() + ACCESS_MS);
  const insert = db.prepare(
    'INSERT INTO assistant_tokens (hash, device_id, kind, expires_at) VALUES (?, ?, ?, ?)',
  );
  insert.run(hashSecret(accessToken), deviceId, 'access', accessExpiresAt.toISOString());
  insert.run(
    hashSecret(refreshToken),
    deviceId,
    'refresh',
    new Date(now.getTime() + REFRESH_MS).toISOString(),
  );
  return { deviceId, grants, accessToken, refreshToken, accessExpiresAt };
}

/**
 * Inside a transaction: an assistant's connection, as a device row named after the client whose
 * key is never handed out, and its first tokens.
 */
export function createAssistant(
  db: Database,
  connection: {
    accountId: number;
    clientId: string;
    name: string;
    grants: Grants;
    resource: string;
  },
  now: Date,
): IssuedTokens {
  const deviceId = Number(
    db
      .prepare(
        'INSERT INTO devices (account_id, key_hash, name, client, created_at) VALUES (?, ?, ?, ?, ?)',
      )
      .run(
        connection.accountId,
        hashSecret(newSecret()),
        connection.name,
        ASSISTANT_CLIENT,
        now.toISOString(),
      ).lastInsertRowid,
  );
  db.prepare(
    'INSERT INTO assistants (device_id, client_id, grants, resource) VALUES (?, ?, ?, ?)',
  ).run(deviceId, connection.clientId, JSON.stringify(connection.grants), connection.resource);
  touchClient(db, connection.clientId, now);
  return issueTokens(db, deviceId, connection.grants, now);
}

interface RefreshRow {
  device_id: number;
  rotated_at: string | null;
  replaced_by: string | null;
  client_id: string;
  grants: string;
  resource: string;
}

/** Whether the account has as many connected assistants as it may. */
export function assistantsFull(db: Database, accountId: number): boolean {
  const { n } = db
    .prepare(
      `SELECT COUNT(*) AS n FROM devices
       WHERE account_id = ? AND client = ? AND revoked_at IS NULL`,
    )
    .get(accountId, ASSISTANT_CLIENT) as { n: number };
  return n >= MAX_ASSISTANTS;
}

/**
 * Inside a transaction: a new pair for a live refresh token of the client, for the resource.
 * The token rotated last answers with the same new pair for two minutes, so a lost answer can be
 * retried; after a restart that retry is refused but revokes nothing. Any other reuse of a
 * rotated token within a day revokes the connection. Undefined when refused; tooFast, without
 * rotating, after 6 rotations of the connection in the last minute.
 */
export function refreshAssistant(
  db: Database,
  recent: RecentRotations,
  grant: { refreshToken: string; clientId: string; resource: string },
  now: Date,
): IssuedTokens | 'tooFast' | undefined {
  const before = (ms: number) => new Date(now.getTime() - ms).toISOString();
  db.prepare('DELETE FROM assistant_tokens WHERE expires_at <= ? OR rotated_at <= ?').run(
    now.toISOString(),
    before(ROTATED_MS),
  );
  for (const [key, entry] of recent) {
    if (now.getTime() - entry.at >= RETRY_MS) recent.delete(key);
  }
  const hash = hashSecret(grant.refreshToken);
  const row = db
    .prepare(
      `SELECT t.device_id, t.rotated_at, t.replaced_by, s.client_id, s.grants, s.resource
       FROM assistant_tokens t
       JOIN assistants s ON s.device_id = t.device_id
       JOIN devices d ON d.id = t.device_id
       JOIN accounts a ON a.id = d.account_id
       WHERE t.hash = ? AND t.kind = 'refresh' AND d.revoked_at IS NULL AND a.disabled = 0`,
    )
    .get(hash) as RefreshRow | undefined;
  if (!row || row.client_id !== grant.clientId || row.resource !== grant.resource) return undefined;
  if (row.rotated_at !== null) {
    const replacement = db
      .prepare('SELECT rotated_at FROM assistant_tokens WHERE hash = ?')
      .get(row.replaced_by) as { rotated_at: string | null } | undefined;
    const retry =
      now.getTime() - Date.parse(row.rotated_at) < RETRY_MS && replacement?.rotated_at === null;
    if (!retry) {
      revokeAssistant(db, row.device_id, now);
      return undefined;
    }
    return recent.get(hash)?.tokens;
  }
  const { n } = db
    .prepare('SELECT COUNT(*) AS n FROM assistant_tokens WHERE device_id = ? AND rotated_at > ?')
    .get(row.device_id, before(60_000)) as { n: number };
  if (n >= MAX_ROTATIONS_PER_MINUTE) return 'tooFast';
  const tokens = issueTokens(db, row.device_id, JSON.parse(row.grants) as Grants, now);
  touchClient(db, row.client_id, now);
  db.prepare('UPDATE assistant_tokens SET rotated_at = ?, replaced_by = ? WHERE hash = ?').run(
    now.toISOString(),
    hashSecret(tokens.refreshToken),
    hash,
  );
  recent.set(hash, { tokens, at: now.getTime() });
  return tokens;
}

/** Inside a transaction: the assistant is disconnected and all its tokens are deleted. */
export function revokeAssistant(db: Database, deviceId: number, now: Date): boolean {
  db.prepare('DELETE FROM assistant_tokens WHERE device_id = ?').run(deviceId);
  return (
    db
      .prepare(
        'UPDATE devices SET revoked_at = ? WHERE id = ? AND client = ? AND revoked_at IS NULL',
      )
      .run(now.toISOString(), deviceId, ASSISTANT_CLIENT).changes > 0
  );
}

/** The account's connected assistants, oldest first. */
export function listAssistants(db: Database, accountId: number): AssistantRow[] {
  const rows = db
    .prepare(
      `SELECT d.id, d.name, s.grants, d.created_at, d.last_used_at
       FROM devices d JOIN assistants s ON s.device_id = d.id
       WHERE d.account_id = ? AND d.revoked_at IS NULL
       ORDER BY d.created_at, d.id`,
    )
    .all(accountId) as {
    id: number;
    name: string;
    grants: string;
    created_at: string;
    last_used_at: string | null;
  }[];
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    grants: JSON.parse(r.grants) as Grants,
    createdAt: r.created_at,
    lastUsedAt: r.last_used_at,
  }));
}

/** The answer to a request to `/mcp` without a valid token (RFC 6750, RFC 9728). */
function challenge(config: Config, presented: boolean): Reply {
  const params = [
    ...(presented ? ['error="invalid_token"'] : []),
    `resource_metadata="${issuer(config)}/.well-known/oauth-protected-resource/mcp"`,
    `scope="${grantedScope(DEFAULT_GRANTS)}"`,
  ];
  return json(
    401,
    { error: presented ? 'invalid_token' : 'unauthorized' },
    { 'WWW-Authenticate': `Bearer ${params.join(', ')}` },
  );
}

/**
 * The account, device and grants of a request's assistant access token, if it is unexpired, for
 * this server's `/mcp`, and its assistant is connected on an account that is not disabled. Records
 * the use at most once a minute.
 */
export function requireAssistant(
  db: Database,
  config: Config,
  req: Request,
  now: Date,
): { accountId: number; deviceId: number; grants: Grants } | Reply {
  const header = req.headers.authorization;
  if (header === undefined) return challenge(config, false);
  const token = BEARER.exec(header)?.[1];
  if (!token) return challenge(config, true);
  const row = db
    .prepare(
      `SELECT d.id AS device_id, d.account_id, d.last_used_at, s.grants
       FROM assistant_tokens t
       JOIN assistants s ON s.device_id = t.device_id
       JOIN devices d ON d.id = t.device_id
       JOIN accounts a ON a.id = d.account_id
       WHERE t.hash = ? AND t.kind = 'access' AND t.expires_at > ? AND s.resource = ?
         AND d.revoked_at IS NULL AND a.disabled = 0`,
    )
    .get(hashSecret(token), now.toISOString(), mcpResource(config)) as
    | { device_id: number; account_id: number; last_used_at: string | null; grants: string }
    | undefined;
  if (!row) return challenge(config, true);
  recordDeviceUse(db, row.device_id, row.account_id, row.last_used_at, now);
  req.account = row.account_id;
  return {
    accountId: row.account_id,
    deviceId: row.device_id,
    grants: JSON.parse(row.grants) as Grants,
  };
}
