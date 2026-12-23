/// <reference types="node" />
import { readFileSync } from 'node:fs';
import type { Plugin } from 'vite';

export type HeaderRules = Record<string, Record<string, string>>;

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
export const hostRules = (policy: string): HeaderRules => ({
  '/*': {
    'Content-Security-Policy': policy,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  },
  '/assets/*': { 'Cache-Control': 'public, max-age=31536000, immutable' },
});

const RULES = hostRules(POLICY);

export const headersFor = (path: string, rules = RULES): Record<string, string> =>
  Object.assign(
    {},
    ...Object.entries(rules)
      .filter(([pattern]) => path.startsWith(pattern.slice(0, -1)))
      .map(([, headers]) => headers),
  );

// https://developers.cloudflare.com/pages/configuration/headers
export const headersFile = (rules = RULES): string =>
  Object.entries(rules)
    .flatMap(([pattern, headers]) => [
      pattern,
      ...Object.entries(headers).map(([name, value]) => `  ${name}: ${value}`),
    ])
    .join('\n') + '\n';

// The headers for the host, and from vite preview too
export const hostHeaders = (rules: HeaderRules): Plugin => ({
  name: 'host-headers',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: '_headers', source: headersFile(rules) });
  },
  configurePreviewServer({ middlewares }) {
    middlewares.use((req, res, next) => {
      const { pathname } = new URL(req.url ?? '/', 'http://localhost');
      const headers = headersFor(pathname, rules);
      for (const [name, value] of Object.entries(headers)) res.setHeader(name, value);
      next();
    });
  },
});

// The files for the demo's host
export const demoHosting = (): Plugin[] => [
  hostHeaders(RULES),
  {
    name: 'demo-not-found',
    generateBundle() {
      // Without it Cloudflare Pages answers a missing file with index.html
      const source = readFileSync(new URL('../src/demo/404.html', import.meta.url), 'utf8');
      this.emitFile({ type: 'asset', fileName: '404.html', source });
    },
  },
];
