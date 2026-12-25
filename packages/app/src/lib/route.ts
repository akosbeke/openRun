import type { IsoDate } from '@plansays/engine';
import { isValidIsoDate } from './dates';
import { SETUP_STEPS } from './setup/draft';
import type { SetupStep } from '@plansays/text';

export type Route =
  | { name: 'today' }
  | { name: 'plan' }
  | { name: 'weeks' }
  | { name: 'plans' }
  | { name: 'paces' }
  | { name: 'changes' }
  | { name: 'insights' }
  | { name: 'activity' }
  | { name: 'activities' }
  | { name: 'zones' }
  | { name: 'fitness' }
  | { name: 'records' }
  | { name: 'settings' }
  | { name: 'settingsCalendar' }
  | { name: 'settingsGarmin' }
  | { name: 'settingsServer' }
  | { name: 'settingsData' }
  | { name: 'settingsDeveloper' }
  | { name: 'run'; id: string }
  | { name: 'workout'; id: string }
  | { name: 'next' }
  | { name: 'past'; id: string }
  // plan: an archive id, or 'next' for the follower
  | { name: 'pastWorkout'; plan: string; id: string }
  | { name: 'setup'; step: SetupStep };

const WORKOUT_PREFIX = '/workout/';
const RUN_PREFIX = '/run/';
const SETUP_PREFIX = '/setup';
const PAST_PREFIX = '/past/';

// undefined for an empty id or a malformed escape
function decodeId(s: string): string | undefined {
  try {
    return decodeURIComponent(s) || undefined;
  } catch (e) {
    if (!(e instanceof URIError)) throw e;
    return undefined;
  }
}

function parsePast(path: string): Route | undefined {
  const [plan = '', workout] = path.slice(PAST_PREFIX.length).split(WORKOUT_PREFIX, 2);
  const planId = decodeId(plan);
  if (planId === undefined) return undefined;
  if (workout === undefined) return { name: 'past', id: planId };
  const id = decodeId(workout);
  return id === undefined ? undefined : { name: 'pastWorkout', plan: planId, id };
}

const isSetupStep = (s: string): s is SetupStep => (SETUP_STEPS as readonly string[]).includes(s);

function parseRoute(path: string): Route {
  if (path === '/plan') return { name: 'plan' };
  if (path === '/weeks') return { name: 'weeks' };
  if (path === '/plans') return { name: 'plans' };
  if (path === '/paces') return { name: 'paces' };
  if (path === '/changes') return { name: 'changes' };
  if (path === '/insights') return { name: 'insights' };
  if (path === '/activity') return { name: 'activity' };
  if (path === '/activities') return { name: 'activities' };
  if (path === '/zones') return { name: 'zones' };
  if (path === '/fitness') return { name: 'fitness' };
  if (path === '/records') return { name: 'records' };
  if (path === '/settings') return { name: 'settings' };
  if (path === '/settings/calendar') return { name: 'settingsCalendar' };
  if (path === '/settings/garmin') return { name: 'settingsGarmin' };
  if (path === '/settings/server') return { name: 'settingsServer' };
  if (path === '/settings/data') return { name: 'settingsData' };
  // The demo has no developer view
  if (path === '/settings/developer' && !__DEMO__) return { name: 'settingsDeveloper' };
  if (path === '/next') return { name: 'next' };
  if (path.startsWith(PAST_PREFIX)) return parsePast(path) ?? { name: 'today' };
  if (path === SETUP_PREFIX || path.startsWith(`${SETUP_PREFIX}/`)) {
    const step = path.slice(SETUP_PREFIX.length + 1);
    return { name: 'setup', step: isSetupStep(step) ? step : 'kind' };
  }
  for (const [prefix, name] of [
    [WORKOUT_PREFIX, 'workout'],
    [RUN_PREFIX, 'run'],
  ] as const) {
    if (!path.startsWith(prefix)) continue;
    // a malformed escape is treated as an unknown path
    const id = decodeId(path.slice(prefix.length));
    if (id !== undefined) return { name, id };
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

function routePath(route: Exclude<Route, { name: 'setup' }>): string {
  switch (route.name) {
    case 'workout':
    case 'run':
    case 'past':
      return `/${route.name}/${encodeURIComponent(route.id)}`;
    case 'pastWorkout':
      return `${PAST_PREFIX}${encodeURIComponent(route.plan)}${WORKOUT_PREFIX}${encodeURIComponent(route.id)}`;
    case 'settingsCalendar':
      return '/settings/calendar';
    case 'settingsGarmin':
      return '/settings/garmin';
    case 'settingsServer':
      return '/settings/server';
    case 'settingsData':
      return '/settings/data';
    case 'settingsDeveloper':
      return '/settings/developer';
    default:
      return `/${route.name}`;
  }
}

export function toHash(route: Route, date: IsoDate): string {
  if (route.name === 'setup') return setupHash(route.step);
  return `#${routePath(route)}?date=${date}`;
}
