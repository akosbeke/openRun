import { createServer, type Server } from 'node:http';
import { SYNC_VERSION } from '@plansays/training';
import { registerCalendarLink } from './calendarLink.js';
import type { Config } from './config.js';
import type { Database } from './db.js';
import { registerClients, type FetchDocument } from './clients.js';
import { COPY_SCRIPT, STYLESHEET } from './html.js';
import { Router, json, type LogLine } from './http.js';
import { registerMcp } from './mcp.js';
import { registerToken } from './oauth.js';
import { registerAccount } from './pages/account.js';
import { registerAdmin } from './pages/admin.js';
import { registerAuthorize } from './pages/authorize.js';
import { newLimits } from './pages/common.js';
import { registerInvite } from './pages/invite.js';
import { registerSetup } from './pages/setup.js';
import { registerSignIn } from './pages/signin.js';
import { PasswordHasher } from './passwords.js';
import { registerSync } from './sync.js';
import { registerWebApp, type WebApp } from './webApp.js';
import { registerWellKnown } from './wellKnown.js';

export type Clock = () => Date;

export interface AppDeps {
  config: Config;
  db: Database;
  clock: Clock;
  /** The product version, with the commit of a build between releases. */
  version: string;
  log: (line: LogLine) => void;
  /** Defaults to scrypt, 2 hashes at once. */
  hasher?: PasswordHasher;
  /** Fetches client metadata documents; defaults to the checked internet fetch. */
  fetchDocument?: FetchDocument;
  /** The app for browsers; without it the server has no start page. */
  webApp?: WebApp;
}

export function createApp(deps: AppDeps): Server {
  const router = new Router();
  router.get('/health', () =>
    json(200, { status: 'ok', app: 'plansays', server: SYNC_VERSION, version: deps.version }),
  );
  router.get('/style.css', () => ({
    status: 200,
    contentType: 'text/css; charset=utf-8',
    body: STYLESHEET,
  }));
  router.get('/copy.js', () => ({
    status: 200,
    contentType: 'text/javascript; charset=utf-8',
    body: COPY_SCRIPT,
  }));
  const pageDeps = { ...deps, limits: newLimits(), hasher: deps.hasher ?? new PasswordHasher() };
  registerSetup(router, pageDeps);
  registerSignIn(router, pageDeps);
  registerInvite(router, pageDeps);
  registerAccount(router, pageDeps);
  registerAdmin(router, pageDeps);
  registerAuthorize(router, pageDeps);
  registerToken(router, pageDeps);
  registerClients(router, pageDeps);
  registerWellKnown(router, deps);
  registerSync(router, deps);
  registerMcp(router, deps);
  registerCalendarLink(router, deps);
  if (deps.webApp) registerWebApp(router, deps, deps.webApp);
  const server = createServer(router.listener(deps.log));
  server.requestTimeout = 60_000;
  return server;
}
