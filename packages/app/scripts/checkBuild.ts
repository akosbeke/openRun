/// <reference types="node" />
// Fails when the normal build has code of the browser demo or the web view, or nothing to check.
// Runs with Node 24 at the end of npm run build -w @plansays/app
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// The key of the demo's marker and the id of its example plan
export const DEMO_CODES = ['openrun-demo', 'demo-race'];
// The server's pages that only the web view opens
export const SERVED_CODES = ['/signin?next=/', '/account?ui_locales='];

const CODES = [
  ...DEMO_CODES.map((code) => ({ of: 'demo', code })),
  ...SERVED_CODES.map((code) => ({ of: 'web view', code })),
];

export function checkBuild(dist: string): void {
  const files = readdirSync(dist, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(dist, join(entry.parentPath, entry.name)));
  if (!files.some((file) => file.endsWith('.js'))) throw new Error(`${dist} has no JavaScript`);
  for (const file of files) {
    const content = readFileSync(join(dist, file), 'utf8');
    const found = CODES.find(({ code }) => content.includes(code));
    if (found) throw new Error(`The normal build has ${found.of} code: ${file} has ${found.code}`);
  }
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  checkBuild(join(dirname(fileURLToPath(import.meta.url)), '../dist'));
}
