import { existsSync, readFileSync } from 'node:fs';
import { anchorsIn } from '../app/scripts/markdown';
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

describe.each([
  ['features', 'FEATURES.md'],
  ['privacy', 'PRIVACY.md'],
])('%s.html', (name, document) => {
  const html = bytes(`${name}.html`).toString();
  const shared = (from: string) => from.match(/<(header|footer)[^]*?<\/\1>/g);

  it('has a place for its document, and the header and footer of the start page', () => {
    expect(html).toContain(`<!-- docs/${document} -->`);
    expect(shared(html)).toEqual(shared(bytes('index.html').toString()));
  });

  it('has nothing that the policy blocks', () => {
    expect(html).not.toMatch(/<script|<style|\sstyle=/);
  });

  it('gives its own address', () => {
    expect(html).toContain(`<link rel="canonical" href="https://plansays.run/${name}" />`);
    expect(html).toContain(`<meta property="og:url" content="https://plansays.run/${name}" />`);
  });
});

describe('index.html', () => {
  const html = bytes('index.html').toString();
  const matches = (pattern: RegExp) => [...html.matchAll(pattern)];

  it('links only to files and headings that this repo has', () => {
    const links = matches(/plan-says-run\/blob\/main\/([^"#]+)(?:#([^"]+))?"/g);
    expect(links).not.toEqual([]);
    for (const [, file = '', anchor] of links) {
      expect(existsSync(new URL(file, root)), file).toBe(true);
      if (anchor) expect(anchorsIn(bytes(file, root).toString())).toContain(anchor);
    }
  });

  it("draws the app's logo", () => {
    const logo = bytes('packages/app/brand/logo.svg', root).toString();
    const paths = matches(/<path[^>]* d="([^"]+)"/g).map((m) => m[1]);
    expect(paths).toHaveLength(3);
    for (const path of paths) expect(logo).toContain(`d="${path}"`);
  });

  it('has nothing that the policy blocks', () => {
    expect(html).not.toMatch(/<script|<style|\sstyle=/);
  });

  it('says what it is to search engines and beside a shared link', () => {
    expect(html).toMatch(/<title>[^<]*Plan Says Run[^<]*<\/title>/);
    expect(html).toContain('<link rel="canonical" href="https://plansays.run/" />');
    const metas = Object.fromEntries(
      matches(/<meta\s+(?:name|property)="([^"]+)"\s+content="([^"]+)"/g).map((m) => [m[1], m[2]]),
    );
    expect(metas).toMatchObject({
      description: expect.stringContaining('running'),
      'og:title': 'Plan Says Run',
      'og:description': expect.stringContaining('running'),
      'og:url': 'https://plansays.run/',
      'og:image': 'https://plansays.run/preview.png',
    });
  });

  it('keeps to the rules of the text', () => {
    expect(html).toMatch(/free and open-source/i);
    expect(html).not.toMatch(/(tell|give) it your race/i);
  });
});
