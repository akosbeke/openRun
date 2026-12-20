import { createServer, type Server } from 'node:http';
import type { Config } from './config.js';
import type { Database } from './db.js';
import { STYLESHEET } from './html.js';
import { requireDevice } from './devices.js';
import { Router, json, type LogLine } from './http.js';
import { registerToken } from './oauth.js';
import { registerAccount } from './pages/account.js';
import { registerAdmin } from './pages/admin.js';
import { registerAuthorize } from './pages/authorize.js';
import { newLimits } from './pages/common.js';
import { registerInvite } from './pages/invite.js';
import { registerSetup } from './pages/setup.js';
import { registerSignIn } from './pages/signin.js';
import { PasswordHasher } from './passwords.js';

export type Clock = () => Date;

export interface AppDeps {
  config: Config;
  db: Database;
  clock: Clock;
  log: (line: LogLine) => void;
  /** Defaults to scrypt, 2 hashes at once. */
  hasher?: PasswordHasher;
}

export function createApp(deps: AppDeps): Server {
  const router = new Router();
  router.get('/health', () => json(200, { status: 'ok' }));
  router.get('/style.css', () => ({
    status: 200,
    contentType: 'text/css; charset=utf-8',
    body: STYLESHEET,
  }));
  const pageDeps = { ...deps, limits: newLimits(), hasher: deps.hasher ?? new PasswordHasher() };
  registerSetup(router, pageDeps);
  registerSignIn(router, pageDeps);
  registerInvite(router, pageDeps);
  registerAccount(router, pageDeps);
  registerAdmin(router, pageDeps);
  registerAuthorize(router, pageDeps);
  registerToken(router, pageDeps);
  router.get('/api/status', (req) =>
    requireDevice(deps, req)
      ? json(200, { status: 'ok' })
      : json(401, { status: 'unauthorized' }, { 'WWW-Authenticate': 'Bearer' }),
  );
  const server = createServer(router.listener(deps.log));
  server.requestTimeout = 60_000;
  return server;
}
