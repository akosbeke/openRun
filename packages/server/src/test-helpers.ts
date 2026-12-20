import { mkdtemp, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from './app.js';
import type { Config } from './config.js';
import { openDatabase, type Database } from './db.js';
import type { LogLine } from './http.js';

export interface TestServer {
  url: string;
  db: Database;
  clock: { set(d: Date): void };
  logs: LogLine[];
  close(): Promise<void>;
}

/** The real server on a free port with a fresh database in a temporary folder. */
export async function startTestServer(opts: { now?: Date } = {}): Promise<TestServer> {
  const dataDir = await mkdtemp(join(tmpdir(), 'openrun-server-'));
  const db = openDatabase(join(dataDir, 'openrun.db'));
  let now = opts.now ?? new Date();
  const logs: LogLine[] = [];
  // The address is known once the server listens; routes read the config per request.
  const config: Config = {
    publicUrl: new URL('http://localhost'),
    dataDir,
    port: 0,
    trustProxy: false,
  };
  const server = createApp({ config, db, clock: () => now, log: (line) => logs.push(line) });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  config.port = (server.address() as AddressInfo).port;
  config.publicUrl = new URL(`http://localhost:${config.port}`);
  return {
    url: config.publicUrl.origin,
    db,
    clock: {
      set(d) {
        now = d;
      },
    },
    logs,
    async close() {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
      db.close();
      await rm(dataDir, { recursive: true, force: true });
    },
  };
}
