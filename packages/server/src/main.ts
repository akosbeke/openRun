import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { ConfigError, loadConfig } from './config.js';
import { OldTrainingDataError, UnclearDatabaseError, databaseFile, openDatabase } from './db.js';
import { setupLink } from './invites.js';
import { readVersion } from './version.js';
import { configuredWebApp } from './webApp.js';

// From dist/src, where this file runs
const PACKAGE_FILE = new URL('../../../../package.json', import.meta.url);
const APP_DIR = fileURLToPath(new URL('../../../app/dist-server', import.meta.url));

function main(): void {
  const config = loadConfig(process.env);
  const version = readVersion(PACKAGE_FILE, process.env.COMMIT);
  const webApp = configuredWebApp(config.appDir, APP_DIR);
  if (!webApp) console.log(`No web view: ${APP_DIR} has no index.html`);
  mkdirSync(config.dataDir, { recursive: true });
  const db = openDatabase(databaseFile(config.dataDir));
  const server = createApp({
    config,
    db,
    clock: () => new Date(),
    version,
    log: (line) => console.log(JSON.stringify(line)),
    ...(webApp && { webApp }),
  });
  const link = setupLink(db, config.publicUrl, new Date());
  server.listen(config.port, () => {
    console.log(
      `Plan Says Run server ${version} listening on port ${config.port} for ${config.publicUrl.origin}`,
    );
    // The one secret the log carries: it is how the server's owner claims it first.
    if (link) console.log(`No account yet. Open this link once to create the admin: ${link}`);
  });
  const stop = () => server.close(() => db.close());
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}

try {
  main();
} catch (e) {
  if (e instanceof ConfigError) console.error(`Configuration error: ${e.message}`);
  else if (e instanceof OldTrainingDataError || e instanceof UnclearDatabaseError) {
    console.error(e.message);
  } else throw e;
  process.exitCode = 1;
}
