/// <reference types="node" />
// Writes the version and build number of the iPhone app. Runs with Node 24 in npm run ios:sync
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export function iosVersionConfig(version: string, commits: number | undefined): string {
  // Apple allows no label in the version
  return `MARKETING_VERSION = ${version}\nCURRENT_PROJECT_VERSION = ${commits ?? 1}\n`;
}

// Undefined without git or a repository
function commitCount(cwd: string): number | undefined {
  try {
    const count = execFileSync('git', ['rev-list', '--count', 'HEAD'], {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return Number(count);
  } catch {
    return undefined;
  }
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const app = join(dirname(fileURLToPath(import.meta.url)), '..');
  const { version } = JSON.parse(readFileSync(join(app, '../../package.json'), 'utf8')) as {
    version: string;
  };
  writeFileSync(
    join(app, 'ios/App/Version.local.xcconfig'),
    iosVersionConfig(version, commitCount(app)),
  );
}
