import { readProblem } from '@plansays/engine';
import type { Problem, TrackPoint } from '@plansays/engine';
import {
  InvalidDocumentError,
  InvalidOperationError,
  checkDocument,
  checkTracks,
  parseOperation,
} from '@plansays/training';
import type { Operation, TrainingDocument } from '@plansays/training';
import { isAtLeast, versionOf } from '../version';
import type { Confirmed, QueueEntry } from './types';

type Failure = 'unauthorized' | 'offline' | 'invalid' | 'updateApp' | 'updateServer';
type Refusal = { status: Failure };

// The part of the server's outcome the phone reads; the server leaves out each record's track
export type ServerOutcome =
  | { kind: 'none' }
  | { kind: 'log'; warnings: string[] }
  | { kind: 'import'; warnings: string[]; records: { id: string }[] };

export type SendAnswer =
  | {
      status: 'applied';
      generation: string;
      version: number;
      fingerprint: string;
      outcome: ServerOutcome;
    }
  | { status: 'recheck'; version: number; document: TrainingDocument }
  | { status: 'refused'; error: { name: string; problem?: Problem } }
  | {
      status:
        | 'updateServer'
        | 'updateApp'
        | 'download'
        | 'diverged'
        | 'idReused'
        | 'invalid'
        | 'tooLarge'
        | 'unauthorized'
        | 'offline';
    };

export type ServerStatus = {
  account: string;
  generation?: string;
  version?: number;
  updatedAt?: string;
  minimumClient: string;
};

export type LogPage = {
  operations: { version: number; id: string; operation: Operation }[];
  more: boolean;
  // The id of the operation at the phone's version, when the phone named none
  last?: string;
};

// What the phone confirmed last. A server whose history does not hold it answers diverged
export type Seen = Pick<Confirmed, 'version' | 'last'>;

export type Client = {
  probe(address: string): Promise<'openrun' | 'other' | 'offline'>;
  status(): Promise<ServerStatus | Refusal>;
  send(entry: QueueEntry, generation: string | undefined, seen: Seen): Promise<SendAnswer>;
  operations(
    generation: string,
    seen: Seen,
  ): Promise<LogPage | { status: 'download' | 'diverged' | Failure }>;
  document(): Promise<({ generation: string } & Confirmed) | { status: 'empty' | Failure }>;
  track(runId: string): Promise<TrackPoint[] | { status: 'notFound' | Failure }>;
  upload(
    doc: TrainingDocument,
    tracks: ReadonlyMap<string, TrackPoint[]>,
  ): Promise<
    { generation: string } | { status: 'notEmpty' | 'tooLarge' | Exclude<Failure, 'updateApp'> }
  >;
  clear(): Promise<'cleared' | Exclude<Failure, 'updateApp'>>;
  token(code: string, verifier: string): Promise<string | 'refused' | 'offline'>;
};

type DeviceOptions = {
  key: () => Promise<string | undefined>;
  // The ids of the treadmill runs waiting for their speeds, in the order they were imported, read at
  // each request
  waiting?: () => readonly string[];
};

// A page that the server serves to a signed-in runner: the browser sends the cookie by itself. Only a
// phone knows which runs wait, so it never sends that list
type SessionOptions = { session: true };

export type ClientOptions = {
  address: string;
  fetch?: typeof fetch;
  version?: string;
  // The language in use with the region of the device, such as "hu-HU", read at each request
  language?: () => string;
} & (DeviceOptions | SessionOptions);

// The server refuses a longer list, so only the most recently imported runs are sent
const MAX_WAITING = 100;

const CHECK_TIMEOUT_MS = 5000;

// An older server knows only the format of the test versions: it refuses this app's training, or
// keeps it in a database that a newer server refuses to open
const MIN_SERVER_VERSION = '0.2.0';

const LANGUAGE_HEADER = 'OpenRun-Language';
// An older server can refuse the header in the preflight, and then every request fails
const LANGUAGE_SERVER_VERSION = '0.3.0';

// Only the error's name: its message may carry the address, the key or a body
const trace = (what: string, e: unknown): void =>
  console.warn(what, e instanceof Error ? e.name : typeof e);

const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];

export function checkAddress(text: string): string | undefined {
  let url: URL;
  try {
    url = new URL(text.trim());
  } catch {
    return undefined;
  }
  const secure = url.protocol === 'https:';
  const local = url.protocol === 'http:' && LOCAL_HOSTS.includes(url.hostname);
  if (!secure && !local) return undefined;
  if (url.pathname !== '/' || url.search || url.hash || url.username || url.password) {
    return undefined;
  }
  return url.origin;
}

type Reply = { code: number; body: unknown };

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const isText = (v: unknown): v is string => typeof v === 'string' && v !== '';

const isVersion = (v: unknown): v is number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;

const isWarnings = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((w) => typeof w === 'string');

// A log line takes a name or a code from the server, and no other text of it
const nameOr = (v: unknown, other: string): string =>
  typeof v === 'string' && /^[A-Za-z0-9-]{1,40}$/.test(v) ? v : other;

function outcomeOf(v: unknown): ServerOutcome | undefined {
  if (!isRecord(v)) return undefined;
  if (v.kind === 'none') return { kind: 'none' };
  if (v.kind === 'log')
    return isWarnings(v.warnings) ? { kind: 'log', warnings: v.warnings } : undefined;
  if (v.kind !== 'import' || !isWarnings(v.warnings) || !Array.isArray(v.records)) return undefined;
  const ids = v.records.map((r: unknown) => (isRecord(r) ? r.id : undefined));
  if (!ids.every(isText)) return undefined;
  return { kind: 'import', warnings: v.warnings, records: ids.map((id) => ({ id })) };
}

// The answers every route can give, by HTTP status alone
function common(code: number): Failure | 'tooLarge' | undefined {
  if (code === 401) return 'unauthorized';
  if (code === 426) return 'updateApp';
  if (code === 413) return 'tooLarge';
  if (code === 400) return 'invalid';
  if (code >= 500) return 'offline';
  return undefined;
}

export function createClient(opts: ClientOptions): Client {
  const version = opts.version ?? __APP_VERSION__;
  // A redirect could carry the bearer key elsewhere: it is refused, and reads as offline
  const doFetch = (input: string, init: RequestInit): Promise<Response> =>
    (opts.fetch ?? fetch)(input, {
      ...init,
      redirect: 'error',
      ...('session' in opts && { credentials: 'same-origin' }),
    });

  // A server older than the app refuses a header it doesn't know in the preflight, which looks like
  // no connection. Plan Says Run answers without those headers but not with them: it is too old. An answer
  // to both means the connection dropped for a moment. It is asked again at the end, as the
  // connection can also drop between the checks
  async function tooOld(headers: Record<string, string>): Promise<boolean> {
    const answers = async () =>
      (await probe(opts.address, AbortSignal.timeout(CHECK_TIMEOUT_MS))) === 'openrun';
    if (!(await answers())) return false;
    const signal = AbortSignal.timeout(CHECK_TIMEOUT_MS);
    try {
      await doFetch(`${opts.address}/api/status`, { method: 'GET', headers, signal });
      return false;
    } catch (e) {
      trace('The server did not answer the status check', e);
      return !signal.aborted && (await answers());
    }
  }

  let serverVersion: unknown;
  // Whether the server answered; the version known stays when it did not
  async function readVersion(signal?: AbortSignal): Promise<boolean> {
    const health = await readHealth(opts.address, signal);
    if (typeof health === 'string') return false;
    serverVersion = health.server;
    return true;
  }

  const knowsLanguage = () => isAtLeast(serverVersion, LANGUAGE_SERVER_VERSION);

  // Asked before the first request, until it is new enough: no training reaches an older server
  async function serverProblem(): Promise<'offline' | 'updateServer' | undefined> {
    if (isAtLeast(serverVersion, MIN_SERVER_VERSION)) return undefined;
    // Another page in between, such as a sign-in to a network, is no answer of the server
    if (!(await readVersion())) return 'offline';
    if (isAtLeast(serverVersion, MIN_SERVER_VERSION)) return undefined;
    console.warn(`The server is too old: ${versionOf(serverVersion) ?? 'unknown version'}`);
    return 'updateServer';
  }

  // Training this version can't read is from a later one only when the server is newer than the
  // app. The version is read again, as the server may have been updated since the first request
  async function unreadable(): Promise<'updateApp' | 'invalid'> {
    await readVersion();
    const server = versionOf(serverVersion);
    return server !== undefined && !isAtLeast(version, server) ? 'updateApp' : 'invalid';
  }

  async function call(
    method: string,
    path: string,
    init: { body?: unknown; auth?: boolean } = {},
  ): Promise<Reply | 'offline' | 'unauthorized' | 'updateServer'> {
    const headers: Record<string, string> = { 'OpenRun-Client-Version': version };
    if (init.auth !== false) {
      if (!('session' in opts)) {
        const key = await opts.key();
        if (key === undefined) return 'unauthorized';
        headers.Authorization = `Bearer ${key}`;
        if (opts.waiting) headers['OpenRun-Waiting'] = opts.waiting().slice(-MAX_WAITING).join(',');
      }
      headers['OpenRun-Time-Zone'] = Intl.DateTimeFormat().resolvedOptions().timeZone;
    }
    const problem = await serverProblem();
    if (problem !== undefined) return problem;
    const language = knowsLanguage() ? opts.language?.() : undefined;
    const body = init.body === undefined ? undefined : JSON.stringify(init.body);
    let response: Response;
    try {
      response = await doFetch(`${opts.address}${path}`, {
        method,
        headers: {
          ...headers,
          ...(language !== undefined && { [LANGUAGE_HEADER]: language }),
          ...(body !== undefined && { 'Content-Type': 'application/json' }),
        },
        ...(body !== undefined && { body }),
      });
    } catch (e) {
      trace('The server could not be reached', e);
      // The rest is about a refused preflight, which a page of the server itself does not need
      if ('session' in opts) return 'offline';
      // An older server was put back and refused the language in the preflight, so the request never
      // reached it: it goes again without
      if (language !== undefined && (await readVersion(AbortSignal.timeout(CHECK_TIMEOUT_MS)))) {
        if (!knowsLanguage()) return call(method, path, init);
      }
      // Without the language, which says nothing about whether the server is too old
      return (await tooOld(headers)) ? 'updateServer' : 'offline';
    }
    if (response.status === 204) return { code: 204, body: undefined };
    try {
      return { code: response.status, body: await response.json() };
    } catch {
      return { code: response.status, body: undefined };
    }
  }

  // An answer the route did not define, or one that does not parse, is invalid
  const refusal = (reply: Reply): Failure | 'tooLarge' => common(reply.code) ?? 'invalid';

  async function status(): Promise<ServerStatus | Refusal> {
    const reply = await call('GET', '/api/status');
    if (typeof reply === 'string') return { status: reply };
    const b = reply.body;
    if (
      reply.code !== 200 ||
      !isRecord(b) ||
      !isText(b.account) ||
      !isText(b.minimumClient) ||
      (b.generation !== undefined && !isText(b.generation)) ||
      (b.version !== undefined && !isVersion(b.version)) ||
      (b.updatedAt !== undefined && !isText(b.updatedAt))
    ) {
      return { status: keepApp(refusal(reply)) };
    }
    return {
      account: b.account,
      minimumClient: b.minimumClient,
      ...(b.generation !== undefined && { generation: b.generation }),
      ...(b.version !== undefined && { version: b.version }),
      ...(b.updatedAt !== undefined && { updatedAt: b.updatedAt }),
    };
  }

  async function send(
    entry: QueueEntry,
    generation: string | undefined,
    seen: Seen,
  ): Promise<SendAnswer> {
    const reply = await call('POST', '/api/operations', {
      body: {
        id: entry.id,
        base: entry.base,
        operation: entry.operation,
        ...(generation !== undefined && { generation }),
        ...(entry.expect !== undefined && { expect: entry.expect }),
        after: seen.version,
        ...(seen.last !== undefined && { last: seen.last }),
      },
    });
    if (typeof reply === 'string') return { status: reply };
    const b = reply.body;
    const named = isRecord(b) ? b.status : undefined;
    if (reply.code === 200 && isRecord(b) && named === 'applied') {
      const outcome = outcomeOf(b.outcome);
      if (!isText(b.generation) || !isVersion(b.version) || !isText(b.fingerprint) || !outcome) {
        return { status: 'invalid' };
      }
      return {
        status: 'applied',
        generation: b.generation,
        version: b.version,
        fingerprint: b.fingerprint,
        outcome,
      };
    }
    if (reply.code === 409 && isRecord(b)) {
      if (named === 'download' || named === 'diverged' || named === 'idReused') {
        return { status: named };
      }
      if (named === 'recheck' && isVersion(b.version)) {
        try {
          return { status: 'recheck', version: b.version, document: checkDocument(b.document) };
        } catch (e) {
          if (e instanceof InvalidDocumentError) return { status: await unreadable() };
          throw e;
        }
      }
    }
    if (reply.code === 422 && isRecord(b)) {
      if (named === 'updateServer') return { status: 'updateServer' };
      if (named === 'refused' && isRecord(b.error) && isText(b.error.name)) {
        const { name, problem } = b.error;
        const code = isRecord(problem) ? nameOr(problem.code, 'unknown code') : 'no code';
        console.warn(
          `The server refused ${entry.operation.op}: ${nameOr(name, 'unknown name')}, ${code}`,
        );
        return {
          status: 'refused',
          error: { name, ...(problem !== undefined && { problem: readProblem(problem) }) },
        };
      }
    }
    return { status: refusal(reply) };
  }

  async function operations(
    generation: string,
    seen: Seen,
  ): Promise<LogPage | { status: 'download' | 'diverged' | Failure }> {
    // A catch-up starts here: the server may have been updated since it was last asked
    if (opts.language !== undefined && serverVersion !== undefined && !knowsLanguage()) {
      await readVersion(AbortSignal.timeout(CHECK_TIMEOUT_MS));
    }
    const query = new URLSearchParams({
      generation,
      after: String(seen.version),
      ...(seen.last !== undefined && { last: seen.last }),
    });
    const reply = await call('GET', `/api/operations?${query}`);
    if (typeof reply === 'string') return { status: reply };
    const b = reply.body;
    if (reply.code === 409 && isRecord(b)) {
      if (b.status === 'download' || b.status === 'diverged') return { status: b.status };
    }
    if (
      reply.code === 200 &&
      isRecord(b) &&
      Array.isArray(b.operations) &&
      typeof b.more === 'boolean'
    ) {
      const today = new Date().toISOString().slice(0, 10) as Parameters<typeof parseOperation>[1];
      try {
        const entries = b.operations.map((e: unknown) => {
          if (!isRecord(e) || !isVersion(e.version) || !isText(e.id)) {
            throw new InvalidOperationError('operations', 'has an entry that is not valid');
          }
          return { version: e.version, id: e.id, operation: parseOperation(e.operation, today) };
        });
        return { operations: entries, more: b.more, ...(isText(b.last) && { last: b.last }) };
      } catch (e) {
        if (e instanceof InvalidOperationError) return { status: await unreadable() };
        throw e;
      }
    }
    return { status: keepApp(refusal(reply)) };
  }

  async function document(): ReturnType<Client['document']> {
    const reply = await call('GET', '/api/document');
    if (typeof reply === 'string') return { status: reply };
    const b = reply.body;
    if (reply.code === 404 && isRecord(b) && b.status === 'empty') return { status: 'empty' };
    if (reply.code === 200 && isRecord(b) && isText(b.generation) && isVersion(b.version)) {
      try {
        return {
          generation: b.generation,
          version: b.version,
          ...(isText(b.last) && { last: b.last }),
          doc: checkDocument(b.document),
        };
      } catch (e) {
        if (e instanceof InvalidDocumentError) return { status: await unreadable() };
        throw e;
      }
    }
    return { status: keepApp(refusal(reply)) };
  }

  async function track(runId: string): ReturnType<Client['track']> {
    const reply = await call('GET', `/api/tracks/${encodeURIComponent(runId)}`);
    if (typeof reply === 'string') return { status: reply };
    const b = reply.body;
    if (reply.code === 404 && isRecord(b) && b.status === 'notFound') return { status: 'notFound' };
    if (reply.code === 200 && isRecord(b)) {
      try {
        const checked = checkTracks({ [runId]: b.track }, new Set([runId])).get(runId);
        if (checked) return [...checked];
      } catch (e) {
        if (e instanceof InvalidDocumentError) return { status: await unreadable() };
        throw e;
      }
    }
    return { status: keepApp(refusal(reply)) };
  }

  async function upload(
    doc: TrainingDocument,
    tracks: ReadonlyMap<string, TrackPoint[]>,
  ): ReturnType<Client['upload']> {
    const reply = await call('POST', '/api/document', {
      body: { document: doc, tracks: Object.fromEntries(tracks) },
    });
    if (typeof reply === 'string') return { status: reply };
    const b = reply.body;
    if (reply.code === 201 && isRecord(b) && isText(b.generation)) {
      return { generation: b.generation };
    }
    if (reply.code === 409 && isRecord(b) && b.status === 'notEmpty') return { status: 'notEmpty' };
    const why = refusal(reply);
    return { status: why === 'updateApp' ? 'invalid' : why };
  }

  async function clear(): ReturnType<Client['clear']> {
    const reply = await call('DELETE', '/api/document', { body: { confirm: 'delete' } });
    if (typeof reply === 'string') return reply;
    if (reply.code === 204) return 'cleared';
    return narrow(refusal(reply));
  }

  async function token(code: string, verifier: string): Promise<string | 'refused' | 'offline'> {
    const form = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      code_verifier: verifier,
      client_id: 'openrun-app',
      redirect_uri: 'openrun://connected',
    });
    let response: Response;
    try {
      response = await doFetch(`${opts.address}/api/token`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'OpenRun-Client-Version': version,
        },
        body: form.toString(),
      });
    } catch (e) {
      trace('The server could not be reached', e);
      return 'offline';
    }
    if (response.status >= 500) return 'offline';
    let body: unknown;
    try {
      body = await response.json();
    } catch (e) {
      trace('The server’s answer is not JSON', e);
      return 'refused';
    }
    return response.status === 200 && isRecord(body) && isText(body.access_token)
      ? body.access_token
      : 'refused';
  }

  async function probe(
    address: string,
    signal?: AbortSignal,
  ): Promise<'openrun' | 'other' | 'offline'> {
    const health = await readHealth(address, signal);
    return typeof health === 'string' ? health : 'openrun';
  }

  async function readHealth(
    address: string,
    signal?: AbortSignal,
  ): Promise<{ server: unknown } | 'other' | 'offline'> {
    let response: Response;
    try {
      response = await doFetch(`${address}/health`, { method: 'GET', ...(signal && { signal }) });
    } catch (e) {
      trace('The server could not be reached', e);
      return 'offline';
    }
    // Another page, such as a gateway's or a sign-in to a network
    const notOurServer = () =>
      console.warn(`The answer is not Plan Says Run's: HTTP ${response.status}`);
    if (response.status >= 500) {
      notOurServer();
      return 'offline';
    }
    try {
      const body: unknown = await response.json();
      if (isRecord(body) && body.app === 'openrun') return { server: body.server };
    } catch (e) {
      trace('The server’s answer is not JSON', e);
    }
    notOurServer();
    return 'other';
  }

  return { probe, status, send, operations, document, track, upload, clear, token };
}

// Routes that send no large body cannot answer tooLarge
const keepApp = (why: Failure | 'tooLarge'): Failure => (why === 'tooLarge' ? 'invalid' : why);

// Routes that answer nothing this version could fail to read
function narrow(why: Failure | 'tooLarge'): Exclude<Failure, 'updateApp'> {
  return why === 'updateApp' || why === 'tooLarge' ? 'invalid' : why;
}
