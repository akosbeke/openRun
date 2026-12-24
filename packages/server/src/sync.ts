import { createHash } from 'node:crypto';
import { ENGINE_VERSION, EngineError, problemOf } from '@plansays/engine';
import {
  InvalidDocumentError,
  InvalidOperationError,
  MissingUnitError,
  NoGoalRaceError,
  NoPlanError,
  applyOperation,
  checkDocument,
  describeError,
  checkTracks,
  emptyDocument,
  fingerprint,
  isRecord,
  needsExpect,
  parseOperation,
  type Operation,
  type Outcome,
  type TrainingDocument,
} from '@plansays/training';
import type { Account } from './accounts.js';
import type { AppDeps } from './app.js';
import type { Database } from './db.js';
import { deviceIsLive, requireDevice } from './devices.js';
import {
  clearTraining,
  createDocument,
  loadDocument,
  operationAt,
  readPosition,
  readTrack,
  readUpdatedAt,
  recordTracks,
  removeTracks,
  updateDocument,
  writeTrack,
} from './documents.js';
import {
  MAX_UPLOAD_BYTES,
  errorName,
  json,
  type Handler,
  type Reply,
  type Request,
  type Router,
} from './http.js';
import { cleanLocale } from './language.js';
import { readSession, sessionIsLive } from './sessions.js';
import { accountToday, parseWaiting, validTimeZone } from './today.js';

export const SERVER_VERSION = '0.4.0';
// An older app drops the start times of the training it downloads
export const MIN_CLIENT_VERSION = '0.4.0';

const PAGE_OPERATIONS = 500;
const PAGE_BYTES = 4 * 1024 * 1024;
const MAX_ID = 200;
const MAX_TOKEN = 100;
const VERSION = /^(\d+)\.(\d+)\.(\d+)$/;

/** Compares two `x.y.z` versions numerically; undefined when either is not one. */
function compareVersions(a: string, b: string): number | undefined {
  const x = VERSION.exec(a);
  const y = VERSION.exec(b);
  if (!x || !y) return undefined;
  for (let i = 1; i <= 3; i++) {
    const d = Number(x[i]) - Number(y[i]);
    if (d !== 0) return d;
  }
  return 0;
}

const isEmpty = (document: TrainingDocument): boolean =>
  canonical(document) === canonical(emptyDocument);

/** Who sends a request for an account: a device or an assistant, or a signed-in browser. */
export type Caller = { deviceId: number } | { sessionSecret: string };

type ApiHandler = (
  req: Request,
  accountId: number,
  caller: Caller,
  account: Account,
) => Reply | Promise<Reply>;

const unauthorized = (): Reply =>
  json(401, { status: 'unauthorized' }, { 'WWW-Authenticate': 'Bearer' });

/** The account a request is for: by its key when it has one, else by the browser's session. */
function authenticate(
  deps: AppDeps,
  req: Request,
): { account: Account; caller: Caller } | undefined {
  // A proxy's own password comes in this header too, as Basic
  if (/^bearer\b/i.test(req.headers.authorization ?? '')) {
    const found = requireDevice(deps, req);
    return found && { account: found.account, caller: { deviceId: found.device.id } };
  }
  const session = readSession(deps, req);
  return session && { account: session.account, caller: { sessionSecret: session.secret } };
}

/** Whether the caller may still write: its key or session may have ended while the body arrived. */
const callerIsLive = (db: Database, caller: Caller, now: Date): boolean =>
  'deviceId' in caller
    ? deviceIsLive(db, caller.deviceId)
    : sessionIsLive(db, caller.sessionSecret, now);

const READS = ['GET', 'HEAD'];

/** A route for a device or a signed-in browser, whose app must be new enough. */
function api(deps: AppDeps, handler: ApiHandler): Handler {
  return (req) => {
    const found = authenticate(deps, req);
    if (!found) return unauthorized();
    // A browser sends the cookie by itself, so a change must come from this server's own page
    if (
      'sessionSecret' in found.caller &&
      !READS.includes(req.method) &&
      req.headers.origin !== deps.config.publicUrl.origin
    ) {
      return json(403, { status: 'forbidden' });
    }
    const client = req.headers['openrun-client-version'];
    const order =
      typeof client === 'string' ? compareVersions(client, MIN_CLIENT_VERSION) : undefined;
    if (order === undefined || order < 0) {
      return json(426, { status: 'updateApp', minimum: MIN_CLIENT_VERSION });
    }
    const problem = recordPhoneContext(deps, req, found.account.id);
    if (problem) return invalid(req, problem);
    return handler(req, found.account.id, found.caller, found.account);
  };
}

/** Stores what the phone reports about itself; a problem is the message for a 400. */
function recordPhoneContext(deps: AppDeps, req: Request, accountId: number): string | undefined {
  const zone = validTimeZone(req.headers['openrun-time-zone']);
  const locale = cleanLocale(req.headers['openrun-language']);
  const header = req.headers['openrun-waiting'];
  const waiting = typeof header === 'string' ? parseWaiting(header) : undefined;
  if (typeof header === 'string' && !waiting) {
    return 'OpenRun-Waiting is not a list of at most 100 run ids';
  }
  if (zone) deps.db.prepare('UPDATE accounts SET time_zone = ? WHERE id = ?').run(zone, accountId);
  if (locale) deps.db.prepare('UPDATE accounts SET locale = ? WHERE id = ?').run(locale, accountId);
  if (waiting) {
    deps.db
      .prepare('UPDATE accounts SET waiting = ? WHERE id = ?')
      .run(JSON.stringify(waiting), accountId);
  }
  return undefined;
}

function invalid(req: Request, message: string, error?: Error): Reply {
  if (error) req.error = errorName(error);
  return json(400, { status: 'invalid', message });
}

const rawJson = (status: number, body: string): Reply => ({
  status,
  contentType: 'application/json; charset=utf-8',
  body,
});

// JSON with every object's keys sorted, so a resent operation compares equal however it was written
function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (typeof v === 'object' && v !== null) {
    const fields = Object.keys(v)
      .sort()
      .flatMap((k) => {
        const x = (v as Record<string, unknown>)[k];
        return x === undefined ? [] : [`${JSON.stringify(k)}:${canonical(x)}`];
      });
    return `{${fields.join(',')}}`;
  }
  return JSON.stringify(v) ?? 'null';
}

const isRefusal = (e: unknown): e is Error =>
  e instanceof EngineError ||
  e instanceof NoPlanError ||
  e instanceof NoGoalRaceError ||
  e instanceof MissingUnitError;

export interface Send {
  id: string;
  generation?: string;
  base: number;
  operation: Operation;
  expect?: string;
  seen?: Seen;
}

/** The version a phone confirmed last, with the id of its operation when the phone knows it. */
interface Seen {
  version: number;
  last?: string;
}

/**
 * Whether a phone's history is not the start of the account's: an older copy of the database was put
 * back, as versions never go down otherwise.
 */
const isDiverged = (db: Database, accountId: number, version: number, seen: Seen): boolean =>
  seen.version > version ||
  (seen.last !== undefined && operationAt(db, accountId, seen.version) !== seen.last);

const isToken = (v: unknown, max: number): v is string =>
  typeof v === 'string' && v.length > 0 && v.length <= max;

const isVersion = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;

/** The send's fields, or why they are not one; the operation is parsed separately. */
function sendFields(body: unknown): Omit<Send, 'operation'> | string {
  if (!isRecord(body)) return 'The body is not an object';
  const { id, generation, base, expect, after, last } = body;
  if (!isToken(id, MAX_ID)) return `id is not a string of 1 to ${MAX_ID} characters`;
  if (generation !== undefined && !isToken(generation, MAX_TOKEN))
    return 'generation is not a string';
  if (!isVersion(base)) return 'base is not a version';
  if (expect !== undefined && !isToken(expect, MAX_TOKEN)) return 'expect is not a fingerprint';
  if (after !== undefined && !isVersion(after)) return 'after is not a version';
  if (last !== undefined && (after === undefined || !isToken(last, MAX_ID)))
    return 'last is not the id of the operation at after';
  return {
    id,
    base,
    ...(generation !== undefined && { generation }),
    ...(expect !== undefined && { expect }),
    ...(after !== undefined && { seen: { version: after, ...(last !== undefined && { last }) } }),
  };
}

const newerEngine = (v: unknown): boolean =>
  isRecord(v) &&
  typeof v.engineVersion === 'string' &&
  (compareVersions(v.engineVersion, ENGINE_VERSION) ?? 0) > 0;

/** What saving an operation gave; the sync route and MCP each answer it their own way. */
export type SendResult =
  | { status: 'applied'; answer: string }
  | { status: 'unauthorized' }
  | { status: 'idReused' }
  | { status: 'download' }
  | { status: 'diverged' }
  | { status: 'refused'; error: Error }
  | { status: 'recheck'; version: number; document: TrainingDocument };

/** Applies an operation to the account's document and logs it, at most once per id. */
export function applyForAccount(
  deps: AppDeps,
  accountId: number,
  caller: Caller,
  send: Send,
): SendResult {
  const { db } = deps;
  const { operation: op } = send;
  // Over the operation alone: a retry after catching up comes on a newer base with another expect
  const hash = createHash('sha256').update(canonical(op)).digest('hex');
  return db.transaction((): SendResult => {
    if (!callerIsLive(db, caller, deps.clock())) return { status: 'unauthorized' };
    const logged = db
      .prepare('SELECT request_hash, answer FROM operations WHERE account_id = ? AND op_id = ?')
      .get(accountId, send.id) as { request_hash: string; answer: string } | undefined;
    if (logged) {
      return logged.request_hash === hash
        ? { status: 'applied', answer: logged.answer }
        : { status: 'idReused' };
    }
    const stored = loadDocument(db, accountId);
    if (stored ? stored.generation !== send.generation : send.generation !== undefined) {
      return { status: 'download' };
    }
    const version = stored?.version ?? 0;
    if (send.base > version || (send.seen && isDiverged(db, accountId, version, send.seen))) {
      return { status: 'diverged' };
    }

    let result: ReturnType<typeof applyOperation>;
    try {
      result = applyOperation(stored?.document ?? emptyDocument, op);
    } catch (e) {
      if (!isRefusal(e)) throw e;
      return { status: 'refused', error: e };
    }
    const after = result.doc;
    const print = fingerprint(after);
    if (needsExpect(op) && send.base < version && print !== send.expect) {
      return { status: 'recheck', version, document: after };
    }
    // A change the engine made that the next load would refuse is refused here, not on every later call
    try {
      checkDocument(after);
    } catch (e) {
      if (!(e instanceof InvalidDocumentError)) throw e;
      return { status: 'refused', error: e };
    }

    const now = deps.clock();
    const next = version + 1;
    const generation = stored?.generation ?? createDocument(db, accountId, emptyDocument, now);
    updateDocument(db, accountId, after, next, now);
    const answer = JSON.stringify({
      status: 'applied',
      generation,
      version: next,
      outcome: withoutTracks(result.outcome),
      fingerprint: print,
    });
    db.prepare(
      `INSERT INTO operations (account_id, version, op_id, operation, received_at, device_id, request_hash, answer)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      accountId,
      next,
      send.id,
      JSON.stringify(op),
      now.toISOString(),
      'deviceId' in caller ? caller.deviceId : null,
      hash,
      answer,
    );
    if (op.op === 'recordRuns') recordTracks(db, accountId, after, op.args.records);
    if (result.outcome.kind === 'import') {
      recordTracks(db, accountId, after, result.outcome.records);
    }
    if (op.op === 'deleteRuns') removeTracks(db, accountId, op.args.ids);
    return { status: 'applied', answer };
  });
}

function sendReply(req: Request, result: SendResult): Reply {
  switch (result.status) {
    case 'applied':
      return rawJson(200, result.answer);
    case 'unauthorized':
      return unauthorized();
    case 'idReused':
    case 'download':
    case 'diverged':
      return json(409, { status: result.status });
    case 'recheck':
      return json(409, result);
    case 'refused': {
      const { error } = result;
      if (error instanceof InvalidDocumentError) {
        req.error = errorName(error);
        return json(422, { status: 'refused', error: { name: error.name } });
      }
      // An engine error's message can quote the training; those of the others never do
      const why = error instanceof EngineError ? describeError(error) : error.message;
      req.error = `${error.name}: ${why}`;
      const problem = error instanceof EngineError ? { problem: problemOf(error) } : {};
      return json(422, {
        status: 'refused',
        error: { name: error.name, message: error.message, ...problem },
      });
    }
  }
}

/** The phone fetches the checked tracks of imported runs with GET /api/tracks/:runId. */
function withoutTracks(outcome: Outcome): unknown {
  if (outcome.kind !== 'import') return outcome;
  return { ...outcome, records: outcome.records.map((r) => ({ ...r, track: undefined })) };
}

export function registerSync(router: Router, deps: AppDeps): void {
  const { db } = deps;

  router.get(
    '/api/status',
    api(deps, (_req, accountId, _caller, account) => {
      const updatedAt = readUpdatedAt(db, accountId);
      return json(200, {
        server: SERVER_VERSION,
        engine: ENGINE_VERSION,
        minimumClient: MIN_CLIENT_VERSION,
        account: account.name,
        ...readPosition(db, accountId),
        ...(updatedAt !== undefined && { updatedAt }),
      });
    }),
  );

  router.get(
    '/api/document',
    api(deps, (_req, accountId) => {
      const stored = loadDocument(db, accountId);
      if (!stored) return json(404, { status: 'empty' });
      const last = operationAt(db, accountId, stored.version);
      return json(200, { ...stored, ...(last !== undefined && { last }) });
    }),
  );

  router.post(
    '/api/document',
    api(deps, async (req, accountId, caller) => {
      const body = await req.json(MAX_UPLOAD_BYTES);
      if (!isRecord(body)) return invalid(req, 'The body is not an object');
      let checked: {
        document: ReturnType<typeof checkDocument>;
        tracks: ReturnType<typeof checkTracks>;
      };
      try {
        const document = checkDocument(body.document);
        const tracked = new Set(document.runs.filter((r) => r.hasTrack).map((r) => r.id));
        checked = { document, tracks: checkTracks(body.tracks, tracked) };
      } catch (e) {
        if (!(e instanceof InvalidDocumentError)) throw e;
        return invalid(req, e.message, e);
      }
      return db.transaction(() => {
        if (!callerIsLive(db, caller, deps.clock())) return unauthorized();
        // The web view gives a new account an empty document, which must not stand in a phone's way
        const stored = loadDocument(db, accountId);
        const replaces = stored?.version === 0 && isEmpty(stored.document);
        if (stored && (!replaces || isEmpty(checked.document))) {
          return json(409, { status: 'notEmpty' });
        }
        clearTraining(db, accountId);
        const generation = createDocument(db, accountId, checked.document, deps.clock());
        for (const [runId, track] of checked.tracks) writeTrack(db, accountId, runId, track);
        return json(201, { generation, version: 0 });
      });
    }),
  );

  router.delete(
    '/api/document',
    api(deps, async (req, accountId, caller) => {
      const body = await req.json();
      if (!isRecord(body) || body.confirm !== 'delete') {
        return invalid(req, 'confirm is not "delete"');
      }
      return db.transaction((): Reply => {
        if (!callerIsLive(db, caller, deps.clock())) return unauthorized();
        clearTraining(db, accountId);
        return { status: 204, contentType: 'text/plain; charset=utf-8', body: '' };
      });
    }),
  );

  router.get(
    '/api/tracks/:runId',
    api(deps, (req, accountId) => {
      const track = readTrack(db, accountId, req.params['runId'] ?? '');
      return track === undefined
        ? json(404, { status: 'notFound' })
        : rawJson(200, `{"track":${track}}`);
    }),
  );

  router.get(
    '/api/operations',
    api(deps, (req, accountId) => {
      const generation = req.query.get('generation');
      const afterText = req.query.get('after') ?? '';
      if (!generation) return invalid(req, 'generation is missing');
      if (!/^\d{1,15}$/.test(afterText)) return invalid(req, 'after is not a version');
      const lastSeen = req.query.get('last') ?? undefined;
      if (lastSeen !== undefined && !isToken(lastSeen, MAX_ID)) {
        return invalid(req, 'last is not an id');
      }
      const after = Number(afterText);
      const position = readPosition(db, accountId);
      if (position?.generation !== generation) return json(409, { status: 'download' });
      const seen = { version: after, ...(lastSeen !== undefined && { last: lastSeen }) };
      if (isDiverged(db, accountId, position.version, seen)) {
        return json(409, { status: 'diverged' });
      }

      const rows = db
        .prepare(
          'SELECT version, op_id, operation FROM operations WHERE account_id = ? AND version > ? ORDER BY version LIMIT ?',
        )
        .iterate(accountId, after, PAGE_OPERATIONS) as Iterable<{
        version: number;
        op_id: string;
        operation: string;
      }>;
      // Stored text is the JSON the server wrote; it goes out as is
      const entries: string[] = [];
      let bytes = 0;
      let last = after;
      for (const row of rows) {
        const entry = `{"version":${row.version},"id":${JSON.stringify(row.op_id)},"operation":${row.operation}}`;
        const size = Buffer.byteLength(entry) + 1;
        if (entries.length > 0 && bytes + size > PAGE_BYTES) break;
        entries.push(entry);
        bytes += size;
        last = row.version;
      }
      const more = last < position.version;
      // For a phone that has none yet, from an older app; without it a restore can go unnoticed
      const atAfter = lastSeen === undefined ? operationAt(db, accountId, after) : undefined;
      const seenLast = atAfter === undefined ? '' : `,"last":${JSON.stringify(atAfter)}`;
      return rawJson(
        200,
        `{"generation":${JSON.stringify(generation)},"version":${position.version},"operations":[${entries.join(',')}],"more":${more}${seenLast}}`,
      );
    }),
  );

  router.post(
    '/api/operations',
    api(deps, async (req, accountId, caller) => {
      const body = await req.json(MAX_UPLOAD_BYTES);
      const fields = sendFields(body);
      if (typeof fields === 'string') return invalid(req, fields);
      const raw = (body as Record<string, unknown>).operation;
      // Before the parse: a newer engine may send kinds and fields this one does not know
      if (newerEngine(raw)) return json(422, { status: 'updateServer', engine: ENGINE_VERSION });
      let operation: Operation;
      try {
        operation = parseOperation(raw, accountToday(deps.db, accountId, deps.clock()));
      } catch (e) {
        if (!(e instanceof InvalidOperationError)) throw e;
        return invalid(req, e.message, e);
      }
      if (needsExpect(operation) && fields.expect === undefined) {
        return invalid(req, `expect is required for ${operation.op}`);
      }
      return sendReply(req, applyForAccount(deps, accountId, caller, { ...fields, operation }));
    }),
  );
}
