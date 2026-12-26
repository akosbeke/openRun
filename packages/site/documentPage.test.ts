import { readFileSync } from 'node:fs';
import { anchorsIn } from '../app/scripts/markdown';
import { documentHtml } from './documentPage';

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim();

describe.each(['FEATURES.md', 'PRIVACY.md'])('%s as a page', (name) => {
  const list = readFileSync(new URL(`../../docs/${name}`, import.meta.url), 'utf8');
  const html = documentHtml(list);

  it('has every word of the document, in its order', () => {
    const words = (html.match(/<main>[^]*<\/main>/)?.[0] ?? html)
      .replace(/<nav[^]*?<\/nav>/, '')
      .replace(/<[^>]+>/g, ' ')
      .replaceAll('&quot;', '"')
      .replaceAll('&amp;', '&');
    const plain = list
      .replace(/^(#+|-) /gm, '')
      .replaceAll('**', ' ')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, ' $1 ');
    expect(oneLine(words)).toBe(oneLine(plain));
  });

  it('leads from its contents to each group', () => {
    const [, ...groups] = anchorsIn(list);
    const targets = [...html.matchAll(/<a href="#([^"]+)"/g)].map((m) => m[1]);
    expect(targets).toEqual(groups);
    for (const group of groups) expect(html).toContain(`id="${group}"`);
  });
});

const page = (body: string) => documentHtml(`# Title\n\n## Group\n\n${body}\n`);

it('sends links to other documents to GitHub', () => {
  expect(page('[Server](SELF_HOSTING.md)')).toContain(
    '<a href="https://github.com/akosbeke/plan-says-run/blob/release/docs/SELF_HOSTING.md">',
  );
});

it('joins the lines of an item, and shows signs of HTML as text', () => {
  expect(page('- **Fast & slow.** Under <5 km\n  a week.')).toContain(
    '<li><strong>Fast &amp; slow.</strong> Under &lt;5 km a week.</li>',
  );
});

it.each(['### Deeper', '1. One', '| a | b |', '`code`', 'an *accent*', '![a](b.png)', '> quote'])(
  'refuses %s, which it has no HTML for',
  (body) => {
    expect(() => page(body)).toThrow("can't show");
  },
);
