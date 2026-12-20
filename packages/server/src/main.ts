import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createApp } from './app.js';
import { ConfigError, loadConfig } from './config.js';
import { openDatabase } from './db.js';

function main(): void {
  const config = loadConfig(process.env);
  mkdirSync(config.dataDir, { recursive: true });
  const db = openDatabase(join(config.dataDir, 'openrun.db'));
  const server = createApp({
    config,
    db,
    clock: () => new Date(),
    log: (line) => console.log(JSON.stringify(line)),
  });
  server.listen(config.port, () => {
    console.log(`openRun server listening on port ${config.port} for ${config.publicUrl.origin}`);
  });
  const stop = () => server.close(() => db.close());
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}

try {
  main();
} catch (e) {
  if (!(e instanceof ConfigError)) throw e;
  console.error(`Configuration error: ${e.message}`);
  process.exitCode = 1;
}
