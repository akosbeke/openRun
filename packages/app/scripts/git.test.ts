import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { git } from './git';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(`${tmpdir()}/git-`);
  // A git hook sets these, and they point to the real repository
  for (const name of Object.keys(process.env)) {
    if (name.startsWith('GIT_')) vi.stubEnv(name, undefined);
  }
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true });
});

it('answers nothing outside a repository, without a warning', () => {
  expect(git(dir, 'rev-parse', 'HEAD')).toBeUndefined();
  expect(console.warn).not.toHaveBeenCalled();
});

it('answers nothing without the git program, without a warning', () => {
  vi.stubEnv('PATH', dir);
  expect(git(dir, 'rev-parse', 'HEAD')).toBeUndefined();
  expect(console.warn).not.toHaveBeenCalled();
});

it('warns when git fails for another reason', () => {
  git(dir, 'init', '--quiet');
  expect(git(dir, 'rev-parse', '--verify', 'HEAD')).toBeUndefined();
  expect(console.warn).toHaveBeenCalledExactlyOnceWith(
    expect.stringMatching(/^git rev-parse failed: fatal: /),
  );
});
