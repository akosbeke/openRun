import { randomUUID } from 'node:crypto';
import {
  COACH_TOOLS,
  LEGACY_VERSION,
  PreviewBook,
  SUPPORTED_VERSIONS,
  VERSION_KEY,
  handleMessage,
  sentence,
  type CoachContext,
  type CoachData,
  type Preview,
} from '@plansays/coach';
import { InvalidRequestError, type ChangeNote, type TrackPoint } from '@plansays/engine';
import {
  InvalidDocumentError,
  SYNC_VERSION,
  emptyDocument,
  isRecord,
  type Operation,
} from '@plansays/training';
import type { AppDeps } from './app.js';
import { requireAssistant } from './assistants.js';
import type { Database } from './db.js';
import { loadDocument, readTrack, type Stored } from './documents.js';
import { HttpError, errorName, json, type Reply, type Request, type Router } from './http.js';
import { accountText } from './language.js';
import { applyForAccount } from './sync.js';
import { accountToday, accountWaiting } from './today.js';
import { issuer } from './wellKnown.js';

const MAX_BODY_BYTES = 1024 * 1024;
const PER_MINUTE = 120;
const MINUTE_MS = 60_000;
const SWEEP_AT = 1000;
const METHODS = ['initialize', 'ping', 'server/discover', 'tools/list', 'tools/call'];
const SENTINEL = /^=\?base64\?([A-Za-z0-9+/]*={0,2})\?=$/;
const STALE = 'was made on a plan that has changed since; preview the change again';

const PARSE_ERROR = -32700;
const INVALID_REQUEST = -32600;
const METHOD_NOT_FOUND = -32601;
const HEADER_MISMATCH = -32020;
const UNSUPPORTED_VERSION = -32022;

type Id = string | number | null;

const rpcError = (status: number, id: Id, code: number, message: string, data?: unknown): Reply =>
  json(status, {
    jsonrpc: '2.0',
    id,
    error: { code, message, ...(data !== undefined && { data }) },
  });

const accepted: Reply = { status: 202, contentType: 'text/plain; charset=utf-8', body: '' };

/** At most 120 requests a minute per connection, in memory. */
class RequestLimit {
  readonly #times = new Map<number, number[]>();

  /** Seconds until another request may go; 0 when this one may, which is then counted. */
  take(deviceId: number, now: Date): number {
    const at = now.getTime();
    if (this.#times.size > SWEEP_AT) {
      for (const [key, times] of this.#times) {
        if (times.every((t) => at - t >= MINUTE_MS)) this.#times.delete(key);
      }
    }
    const recent = (this.#times.get(deviceId) ?? []).filter((t) => at - t < MINUTE_MS);
    this.#times.set(deviceId, recent);
    const [first] = recent;
    if (first !== undefined && recent.length >= PER_MINUTE) {
      return Math.ceil((first + MINUTE_MS - at) / 1000);
    }
    recent.push(at);
    return 0;
  }
}

const header = (req: Request, name: string): string | undefined => {
  const value = req.headers[name];
  return typeof value === 'string' ? value : undefined;
};

// Mcp-Name may carry a value that is not header-safe as =?base64?…?=
function decodedName(value: string): string {
  const encoded = SENTINEL.exec(value)?.[1];
  return encoded === undefined ? value : Buffer.from(encoded, 'base64').toString('utf8');
}

function bodyVersion(message: Record<string, unknown>): unknown {
  const { params } = message;
  return isRecord(params) && isRecord(params._meta) ? params._meta[VERSION_KEY] : undefined;
}

/** For a 2026 request: which mirrored header does not match the body, if any. */
function headerMismatch(req: Request, message: Record<string, unknown>): string | undefined {
  if (header(req, 'mcp-protocol-version') !== bodyVersion(message)) return 'MCP-Protocol-Version';
  if (header(req, 'mcp-method') !== message.method) return 'Mcp-Method';
  if (message.method === 'tools/call') {
    const name = header(req, 'mcp-name');
    const params = message.params;
    if (name === undefined || !isRecord(params) || decodedName(name) !== params.name) {
      return 'Mcp-Name';
    }
  }
  return undefined;
}

/** The method, and the tool of a tool call, for the log line; never what the client made up. */
function rpcLabel(message: Record<string, unknown>): string {
  const { method, params } = message;
  if (typeof method !== 'string' || !METHODS.includes(method)) return 'other';
  if (method !== 'tools/call') return method;
  const name = isRecord(params) ? params.name : undefined;
  return COACH_TOOLS.some((t) => t.name === name) ? `tools/call ${String(name)}` : method;
}

function accountData(db: Database, accountId: number, now: Date) {
  const stored = loadDocument(db, accountId);
  const data: CoachData = {
    doc: stored?.document ?? emptyDocument,
    today: accountToday(db, accountId, now),
    waiting: accountWaiting(db, accountId),
    tracks: {
      get: (runId) => {
        const track = readTrack(db, accountId, runId);
        return track === undefined ? undefined : (JSON.parse(track) as TrackPoint[]);
      },
    },
  };
  return { stored, data, text: accountText(db, accountId) };
}

/** The change this assistant saved under a preview id, for a retried apply. */
function savedChange(
  db: Database,
  assistant: { accountId: number; deviceId: number },
  previewId: string,
): { note?: ChangeNote } | undefined {
  const row = db
    .prepare(
      'SELECT operation FROM operations WHERE account_id = ? AND op_id = ? AND device_id = ?',
    )
    .get(assistant.accountId, previewId, assistant.deviceId) as { operation: string } | undefined;
  if (!row) return undefined;
  const operation = JSON.parse(row.operation) as Operation;
  return 'entry' in operation ? { note: operation.entry.note } : {};
}

/** Saves a preview through the sync path; a refusal is the tool's error text. */
function applyPreview(
  deps: AppDeps,
  assistant: { accountId: number; deviceId: number },
  stored: Stored | undefined,
  preview: Preview,
): string {
  const result = applyForAccount(deps, assistant.accountId, assistant, {
    // The preview id makes a retried apply save once
    id: preview.id,
    ...(stored && { generation: stored.generation }),
    base: stored?.version ?? 0,
    operation: preview.operation,
  });
  switch (result.status) {
    case 'applied':
      return `${sentence(`Applied: ${preview.label}`)} It reaches the Watch once the runner opens Plan Says Run.`;
    case 'refused':
      if (result.error instanceof InvalidRequestError) throw result.error;
      throw new InvalidRequestError(
        'preview_id',
        result.error instanceof InvalidDocumentError
          ? 'cannot be applied: the plan would not be valid'
          : `cannot be applied: ${result.error.message}`,
      );
    case 'download':
    case 'recheck':
      throw new InvalidRequestError('preview_id', STALE);
    case 'unauthorized':
      throw new InvalidRequestError(
        'preview_id',
        'cannot be applied: the assistant was disconnected',
      );
    case 'idReused':
    case 'diverged':
      throw new Error(`Applying a preview gave ${result.status}`);
  }
}

export function registerMcp(router: Router, deps: AppDeps): void {
  const { db } = deps;
  // Per assistant, in memory: a restart loses open previews, and the assistant previews again
  const books = new Map<number, PreviewBook>();
  const limit = new RequestLimit();
  const bookFor = (deviceId: number): PreviewBook => {
    let book = books.get(deviceId);
    if (!book) books.set(deviceId, (book = new PreviewBook(randomUUID)));
    return book;
  };

  router.post('/mcp', async (req) => {
    const origin = header(req, 'origin');
    if (origin !== undefined && origin !== issuer(deps.config)) {
      return rpcError(403, null, INVALID_REQUEST, 'Origin not allowed');
    }
    const now = deps.clock();
    const assistant = requireAssistant(db, deps.config, req, now);
    if ('status' in assistant) return assistant;
    const wait = limit.take(assistant.deviceId, now);
    if (wait > 0) return json(429, { status: 'tooManyRequests' }, { 'Retry-After': String(wait) });

    let message: unknown;
    try {
      message = await req.json(MAX_BODY_BYTES);
    } catch (e) {
      // The body reader answers 400 only for a body that is not JSON
      if (e instanceof HttpError && e.status === 400) {
        return rpcError(400, null, PARSE_ERROR, 'Parse error');
      }
      throw e;
    }
    if (!isRecord(message) || typeof message.method !== 'string') {
      return rpcError(400, null, INVALID_REQUEST, 'Invalid request');
    }
    req.rpc = rpcLabel(message);
    const id = typeof message.id === 'string' || typeof message.id === 'number' ? message.id : null;
    const version = header(req, 'mcp-protocol-version');
    if (version !== undefined && !SUPPORTED_VERSIONS.includes(version)) {
      return rpcError(400, id, UNSUPPORTED_VERSION, 'Unsupported protocol version', {
        supported: SUPPORTED_VERSIONS,
        requested: version,
      });
    }
    if (!('id' in message)) return accepted;
    const modern =
      bodyVersion(message) !== undefined || (version !== undefined && version !== LEGACY_VERSION);
    const mismatch = modern ? headerMismatch(req, message) : undefined;
    if (mismatch) {
      return rpcError(
        400,
        id,
        HEADER_MISMATCH,
        `Header mismatch: ${mismatch} does not match the body`,
      );
    }

    let loaded: ReturnType<typeof accountData> | undefined;
    const account = () => (loaded ??= accountData(db, assistant.accountId, now));
    const previews = bookFor(assistant.deviceId);
    const ctx: CoachContext = {
      get data() {
        return account().data;
      },
      get text() {
        return account().text;
      },
      grants: assistant.grants,
      now,
      previews,
      apply: (preview) => applyPreview(deps, assistant, account().stored, preview),
      alreadyApplied: (previewId) => savedChange(db, assistant, previewId),
      onError: (e) => {
        req.error = errorName(e);
      },
    };
    const reply = handleMessage(ctx, message, {
      serverInfo: { name: 'openrun', title: 'Plan Says Run', version: SYNC_VERSION },
    }) as { id: Id; error?: { code: number }; result?: { isError?: boolean } } | undefined;
    if (previews.size === 0) books.delete(assistant.deviceId);
    if (!reply) throw new Error('A request got no reply');
    const code = reply.error?.code;
    if (code !== undefined) req.error ??= `rpc ${code}`;
    else if (reply.result?.isError) req.error ??= 'toolError';
    let status = 200;
    if (reply.id === null) status = 400;
    else if (modern && code === METHOD_NOT_FOUND) status = 404;
    else if (modern && code === UNSUPPORTED_VERSION) status = 400;
    return json(status, reply);
  });
}
