/// <reference types="node" />
import { readFileSync } from 'node:fs';
import type { Plugin } from 'vite';

const POLICY = [
  "default-src 'self'",
  // index.html has its scripts and styles inline, and React sets style attributes
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

// Every rule that matches a path applies. Cache-Control stands only at the assets, whose names
// change with their content: Cloudflare Pages has the browser check everything else again, and
// would join two values
const RULES: Record<string, Record<string, string>> = {
  '/*': {
    'Content-Security-Policy': POLICY,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  },
  '/assets/*': { 'Cache-Control': 'public, max-age=31536000, immutable' },
};

export const headersFor = (path: string): Record<string, string> =>
  Object.assign(
    {},
    ...Object.entries(RULES)
      .filter(([pattern]) => path.startsWith(pattern.slice(0, -1)))
      .map(([, headers]) => headers),
  );

// https://developers.cloudflare.com/pages/configuration/headers
export const headersFile = (): string =>
  Object.entries(RULES)
    .flatMap(([pattern, headers]) => [
      pattern,
      ...Object.entries(headers).map(([name, value]) => `  ${name}: ${value}`),
    ])
    .join('\n') + '\n';

// The files for the demo's host, and its headers from vite preview too
export const demoHosting = (): Plugin => ({
  name: 'demo-hosting',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: '_headers', source: headersFile() });
    // Without it Cloudflare Pages answers a missing file with index.html
    const source = readFileSync(new URL('../src/demo/404.html', import.meta.url), 'utf8');
    this.emitFile({ type: 'asset', fileName: '404.html', source });
  },
  configurePreviewServer({ middlewares }) {
    middlewares.use((req, res, next) => {
      const { pathname } = new URL(req.url ?? '/', 'http://localhost');
      for (const [name, value] of Object.entries(headersFor(pathname))) res.setHeader(name, value);
      next();
    });
  },
});
