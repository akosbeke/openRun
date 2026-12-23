import { expect, it } from 'vitest';
import { headersFile, headersFor } from './demoHosting';

it('writes the file of Cloudflare Pages: a path, then its headers indented', () => {
  const lines = headersFile().split('\n');
  expect(lines[0]).toBe('/*');
  expect(lines).toContain('  X-Content-Type-Options: nosniff');
  expect(lines).toContain('/assets/*');
  expect(lines.at(-2)).toBe('  Cache-Control: public, max-age=31536000, immutable');
  // The most that Cloudflare Pages takes
  for (const line of lines) expect(line.length).toBeLessThanOrEqual(2000);
});

it('gives every page the policy, and only the assets the long caching', () => {
  for (const path of ['/', '/index.html', '/favicon.svg', '/assets/app.js']) {
    expect(headersFor(path)['Content-Security-Policy']).toContain("default-src 'self'");
  }
  expect(headersFor('/assets/app.js')['Cache-Control']).toContain('immutable');
  for (const path of ['/', '/index.html', '/favicon.svg']) {
    expect(headersFor(path)).not.toHaveProperty('Cache-Control');
  }
});

it('takes the rules of another site', () => {
  const rules = { '/*': { A: 'b' } };
  expect(headersFile(rules)).toBe('/*\n  A: b\n');
  expect(headersFor('/x', rules)).toEqual({ A: 'b' });
});
