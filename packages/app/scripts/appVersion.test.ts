import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { appVersion, gitState } from './appVersion';

const SHA = '28247f5b' + '0'.repeat(32);

it.each([
  ['the commit given to the build', { COMMIT: SHA }, undefined, '1.0.0+28247f5b'],
  [
    "Cloudflare's release branch",
    { CF_PAGES_BRANCH: 'release', CF_PAGES_COMMIT_SHA: SHA },
    { commit: SHA, tags: [] },
    '1.0.0',
  ],
  [
    'another branch on Cloudflare',
    { CF_PAGES_BRANCH: 'main', CF_PAGES_COMMIT_SHA: SHA },
    undefined,
    '1.0.0+28247f5b',
  ],
  ['the commit of the release tag', {}, { commit: SHA, tags: ['v1.0.0'] }, '1.0.0'],
  [
    'the commit of the release tag, also when it is given',
    { COMMIT: SHA, CF_PAGES_COMMIT_SHA: SHA },
    { commit: SHA, tags: ['v1.0.0'] },
    '1.0.0',
  ],
  ['a commit of an older tag', {}, { commit: SHA, tags: ['v0.9.0'] }, '1.0.0+28247f5b'],
  ['a build without git', {}, undefined, '1.0.0'],
  ['an empty COMMIT', { COMMIT: '' }, { commit: SHA, tags: [] }, '1.0.0+28247f5b'],
])('names %s', (_, env, git, expected) => {
  expect(appVersion('1.0.0', env, git)).toBe(expected);
});

describe('gitState', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(`${tmpdir()}/app-version-`);
    // A git hook sets these: the commit and the tag below would go to the real repository
    for (const name of Object.keys(process.env)) {
      if (name.startsWith('GIT_')) vi.stubEnv(name, undefined);
    }
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true });
  });

  it('is undefined outside a repository', () => {
    expect(gitState(dir)).toBeUndefined();
  });

  it('reads the commit and its tags', () => {
    const git = (...args: string[]) =>
      execFileSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@example.com', ...args], {
        cwd: dir,
        encoding: 'utf8',
      }).trim();
    git('init', '--quiet');
    git('-c', 'commit.gpgsign=false', 'commit', '--quiet', '--allow-empty', '-m', 'one');
    const commit = git('rev-parse', 'HEAD');
    expect(gitState(dir)).toEqual({ commit, tags: [] });
    git('-c', 'tag.gpgsign=false', 'tag', 'v1.0.0');
    expect(gitState(dir)).toEqual({ commit, tags: ['v1.0.0'] });
  });
});

it('has the product version in the root package.json only', () => {
  // Vitest runs in packages/app
  const packages = `${process.cwd()}/..`;
  const versionIn = (file: string) =>
    (JSON.parse(readFileSync(file, 'utf8')) as { version?: string }).version;
  expect(versionIn(`${packages}/../package.json`)).toMatch(/^\d+\.\d+\.\d+$/);
  const names = readdirSync(packages).filter((n) => existsSync(`${packages}/${n}/package.json`));
  expect(names).toContain('app');
  for (const name of names) {
    expect(versionIn(`${packages}/${name}/package.json`), name).toBe('0.0.0');
  }
});
