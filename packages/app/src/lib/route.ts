import type { IsoDate } from '@openrun/engine';
import { isValidIsoDate } from './dates';
import { SETUP_STEPS } from './setup/draft';
import type { SetupStep } from './setup/draft';

export type Route =
  | { name: 'today' }
  | { name: 'plan' }
  | { name: 'plans' }
  | { name: 'insights' }
  | { name: 'activity' }
  | { name: 'zones' }
  | { name: 'run'; id: string }
  | { name: 'workout'; id: string }
  | { name: 'setup'; step: SetupStep };

const WORKOUT_PREFIX = '/workout/';
const RUN_PREFIX = '/run/';
const SETUP_PREFIX = '/setup';

const isSetupStep = (s: string): s is SetupStep => (SETUP_STEPS as readonly string[]).includes(s);

function parseRoute(path: string): Route {
  if (path === '/plan') return { name: 'plan' };
  if (path === '/plans') return { name: 'plans' };
  if (path === '/insights') return { name: 'insights' };
  if (path === '/activity') return { name: 'activity' };
  if (path === '/zones') return { name: 'zones' };
  if (path === SETUP_PREFIX || path.startsWith(`${SETUP_PREFIX}/`)) {
    const step = path.slice(SETUP_PREFIX.length + 1);
    return { name: 'setup', step: isSetupStep(step) ? step : 'kind' };
  }
  for (const [prefix, name] of [
    [WORKOUT_PREFIX, 'workout'],
    [RUN_PREFIX, 'run'],
  ] as const) {
    if (!path.startsWith(prefix)) continue;
    try {
      const id = decodeURIComponent(path.slice(prefix.length));
      if (id) return { name, id };
    } catch (e) {
      // a malformed escape is treated as an unknown path
      if (!(e instanceof URIError)) throw e;
    }
  }
  return { name: 'today' };
}

export function parseHash(hash: string): { route: Route; date?: IsoDate } {
  const [path = '', query = ''] = hash.replace(/^#/, '').split('?', 2);
  const route = parseRoute(path);
  const date = new URLSearchParams(query).get('date');
  return date !== null && isValidIsoDate(date) ? { route, date } : { route };
}

export const setupHash = (step: SetupStep): string => `#/setup/${step}`;

export function toHash(route: Route, date: IsoDate): string {
  if (route.name === 'setup') return setupHash(route.step);
  const path =
    route.name === 'workout' || route.name === 'run'
      ? `/${route.name}/${encodeURIComponent(route.id)}`
      : `/${route.name}`;
  return `#${path}?date=${date}`;
}
