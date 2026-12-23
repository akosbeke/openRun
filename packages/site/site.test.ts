import { readFileSync } from 'node:fs';
import { SITE_RULES } from './hosting';

const site = new URL('./', import.meta.url);
const root = new URL('../../', site);
const bytes = (path: string, from = site) => readFileSync(new URL(path, from));

describe('the pictures', () => {
  it.each([
    ['public/favicon.svg', 'packages/app/public/favicon.svg'],
    ['public/apple-touch-icon.png', 'packages/app/public/apple-touch-icon.png'],
    ['public/preview.png', 'docs/images/hero.png'],
    ['src/images/watch.png', 'docs/images/watch.png'],
  ])('%s is the same as %s', (copy, original) => {
    // If not: npm run site:images -w @plansays/app
    expect(bytes(copy).equals(bytes(original, root))).toBe(true);
  });

  it('phone.png is sharp on a dense screen, and light', () => {
    const png = bytes('src/images/phone.png');
    expect(png.readUInt32BE(16)).toBe(786);
    expect(png.length).toBeLessThan(150_000);
  });
});

it('allows nothing from another host, and no scripts', () => {
  const policy = SITE_RULES['/*']?.['Content-Security-Policy'];
  expect(policy).toContain("default-src 'none'");
  expect(policy).not.toMatch(/script-src|unsafe-inline|https?:/);
});
