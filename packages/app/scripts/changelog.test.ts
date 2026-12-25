import { readFileSync } from 'node:fs';
import { compareVersions, sections } from './release';

// Vitest runs in packages/app
const root = `${process.cwd()}/../..`;
const releases = sections(readFileSync(`${root}/CHANGELOG.md`, 'utf8'));

it('starts with the product version', () => {
  const { version } = JSON.parse(readFileSync(`${root}/package.json`, 'utf8')) as {
    version: string;
  };
  // 0.5.0 was never released
  expect(releases[0]?.version).toBe(version === '0.5.0' ? undefined : version);
});

it('lists the newest release first', () => {
  const versions = releases.map((release) => release.version);
  expect(versions).toEqual([...new Set(versions)].sort((a, b) => compareVersions(b, a)));
});

it('says how to update to each release', () => {
  for (const { version, notes } of releases) expect(notes, version).toMatch(/^### Updating$/m);
});
