/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const dir = fileURLToPath(new URL('.', import.meta.url));
const sources = readdirSync(dir)
  .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts') && !f.endsWith('.test-helpers.ts'))
  .map((f) => ({ f, text: readFileSync(`${dir}${f}`, 'utf8') }));

// Every module a source can load: from-clauses, bare imports starting a statement and dynamic
// imports in any quote style; a string ending in `from` is not a from-clause. A dynamic import of
// anything but a string literal is reported as itself, so it fails
const IMPORT =
  /(?<![.'"`\w])from\s*(['"`])([^'"`]+)\1|(?:^|;)\s*import\s*(['"`])([^'"`]+)\3|\bimport\s*\(\s*(?:(['"`])([^'"`]+)\5\s*\)|([^)]*)\))/gm;
const importsOf = (text: string): string[] =>
  [...text.matchAll(IMPORT)].map((m) => m[2] ?? m[4] ?? m[6] ?? `import(${m[7]})`);

const ALLOWED = /^(@plansays\/engine$|\.\.?\/)/;

describe('the training package is pure', () => {
  it('has source files to check', () => {
    expect(sources.length).toBeGreaterThan(0);
  });

  it('reads no clock and makes no ids', () => {
    for (const { f, text } of sources) {
      expect(text, f).not.toMatch(/\bnew Date\b(?!\([^)])|Date\.now|Math\.random|crypto\./);
    }
  });

  it('finds imports in every form', () => {
    const text = [
      `import { a } from '@plansays/engine';`,
      `import type { B } from "./b.js";`,
      `export * from './c.js';`,
      `import 'node:fs';`,
      `import "node:os";`,
      `const d = await import('node:path');`,
      'const e = await import(`node:url`);',
      'const f = await import(name);',
      `const g = { kind: 'import' };`,
      'const h = `after the import`;',
      `const i = { path: 'args.change.from', key: 'from' };`,
    ].join('\n');
    expect(importsOf(text)).toEqual([
      '@plansays/engine',
      './b.js',
      './c.js',
      'node:fs',
      'node:os',
      'node:path',
      'node:url',
      'import(name)',
    ]);
  });

  it('imports only the engine and relative paths', () => {
    for (const { f, text } of sources) {
      for (const s of importsOf(text)) expect(s, f).toMatch(ALLOWED);
    }
  });
});
