/// <reference types="node" />
// Writes the version and build number of the iPhone app. Runs with Node 24 in npm run ios:sync
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { git } from './git.ts';

export function iosVersionConfig(version: string, commits: number | undefined): string {
  // Apple allows no label in the version
  return `MARKETING_VERSION = ${version}\nCURRENT_PROJECT_VERSION = ${commits ?? 1}\n`;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const app = join(dirname(fileURLToPath(import.meta.url)), '..');
  const { version } = JSON.parse(readFileSync(join(app, '../../package.json'), 'utf8')) as {
    version: string;
  };
  const commits = git(app, 'rev-list', '--count', 'HEAD');
  writeFileSync(
    join(app, 'ios/App/Version.local.xcconfig'),
    iosVersionConfig(version, commits === undefined ? undefined : Number(commits)),
  );
}
