import type {
  IncomingHttpHeaders,
  IncomingMessage,
  RequestListener,
  ServerResponse,
} from 'node:http';
import { performance } from 'node:perf_hooks';
import { InvalidDocumentError, InvalidOperationError } from '@plansays/training';
import type { Html } from './html.js';

export const MAX_BODY_BYTES = 8 * 1024 * 1024;
// A first upload of a long history, or a big import, carries tracks
export const MAX_UPLOAD_BYTES = 64 * 1024 * 1024;
// Page forms and the token exchange are tiny; signed-out visitors must not send megabytes
export const MAX_FORM_BYTES = 64 * 1024;
const LINGER_MS = 1000;
// A fast client sends far more than 64 KiB before it reads the answer; a smaller cap loses the answer.
const LINGER_BYTES = MAX_BODY_BYTES;

const APP_ORIGIN = 'capacitor://localhost';
const CSP = "default-src 'self'; form-action 'self'; frame-ancestors 'none'";

export interface LogLine {
  method: string;
  path: string;
  status: number;
  ms: number;
  account?: number;
  error?: string;
  /** The MCP method, and the tool for a tool call. */
  rpc?: string;
}

export interface Reply {
  status: number;
  contentType: string;
  body: string | Buffer;
  headers?: Record<string, string>;
}

export interface Request {
  readonly method: string;
  readonly path: string;
  readonly query: URLSearchParams;
  readonly params: Readonly<Record<string, string>>;
  readonly headers: IncomingHttpHeaders;
  readonly raw: IncomingMessage;
  /** The account served, for the log line. */
  account?: number;
  /** Why a handled request failed, for the log line: an error's name and path, never its message. */
  error?: string;
  /** The MCP method served, for the log line. */
  rpc?: string;
  json(max?: number): Promise<unknown>;
  form(): Promise<URLSearchParams>;
}

export type Handler = (req: Request) => Reply | Promise<Reply>;

/** An answer a handler or body reader throws to stop with a JSON status. */
export class HttpError extends Error {
  override name = 'HttpError';
  constructor(
    readonly status: number,
    readonly answer: { status: string } & Record<string, unknown>,
    readonly headers: Record<string, string> = {},
  ) {
    super(answer.status);
  }
}

export function json(status: number, value: unknown, headers?: Record<string, string>): Reply {
  return {
    status,
    contentType: 'application/json; charset=utf-8',
    body: JSON.stringify(value),
    ...(headers && { headers }),
  };
}

export function htmlReply(status: number, doc: Html, headers?: Record<string, string>): Reply {
  return {
    status,
    contentType: 'text/html; charset=utf-8',
    body: doc.value,
    // Browsers send `Origin: null` on a form post from a no-referrer page; the form check needs it.
    headers: { 'Content-Security-Policy': CSP, 'Referrer-Policy': 'same-origin', ...headers },
  };
}

export function redirect(location: string, headers?: Record<string, string>): Reply {
  return {
    status: 303,
    contentType: 'text/plain; charset=utf-8',
    body: '',
    headers: { ...headers, Location: location },
  };
}

interface Route {
  method: string;
  segments: string[];
  handler: Handler;
}

// An address can be encoded more than once; one that still is after this many times is left out
const MAX_DECODINGS = 5;

/** Without what comes after /calendar/, and without anything as long as a secret (secrets.ts). */
const withoutSecrets = (path: string): string =>
  path.replace(/\/calendar(?:\/|%2f)[^]*/i, '/calendar/…').replace(/[\w-]{43,}/g, '…');

/** Whether decoding brings out a secret. Not decodeURIComponent: it gives up at one bad part. */
function hidesSecret(path: string): boolean {
  let decoded = path;
  for (let i = 0; i < MAX_DECODINGS; i++) {
    const before = decoded;
    decoded = before.replace(/%([\da-f]{2})/gi, (_, hex: string) =>
      String.fromCharCode(parseInt(hex, 16)),
    );
    if (withoutSecrets(decoded) !== decoded) return true;
    if (decoded === before) return false;
  }
  return true;
}

/** The path as the log may have it: the address of a calendar is a secret. */
function loggedPath(path: string): string {
  const shown = withoutSecrets(path);
  return hidesSecret(shown) ? '/…' : shown;
}

export class Router {
  readonly #routes: Route[] = [];

  get(pattern: string, handler: Handler): void {
    this.#add('GET', pattern, handler);
  }

  post(pattern: string, handler: Handler): void {
    this.#add('POST', pattern, handler);
  }

  delete(pattern: string, handler: Handler): void {
    this.#add('DELETE', pattern, handler);
  }

  #add(method: string, pattern: string, handler: Handler): void {
    this.#routes.push({ method, segments: pattern.split('/').slice(1), handler });
  }

  listener(log: (line: LogLine) => void): RequestListener {
    return (raw, res) => {
      const started = performance.now();
      const method = raw.method ?? 'GET';
      const target = raw.url ?? '/';
      const queryAt = target.indexOf('?');
      const path = queryAt === -1 ? target : target.slice(0, queryAt);
      const req = makeRequest(raw, method, path, target.slice(path.length + 1));
      let error: string | undefined;
      const cors = allowsApp(req) ? corsHeaders : undefined;
      this.#dispatch(req)
        .catch((e: unknown) => {
          if (e instanceof HttpError) return json(e.status, e.answer, e.headers);
          error = errorName(e);
          return json(500, { status: 'error' });
        })
        .then((reply) => {
          if (cors && method !== 'OPTIONS')
            reply = { ...reply, headers: { ...cors, ...reply.headers } };
          let status = reply.status;
          try {
            send(res, reply);
          } catch (e) {
            error = errorName(e);
            status = 500;
            if (res.headersSent) res.destroy();
            else send(res, json(500, { status: 'error' }));
          }
          const line: LogLine = {
            method,
            path: loggedPath(path),
            status,
            ms: Math.round(performance.now() - started),
          };
          if (req.account !== undefined) line.account = req.account;
          if (req.rpc !== undefined) line.rpc = req.rpc;
          error ??= req.error;
          if (error !== undefined) line.error = error;
          log(line);
        })
        .catch((e: unknown) => {
          console.error(`Could not answer or log ${method} ${loggedPath(path)}: ${errorName(e)}`);
          res.destroy();
        });
    };
  }

  async #dispatch(req: Request & { params: Record<string, string> }): Promise<Reply> {
    const segments = req.path.split('/').slice(1);
    if (req.method === 'OPTIONS' && allowsApp(req)) {
      return {
        status: 204,
        contentType: 'text/plain; charset=utf-8',
        body: '',
        headers: {
          ...corsHeaders,
          'Access-Control-Allow-Methods': 'GET, POST, DELETE',
          'Access-Control-Allow-Headers': allowedHeaders(req),
          'Access-Control-Max-Age': '600',
        },
      };
    }
    // Node leaves the body out of an answer to HEAD.
    const method = req.method === 'HEAD' ? 'GET' : req.method;
    const allowed: string[] = [];
    for (const route of this.#routes) {
      const params = match(route.segments, segments);
      if (!params) continue;
      if (route.method !== method) {
        allowed.push(route.method);
        continue;
      }
      Object.assign(req.params, params);
      return route.handler(req);
    }
    if (allowed.length)
      return json(405, { status: 'methodNotAllowed' }, { Allow: allowed.join(', ') });
    return json(404, { status: 'notFound' });
  }
}

// Only the app's web view origin may call /api/* and GET /health (the connect probe)
const allowsApp = (req: Request): boolean =>
  (req.path.startsWith('/api/') || (req.path === '/health' && req.method === 'GET')) &&
  req.headers.origin === APP_ORIGIN;

const APP_HEADERS = [
  'Authorization',
  'Content-Type',
  'PlanSays-Client-Version',
  'PlanSays-Language',
  'PlanSays-Time-Zone',
  'PlanSays-Waiting',
];

// A newer app may send an PlanSays- header this server doesn't know: allowed, so sync keeps working
function allowedHeaders(req: Request): string {
  const asked = (req.headers['access-control-request-headers'] ?? '').split(',');
  const newer = asked
    .map((name) => name.trim())
    .filter((name) => /^plansays-[a-z\d-]+$/i.test(name));
  return [...APP_HEADERS, ...newer].join(', ');
}

const corsHeaders = { 'Access-Control-Allow-Origin': APP_ORIGIN, Vary: 'Origin' };

/** The error's name, and where in the data it failed for a document or operation check. */
export function errorName(e: unknown): string {
  if (e instanceof InvalidDocumentError || e instanceof InvalidOperationError) {
    return `${e.name} at ${e.path}`;
  }
  return e instanceof Error ? e.name : typeof e;
}

function match(pattern: string[], segments: string[]): Record<string, string> | undefined {
  if (pattern.length !== segments.length) return undefined;
  const params: Record<string, string> = {};
  for (const [i, part] of pattern.entries()) {
    const segment = segments[i] ?? '';
    if (part.startsWith(':')) {
      if (!segment) return undefined;
      try {
        params[part.slice(1)] = decodeURIComponent(segment);
      } catch {
        throw new HttpError(400, { status: 'invalid' });
      }
    } else if (part !== segment) return undefined;
  }
  return params;
}

function makeRequest(
  raw: IncomingMessage,
  method: string,
  path: string,
  query: string,
): Request & { params: Record<string, string> } {
  let bodyRead = false;
  const readOnce = (type: string, max: number) => {
    if (bodyRead) throw new Error('The request body was already read');
    bodyRead = true;
    return readBody(raw, type, max);
  };
  return {
    method,
    path,
    query: new URLSearchParams(query),
    params: {},
    headers: raw.headers,
    raw,
    async json(max = MAX_BODY_BYTES) {
      const text = await readOnce('application/json', max);
      try {
        return JSON.parse(text) as unknown;
      } catch {
        throw new HttpError(400, { status: 'invalid', message: 'The body is not JSON' });
      }
    },
    async form() {
      return new URLSearchParams(
        await readOnce('application/x-www-form-urlencoded', MAX_FORM_BYTES),
      );
    },
  };
}

function mediaType(headers: IncomingHttpHeaders): string {
  return (headers['content-type'] ?? '').split(';', 1)[0]?.trim().toLowerCase() ?? '';
}

function readBody(raw: IncomingMessage, type: string, max: number): Promise<string> {
  if (mediaType(raw.headers) !== type) {
    return Promise.reject(new HttpError(415, { status: 'unsupportedType' }));
  }
  if (Number(raw.headers['content-length'] ?? 0) > max) {
    return Promise.reject(tooLarge(raw));
  }
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    raw.on('data', (chunk: Buffer) => {
      if (size > max) return;
      size += chunk.length;
      if (size > max) {
        chunks.length = 0;
        reject(tooLarge(raw));
      } else chunks.push(chunk);
    });
    raw.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    raw.on('error', reject);
  });
}

/** Answers at once and closes the connection, without reading the rest of the body. */
function tooLarge(raw: IncomingMessage): HttpError {
  const socket = raw.socket;
  // Node destroys a `Connection: close` socket as soon as the answer is written; a client still
  // sending would get a reset before reading the answer. Keep reading briefly, then destroy.
  socket.destroySoon = () => {
    socket.end();
    let drained = 0;
    const timer = setTimeout(() => socket.destroy(), LINGER_MS);
    socket.on('data', (chunk: Buffer) => {
      drained += chunk.length;
      if (drained > LINGER_BYTES) socket.destroy();
    });
    socket.once('close', () => clearTimeout(timer));
  };
  return new HttpError(413, { status: 'tooLarge' }, { Connection: 'close' });
}

function send(res: ServerResponse, reply: Reply): void {
  res.writeHead(reply.status, {
    'Content-Type': reply.contentType,
    // The length of a 304 would be that of the answer it stands for
    ...(reply.status !== 304 && { 'Content-Length': Buffer.byteLength(reply.body) }),
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    ...reply.headers,
  });
  res.end(reply.body);
}
