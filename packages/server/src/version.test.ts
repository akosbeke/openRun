import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readVersion } from './version.js';

const SHA = '28247f5b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f';

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'plansays-version-'));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function packageFile(content: object): string {
  const file = join(dir, 'package.json');
  writeFileSync(file, JSON.stringify(content));
  return file;
}

describe('readVersion', () => {
  it('gives the version of the package file', () => {
    expect(readVersion(packageFile({ version: '1.2.3' }), undefined)).toBe('1.2.3');
  });

  it('adds the commit of a build between releases', () => {
    expect(readVersion(packageFile({ version: '1.2.3' }), SHA)).toBe('1.2.3+28247f5b');
  });

  it.each([{}, { version: 'next' }, { version: 1 }])('refuses a file with %j', (content) => {
    expect(() => readVersion(packageFile(content), undefined)).toThrow('no x.y.z version');
  });
});
