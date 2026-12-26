import { createHash } from 'node:crypto';
import { cleanName } from './accounts.js';
import type { Grants } from '@plansays/coach';
import {
  assistantsFull,
  createAssistant,
  refreshAssistant,
  type IssuedTokens,
  type RecentRotations,
} from './assistants.js';
import {
  findClient,
  grantedScope,
  redirectAllowed,
  type Client,
  type FetchDocument,
} from './clients.js';
import type { Database } from './db.js';
import { createDevice } from './devices.js';
import { json, type Reply, type Request, type Router } from './http.js';
import type { PageDeps } from './pages/common.js';
import { ipKey } from './pages/common.js';
import { hashSecret, newSecret, sameSecret } from './secrets.js';
import { mcpResource } from './wellKnown.js';

/** The app's own client and its only redirect address. */
export const CLIENT_ID = 'plansays-app';
export const CLIENT_NAME = 'Plan Says Run app';
export const REDIRECT_URI = 'run.plansays.app://connected';

const CODE_SECONDS = 60;
const MAX_STATE_LENGTH = 512;
const MAX_DEVICE_NAME_LENGTH = 64;
const SECRET = /^[A-Za-z0-9_-]{43}$/;
// base64url of a SHA-256 hash, no padding.
const CHALLENGE = SECRET;
// RFC 7636 section 4.1.
const VERIFIER = /^[A-Za-z0-9\-._~]{43,128}$/;
// Printable ASCII without space.
const STATE = new RegExp(`^[\\x21-\\x7e]{1,${MAX_STATE_LENGTH}}$`);

interface RequestBase {
  redirectUri: string;
  state: string;
  codeChallenge: string;
}

export interface AppRequest extends RequestBase {
  kind: 'app';
  deviceName: string;
}

export interface AssistantRequest extends RequestBase {
  kind: 'assistant';
  client: Client;
  resource: string;
}

export type AuthorizeRequest = AppRequest | AssistantRequest;

/** A request the runner agreed to: an assistant's carries the access chosen. */
export type CodeRequest = AppRequest | (AssistantRequest & { grants: Grants });

/** The single value of a field, or undefined when it is missing or given more than once. */
export function single(fields: URLSearchParams, name: string): string | undefined {
  const values = fields.getAll(name);
  return values.length === 1 ? values[0] : undefined;
}

function cleanDeviceName(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined;
  const name = cleanName(raw);
  const length = [...name].length;
  // Controls, and format characters such as direction overrides that could disguise the name.
  if (!length || length > MAX_DEVICE_NAME_LENGTH || /[\p{Cc}\p{Cf}]/u.test(name)) {
    return undefined;
  }
  return name;
}

export interface AuthorizeContext {
  db: Database;
  now: Date;
  /** The resource an assistant must ask for. */
  resource: string;
  fetchDocument?: FetchDocument | undefined;
}

/**
 * The authorise fields (from the query or the consent form), if the client is known, the redirect
 * address is one of its own and every field is valid. The app needs a device name, an assistant
 * this server's resource.
 */
export async function parseAuthorize(
  fields: URLSearchParams,
  context: AuthorizeContext,
): Promise<AuthorizeRequest | undefined> {
  const clientId = single(fields, 'client_id');
  const redirectUri = single(fields, 'redirect_uri');
  if (clientId === undefined || redirectUri === undefined) return undefined;
  if (single(fields, 'code_challenge_method') !== 'S256') return undefined;
  if (fields.has('response_type') && single(fields, 'response_type') !== 'code') return undefined;
  const state = single(fields, 'state');
  const codeChallenge = single(fields, 'code_challenge');
  if (!state || !STATE.test(state)) return undefined;
  if (!codeChallenge || !CHALLENGE.test(codeChallenge)) return undefined;
  // Last: it may fetch the client's document.
  const client = await findClient(context.db, clientId, context.now, context.fetchDocument);
  if (!client || !redirectAllowed(client, redirectUri)) return undefined;
  const base = { redirectUri, state, codeChallenge };
  if (client.firstParty) {
    const deviceName = cleanDeviceName(single(fields, 'device_name'));
    return deviceName ? { kind: 'app', ...base, deviceName } : undefined;
  }
  if (single(fields, 'resource') !== context.resource) return undefined;
  return { kind: 'assistant', ...base, client, resource: context.resource };
}

/**
 * The client's redirect address carrying `params` and the state. An assistant's also carries the
 * issuer (RFC 9207), so it knows which server answered.
 */
export function redirectBack(
  request: AuthorizeRequest,
  params: Record<string, string>,
  issuer: string,
): string {
  const query = new URLSearchParams({
    ...params,
    state: request.state,
    ...(request.kind === 'assistant' && { iss: issuer }),
  });
  // Redirect addresses never hold a fragment, so the query goes last.
  return `${request.redirectUri}${request.redirectUri.includes('?') ? '&' : '?'}${query.toString()}`;
}

/** A new authorisation code for the account and the request. */
export function issueCode(
  db: Database,
  accountId: number,
  request: CodeRequest,
  now: Date,
): string {
  const code = newSecret();
  db.prepare('DELETE FROM auth_codes WHERE used_at IS NOT NULL OR expires_at < ?').run(
    now.toISOString(),
  );
  const [clientId, deviceName, grants, resource] =
    request.kind === 'assistant'
      ? [request.client.id, request.client.name, JSON.stringify(request.grants), request.resource]
      : [CLIENT_ID, request.deviceName, null, null];
  db.prepare(
    `INSERT INTO auth_codes (code_hash, account_id, client_id, redirect_uri, code_challenge,
       device_name, grants, resource, created_at, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    hashSecret(code),
    accountId,
    clientId,
    request.redirectUri,
    request.codeChallenge,
    deviceName,
    grants,
    resource,
    now.toISOString(),
    new Date(now.getTime() + CODE_SECONDS * 1000).toISOString(),
  );
  return code;
}

/** Inside a transaction: the account's codes stop working, used or not. */
export function deleteAccountCodes(db: Database, accountId: number): void {
  db.prepare('DELETE FROM auth_codes WHERE account_id = ?').run(accountId);
}

interface CodeRow {
  account_id: number;
  client_id: string;
  redirect_uri: string;
  code_challenge: string;
  device_name: string;
  grants: string | null;
  resource: string | null;
}

interface Grant {
  code: string;
  verifier: string;
  clientId: string;
  redirectUri: string;
  resource: string | undefined;
}

type Redeemed =
  | { kind: 'app'; key: string }
  | { kind: 'assistant'; tokens: IssuedTokens }
  | { kind: 'refused'; error: 'invalid_grant' | 'invalid_target' };

const REFUSED = { kind: 'refused', error: 'invalid_grant' } as const;

/**
 * Trades a code for a new device key (the app) or a connection with tokens (an assistant, for
 * `resource`). A code works once: any try with a live code uses it up, right or wrong, so a wrong
 * verifier can't be retried. A resource other than `resource` is refused as invalid_target.
 */
function redeemCode(db: Database, grant: Grant, resource: string, now: Date): Redeemed {
  if (!SECRET.test(grant.code) || !VERIFIER.test(grant.verifier)) return REFUSED;
  return db.transaction(() => {
    const hash = hashSecret(grant.code);
    const row = db
      .prepare(
        `SELECT c.account_id, c.client_id, c.redirect_uri, c.code_challenge, c.device_name,
                c.grants, c.resource
         FROM auth_codes c JOIN accounts a ON a.id = c.account_id
         WHERE c.code_hash = ? AND c.used_at IS NULL AND c.expires_at > ? AND a.disabled = 0`,
      )
      .get(hash, now.toISOString()) as CodeRow | undefined;
    if (!row) return REFUSED;
    db.prepare('UPDATE auth_codes SET used_at = ? WHERE code_hash = ?').run(
      now.toISOString(),
      hash,
    );
    if (grant.resource !== undefined && grant.resource !== resource) {
      return { kind: 'refused', error: 'invalid_target' };
    }
    const challenge = createHash('sha256').update(grant.verifier, 'ascii').digest('base64url');
    const right =
      sameSecret(challenge, row.code_challenge) &&
      grant.clientId === row.client_id &&
      grant.redirectUri === row.redirect_uri &&
      (grant.resource === undefined || grant.resource === row.resource);
    if (!right) return REFUSED;
    if (row.client_id === CLIENT_ID) {
      const key = createDevice(db, {
        accountId: row.account_id,
        name: row.device_name,
        client: row.client_id,
        now,
      });
      return { kind: 'app', key };
    }
    if (row.resource !== resource || row.grants === null) return REFUSED;
    if (assistantsFull(db, row.account_id)) return REFUSED;
    const tokens = createAssistant(
      db,
      {
        accountId: row.account_id,
        clientId: row.client_id,
        name: row.device_name,
        grants: JSON.parse(row.grants) as Grants,
        resource,
      },
      now,
    );
    return { kind: 'assistant', tokens };
  });
}

const NO_STORE = { 'Cache-Control': 'no-store' };

const tokenError = (error: string, status = 400): Reply => json(status, { error });

const tokensReply = (tokens: IssuedTokens, now: Date): Reply =>
  json(
    200,
    {
      access_token: tokens.accessToken,
      token_type: 'Bearer',
      expires_in: Math.round((tokens.accessExpiresAt.getTime() - now.getTime()) / 1000),
      refresh_token: tokens.refreshToken,
      scope: grantedScope(tokens.grants),
    },
    NO_STORE,
  );

export function registerToken(router: Router, deps: PageDeps): void {
  const limiter = deps.limits.token;
  const recent: RecentRotations = new Map();

  router.post('/api/token', async (req: Request) => {
    const fields = await req.form();
    // Everything after reading the body runs without waiting, so parallel tries can't pass the limit.
    const keys = [ipKey(deps, req)];
    const now = deps.clock();
    if (!limiter.check(keys, now)) return tokenError('too_many_requests', 429);
    const refuse = (error: string) => {
      limiter.fail(keys, now);
      return tokenError(error);
    };
    const grantType = single(fields, 'grant_type');
    const clientId = single(fields, 'client_id');
    const resources = fields.getAll('resource');
    if (grantType === undefined || resources.length > 1) return tokenError('invalid_request');
    const resource = resources[0];
    const expected = mcpResource(deps.config);

    if (grantType === 'authorization_code') {
      const code = single(fields, 'code');
      const verifier = single(fields, 'code_verifier');
      const redirectUri = single(fields, 'redirect_uri');
      if (
        code === undefined ||
        verifier === undefined ||
        clientId === undefined ||
        redirectUri === undefined
      ) {
        return tokenError('invalid_request');
      }
      const grant = { code, verifier, clientId, redirectUri, resource };
      const redeemed = redeemCode(deps.db, grant, expected, now);
      if (redeemed.kind === 'refused') return refuse(redeemed.error);
      if (redeemed.kind === 'assistant') return tokensReply(redeemed.tokens, now);
      return json(200, { access_token: redeemed.key, token_type: 'Bearer' }, NO_STORE);
    }

    // A failed refresh is not counted: assistants share addresses, and a refresh token can't be guessed.
    if (grantType === 'refresh_token') {
      const refreshToken = single(fields, 'refresh_token');
      if (refreshToken === undefined || clientId === undefined) {
        return tokenError('invalid_request');
      }
      if (resource !== undefined && resource !== expected) return tokenError('invalid_target');
      if (!SECRET.test(refreshToken)) return tokenError('invalid_grant');
      const tokens = deps.db.transaction(() =>
        refreshAssistant(deps.db, recent, { refreshToken, clientId, resource: expected }, now),
      );
      if (tokens === 'tooFast') {
        return json(
          429,
          {
            error: 'too_many_requests',
            error_description: 'This assistant refreshed its tokens too often. Wait a minute.',
          },
          { 'Retry-After': '60' },
        );
      }
      return tokens ? tokensReply(tokens, now) : tokenError('invalid_grant');
    }

    return tokenError('unsupported_grant_type');
  });
}
