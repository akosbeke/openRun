import { existsSync, readFileSync } from 'node:fs';
import { anchorsIn } from './markdown';

// Vitest runs in packages/app
const root = `${process.cwd()}/../../`;
const read = (path: string) => readFileSync(root + path, 'utf8');

// The guides stand on the branch of the newest release
const RELEASE = 'https://github.com/akosbeke/plan-says-run/blob/release/';

function linksToFiles(markdown: string): { file: string; anchor: string | undefined }[] {
  return [...markdown.matchAll(/\]\(([^)\s]+)\)|(?:href|src)="([^"]+)"/g)]
    .map((m) => (m[1] ?? m[2] ?? '').replace(RELEASE, ''))
    .filter((target) => !/^https?:/.test(target))
    .map((target) => {
      const [file = '', anchor] = target.split('#');
      return { file: file || 'README.md', anchor };
    });
}

it('links only to files and headings that exist', () => {
  const links = linksToFiles(read('README.md'));
  expect(links.filter(({ file }) => !existsSync(root + file))).toEqual([]);
  const withAnchor = links.filter(({ anchor }) => anchor !== undefined);
  expect(withAnchor).not.toEqual([]);
  for (const { file, anchor } of withAnchor) expect(anchorsIn(read(file))).toContain(anchor);
});

it('sends readers to the guides of the newest release', () => {
  expect(read('README.md')).not.toMatch(/\]\(docs\/[^)]*\.md/);
});

it('describes the hero image', () => {
  const alt = /<img src="docs\/images\/hero\.png" alt="([^"]*)"/.exec(read('README.md'))?.[1];
  expect(alt).toContain('Plan Says Run');
  expect(alt).toContain('running');
});
