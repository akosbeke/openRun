import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { extname, join, relative, sep } from 'node:path';
import { gzipSync } from 'node:zlib';
import type { AppDeps } from './app.js';
import { ConfigError } from './config.js';
import { redirect, type Reply, type Request, type Router } from './http.js';
import { readSession } from './sessions.js';

interface AppFile {
  contentType: string;
  body: Buffer;
  /** The compressed body, for a text file. */
  gzip?: Buffer;
}

/** The built app, held in memory: no request names a path on disk. */
export interface WebApp {
  page: AppFile;
  /** The page's content policy, with the hashes of its inline scripts. */
  policy: string;
  /** The other files, by the path each is served at. */
  files: ReadonlyMap<string, AppFile>;
}

const TEXT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
};
const BINARY_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};
// The build puts a hash of the content in these files' names
const ASSET_CACHE = 'public, max-age=31536000, immutable';

function readFile(file: string): AppFile {
  const extension = extname(file);
  const body = readFileSync(file);
  const text = TEXT_TYPES[extension];
  if (text) return { contentType: text, body, gzip: gzipSync(body) };
  const binary = BINARY_TYPES[extension];
  if (!binary) throw new ConfigError(`The web view has a file of an unknown type: ${file}`);
  return { contentType: binary, body };
}

/** Reads the built app in a folder; undefined when the folder has no index.html. */
export function loadWebApp(dir: string): WebApp | undefined {
  const index = join(dir, 'index.html');
  if (!existsSync(index)) return undefined;
  const page = readFile(index);
  const files = new Map<string, AppFile>();
  for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    const file = join(entry.parentPath, entry.name);
    // A name with a dot in front is the computer's own, such as .DS_Store
    if (entry.isDirectory() || entry.name.startsWith('.') || file === index) continue;
    files.set(`/${relative(dir, file).split(sep).join('/')}`, readFile(file));
  }
  return { page, policy: contentPolicy(page.body), files };
}

/** The web view the server starts with: one named by APP_DIR must be there, the usual one may not. */
export function configuredWebApp(appDir: string | undefined, usualDir: string): WebApp | undefined {
  const webApp = loadWebApp(appDir ?? usualDir);
  if (!webApp && appDir !== undefined) {
    throw new ConfigError(`APP_DIR has no index.html: ${appDir}`);
  }
  return webApp;
}

function contentPolicy(page: Buffer): string {
  // latin1 keeps every byte, so each hash is over exactly what the page holds
  const scripts = page.toString('latin1').matchAll(/<script\b([^>]*)>(.*?)<\/script\s*>/gis);
  const hashes = [...scripts]
    .filter(([, attributes = '']) => !/\ssrc\s*=/i.test(attributes))
    .map(([, , code = '']) => {
      const hash = createHash('sha256').update(code, 'latin1').digest('base64');
      return ` 'sha256-${hash}'`;
    });
  return [
    "default-src 'self'",
    `script-src 'self'${hashes.join('')}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}

const acceptsGzip = (req: Request): boolean =>
  String(req.headers['accept-encoding'] ?? '')
    .split(',')
    .some((part) => {
      const [coding = '', weight = ''] = part.split(';');
      return coding.trim().toLowerCase() === 'gzip' && !/^\s*q=0(\.0*)?\s*$/i.test(weight);
    });

function fileReply(req: Request, file: AppFile, headers: Record<string, string> = {}): Reply {
  const { contentType, body, gzip } = file;
  if (!gzip) return { status: 200, contentType, body, headers };
  const varied = { ...headers, Vary: 'Accept-Encoding' };
  return acceptsGzip(req)
    ? { status: 200, contentType, body: gzip, headers: { ...varied, 'Content-Encoding': 'gzip' } }
    : { status: 200, contentType, body, headers: varied };
}

export function registerWebApp(router: Router, deps: AppDeps, webApp: WebApp): void {
  const pageHeaders = {
    'Content-Security-Policy': webApp.policy,
    'Referrer-Policy': 'same-origin',
  };
  router.get('/', (req) =>
    readSession(deps, req) ? fileReply(req, webApp.page, pageHeaders) : redirect('/signin?next=/'),
  );
  for (const [path, file] of webApp.files) {
    const headers = path.startsWith('/assets/') ? { 'Cache-Control': ASSET_CACHE } : {};
    router.get(path, (req) => fileReply(req, file, headers));
  }
}
