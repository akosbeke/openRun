import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const dir = fileURLToPath(new URL('.', import.meta.url));
const sources = readdirSync(dir)
  .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts') && !f.endsWith('.test-helpers.ts'))
  .map((f) => ({ f, text: readFileSync(`${dir}${f}`, 'utf8') }));

describe('the training package is pure', () => {
  it('has source files to check', () => {
    expect(sources.length).toBeGreaterThan(0);
  });

  it('reads no clock and makes no ids', () => {
    for (const { f, text } of sources) {
      expect(text, f).not.toMatch(/\bnew Date\b|Date\.now|Math\.random|crypto\./);
    }
  });

  it('imports only the engine and relative paths', () => {
    for (const { f, text } of sources) {
      const specs = [...text.matchAll(/\bfrom\s+'([^']+)'/g)].map((m) => m[1]);
      for (const s of specs) expect(s, f).toMatch(/^(@openrun\/engine$|\.\.?\/)/);
    }
  });
});
