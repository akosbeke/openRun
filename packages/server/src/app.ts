import { createServer, type Server } from 'node:http';
import type { Config } from './config.js';
import type { Database } from './db.js';
import { STYLESHEET } from './html.js';
import { Router, json, type LogLine } from './http.js';

export type Clock = () => Date;

export interface AppDeps {
  config: Config;
  db: Database;
  clock: Clock;
  log: (line: LogLine) => void;
}

export function createApp(deps: AppDeps): Server {
  const router = new Router();
  router.get('/health', () => json(200, { status: 'ok' }));
  router.get('/style.css', () => ({
    status: 200,
    contentType: 'text/css; charset=utf-8',
    body: STYLESHEET,
  }));
  const server = createServer(router.listener(deps.log));
  server.requestTimeout = 60_000;
  return server;
}
