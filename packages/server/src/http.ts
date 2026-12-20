import type {
  IncomingHttpHeaders,
  IncomingMessage,
  RequestListener,
  ServerResponse,
} from 'node:http';
import { performance } from 'node:perf_hooks';
import type { Html } from './html.js';

export const MAX_BODY_BYTES = 8 * 1024 * 1024;

const CSP = "default-src 'self'; form-action 'self'; frame-ancestors 'none'";

export interface LogLine {
  method: string;
  path: string;
  status: number;
  ms: number;
  account?: number;
  error?: string;
}

export interface Reply {
  status: number;
  contentType: string;
  body: string;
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
  json(): Promise<unknown>;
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
    headers: { 'Content-Security-Policy': CSP, ...headers },
  };
}

export function redirect(location: string): Reply {
  return {
    status: 303,
    contentType: 'text/plain; charset=utf-8',
    body: '',
    headers: { Location: location },
  };
}

interface Route {
  method: string;
  segments: string[];
  handler: Handler;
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
      this.#dispatch(req)
        .catch((e: unknown) => {
          if (e instanceof HttpError) return json(e.status, e.answer, e.headers);
          error = e instanceof Error ? e.name : typeof e;
          return json(500, { status: 'error' });
        })
        .then((reply) => {
          send(res, reply);
          const line: LogLine = {
            method,
            path,
            status: reply.status,
            ms: Math.round(performance.now() - started),
          };
          if (req.account !== undefined) line.account = req.account;
          if (error !== undefined) line.error = error;
          log(line);
        });
    };
  }

  async #dispatch(req: Request & { params: Record<string, string> }): Promise<Reply> {
    const segments = req.path.split('/').slice(1);
    const allowed: string[] = [];
    for (const route of this.#routes) {
      const params = match(route.segments, segments);
      if (!params) continue;
      if (route.method !== req.method) {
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
  return {
    method,
    path,
    query: new URLSearchParams(query),
    params: {},
    headers: raw.headers,
    raw,
    async json() {
      const text = await readBody(raw, 'application/json');
      try {
        return JSON.parse(text) as unknown;
      } catch {
        throw new HttpError(400, { status: 'invalid' });
      }
    },
    async form() {
      return new URLSearchParams(await readBody(raw, 'application/x-www-form-urlencoded'));
    },
  };
}

function mediaType(headers: IncomingHttpHeaders): string {
  return (headers['content-type'] ?? '').split(';', 1)[0]?.trim().toLowerCase() ?? '';
}

function readBody(raw: IncomingMessage, type: string): Promise<string> {
  if (mediaType(raw.headers) !== type) {
    return Promise.reject(new HttpError(415, { status: 'unsupportedType' }));
  }
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    // An oversized body is read to its end and thrown away, so the client gets the answer.
    let tooLarge = Number(raw.headers['content-length'] ?? 0) > MAX_BODY_BYTES;
    raw.on('data', (chunk: Buffer) => {
      if (tooLarge) return;
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        tooLarge = true;
        chunks.length = 0;
      } else chunks.push(chunk);
    });
    raw.on('end', () => {
      if (tooLarge) reject(new HttpError(413, { status: 'tooLarge' }));
      else resolve(Buffer.concat(chunks).toString('utf8'));
    });
    raw.on('error', reject);
  });
}

function send(res: ServerResponse, reply: Reply): void {
  res.writeHead(reply.status, {
    'Content-Type': reply.contentType,
    'Content-Length': Buffer.byteLength(reply.body),
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    ...reply.headers,
  });
  res.end(reply.body);
}
