import type { IsoDate } from '@openrun/engine';
import { isValidIsoDate } from './dates';

export type Route =
  { name: 'today' } | { name: 'plan' } | { name: 'plans' } | { name: 'workout'; id: string };

const WORKOUT_PREFIX = '/workout/';

function parseRoute(path: string): Route {
  if (path === '/plan') return { name: 'plan' };
  if (path === '/plans') return { name: 'plans' };
  if (path.startsWith(WORKOUT_PREFIX)) {
    const raw = path.slice(WORKOUT_PREFIX.length);
    try {
      const id = decodeURIComponent(raw);
      if (id) return { name: 'workout', id };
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

export function toHash(route: Route, date: IsoDate): string {
  const path =
    route.name === 'workout' ? `/workout/${encodeURIComponent(route.id)}` : `/${route.name}`;
  return `#${path}?date=${date}`;
}
