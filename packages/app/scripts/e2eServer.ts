/// <reference types="node" />
// The built server on a fresh database with one account, for the browser tests of the web view.
// Runs with Node 24; PORT is set by playwright.server.config.ts
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { ACCOUNT } from '../e2e-server/account.ts';

const origin = `http://localhost:${process.env['PORT']}`;
const data = mkdtempSync(join(tmpdir(), 'plansays-e2e-'));
const server = spawn(
  process.execPath,
  [fileURLToPath(new URL('../../server/dist/src/main.js', import.meta.url))],
  {
    env: { ...process.env, PUBLIC_URL: origin, DATA_DIR: data },
    stdio: ['ignore', 'pipe', 'inherit'],
  },
);
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => server.kill(signal));
server.on('exit', (code) => {
  rmSync(data, { recursive: true, force: true });
  process.exit(code ?? 1);
});

async function createAccount(link: string): Promise<void> {
  const code = new URL(link).searchParams.get('code') ?? '';
  const answer = await fetch(`${origin}/setup`, {
    method: 'POST',
    headers: { Origin: origin },
    body: new URLSearchParams({ code, ...ACCOUNT }),
    redirect: 'manual',
  });
  if (answer.status !== 303) throw new Error(`The setup answered ${answer.status}`);
  console.log('Ready for the tests');
}

createInterface({ input: server.stdout }).on('line', (line) => {
  const link = /http\S+\/setup\?code=\S+/.exec(line)?.[0];
  if (link === undefined) return;
  createAccount(link).catch((e: unknown) => {
    console.error(e);
    server.kill();
  });
});
