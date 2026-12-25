import { readFileSync } from 'node:fs';
import { compareVersions, sections } from './release';

// Vitest runs in packages/app
const root = `${process.cwd()}/../..`;
const releases = sections(readFileSync(`${root}/CHANGELOG.md`, 'utf8'));

it('starts with the product version once there is a release', () => {
  const { version } = JSON.parse(readFileSync(`${root}/package.json`, 'utf8')) as {
    version: string;
  };
  expect([undefined, version]).toContain(releases[0]?.version);
});

it('lists the newest release first', () => {
  const versions = releases.map((release) => release.version);
  expect(versions).toEqual([...new Set(versions)].sort((a, b) => compareVersions(b, a)));
});

it('says how to update to each release', () => {
  for (const { version, notes } of releases) expect(notes, version).toMatch(/^### Updating$/m);
});
