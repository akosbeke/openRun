import type { IsoDate } from '@plansays/engine';
import { isRecord } from '@plansays/training';
import type { IntervalsEvent, IntervalsWorkout } from '@plansays/training';

const HOST = 'https://intervals.icu';
// 0: the athlete the access belongs to
const ATHLETE = `${HOST}/api/v1/athlete/0`;
const TIMEOUT_MS = 20_000;

// key: the runner's own API key, only in a developer's build
export type Access = { readonly kind: 'token' | 'key'; readonly value: string };

// ended: the access no longer works. forbidden: it works, but not for this. offline: intervals.icu
// can't be reached or is down. busy: it had too many requests, from this app or from all its runners
export type IntervalsFailure = 'ended' | 'forbidden' | 'offline' | 'busy' | 'failed';

export class IntervalsError extends Error {
  override readonly name = 'IntervalsError';
  constructor(readonly reason: IntervalsFailure) {
    super(reason);
  }
}

// refused: a watch service did not take it
export type FoundEvent = IntervalsEvent & { readonly refused: boolean };
// undefined: intervals.icu doesn't say
export type Services = {
  readonly garmin: boolean | undefined;
  readonly coros: boolean | undefined;
  readonly suunto: boolean | undefined;
};

export interface IntervalsClient {
  events(oldest: IsoDate, newest: IsoDate): Promise<FoundEvent[]>;
  // Adds them, or changes the ones there with the same externalId. All in one request: intervals.icu
  // passes the week on at the first one it saves, and leaves out those that come while it does
  save(workouts: readonly IntervalsWorkout[]): Promise<void>;
  // Any that are already gone are fine
  remove(ids: readonly number[]): Promise<void>;
  // thresholdMps: of running, in metres per second; undefined when it doesn't say. uploads: whether
  // planned workouts are passed on
  athlete(): Promise<{
    readonly thresholdMps: number | 'none' | undefined;
    readonly uploads: Services;
  }>;
  connections(): Promise<Services>;
  setThreshold(mps: number): Promise<void>;
  // Ends the access
  disconnect(): Promise<void>;
}

function objectOf(v: unknown): Record<string, unknown> {
  if (!isRecord(v)) throw new IntervalsError('failed');
  return v;
}

function listOf(v: unknown): readonly unknown[] {
  if (!Array.isArray(v)) throw new IntervalsError('failed');
  return v;
}

const flag = (v: unknown): boolean | undefined => (typeof v === 'boolean' ? v : undefined);

function eventOf(raw: unknown): FoundEvent {
  const e = objectOf(raw);
  const { id, start_date_local: start } = e;
  if (!Number.isSafeInteger(id) || typeof start !== 'string' || !/^\d{4}-\d\d-\d\d/.test(start)) {
    throw new IntervalsError('failed');
  }
  const text = (key: string) => (typeof e[key] === 'string' ? e[key] : undefined);
  const [externalId, name, description, type] = [
    text('external_id'),
    text('name'),
    text('description'),
    text('type'),
  ];
  return {
    id: id as number,
    date: start.slice(0, 10),
    ...(externalId !== undefined && { externalId }),
    ...(name !== undefined && { name }),
    ...(description !== undefined && { description }),
    ...(type !== undefined && { type }),
    refused: Array.isArray(e['push_errors']) && e['push_errors'].length > 0,
  };
}

function thresholdOf(settings: unknown): number | 'none' | undefined {
  if (!Array.isArray(settings)) return undefined;
  const running = settings
    .filter(isRecord)
    .find((s) => Array.isArray(s['types']) && s['types'].includes('Run'));
  const mps = running?.['threshold_pace'];
  return typeof mps === 'number' && mps > 0 ? mps : 'none';
}

const bodyOf = ({ externalId, date, name, description }: IntervalsWorkout) => ({
  category: 'WORKOUT',
  type: 'Run',
  target: 'PACE',
  external_id: externalId,
  start_date_local: `${date}T00:00:00`,
  name,
  description,
});

// The answer, whatever its status
async function request(fetchFn: typeof fetch, url: string, init: RequestInit): Promise<Response> {
  let answer: Response;
  try {
    answer = await fetchFn(url, {
      ...init,
      cache: 'no-store',
      credentials: 'omit',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new IntervalsError('offline');
  }
  if (answer.status === 429) throw new IntervalsError('busy');
  if (answer.status >= 500) throw new IntervalsError('offline');
  return answer;
}

async function jsonOf(answer: Response): Promise<unknown> {
  try {
    return await answer.json();
  } catch (e) {
    // Any other error: the connection was lost halfway
    throw new IntervalsError(e instanceof SyntaxError ? 'failed' : 'offline');
  }
}

const authorization = ({ kind, value }: Access): string =>
  kind === 'token' ? `Bearer ${value}` : `Basic ${btoa(`API_KEY:${value}`)}`;

export function intervalsClient(
  access: Access,
  fetchFn: typeof fetch = (input, init) => fetch(input, init),
): IntervalsClient {
  async function call(
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    url: string,
    body?: unknown,
  ): Promise<Response> {
    const answer = await request(fetchFn, url, {
      method,
      headers: {
        Authorization: authorization(access),
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    if (answer.status === 401) throw new IntervalsError('ended');
    if (answer.status === 403) throw new IntervalsError('forbidden');
    return answer;
  }
  async function ok(...args: Parameters<typeof call>): Promise<Response> {
    const answer = await call(...args);
    if (!answer.ok) throw new IntervalsError('failed');
    return answer;
  }
  const read = async (url: string): Promise<unknown> => jsonOf(await ok('GET', url));
  // Without the calendar the access is of no use, so one that lost it has ended
  async function onCalendar<T>(task: () => Promise<T>): Promise<T> {
    try {
      return await task();
    } catch (e) {
      if (e instanceof IntervalsError && e.reason === 'forbidden')
        throw new IntervalsError('ended');
      throw e;
    }
  }

  return {
    events: (oldest, newest) =>
      onCalendar(async () => {
        const query = new URLSearchParams({ oldest, newest });
        return listOf(await read(`${ATHLETE}/events?${query}`)).map(eventOf);
      }),
    save: (workouts) =>
      onCalendar(async () => {
        const query = 'upsert=true&upsertOnUid=false&updatePlanApplied=false';
        await ok('POST', `${ATHLETE}/events/bulk?${query}`, workouts.map(bodyOf));
      }),
    remove: (ids) =>
      onCalendar(async () => {
        await ok(
          'PUT',
          `${ATHLETE}/events/bulk-delete`,
          ids.map((id) => ({ id })),
        );
      }),
    async athlete() {
      const a = objectOf(await read(ATHLETE));
      return {
        thresholdMps: thresholdOf(a['sportSettings']),
        uploads: {
          garmin: flag(a['icu_garmin_upload_workouts']),
          coros: flag(a['coros_upload_workouts']),
          suunto: flag(a['suunto_upload_workouts']),
        },
      };
    },
    async connections() {
      const c = objectOf(await read(`${ATHLETE}/connections`));
      return {
        garmin: flag(c['garmin_training_connected']),
        coros: flag(c['coros_connected']),
        suunto: flag(c['suunto_connected']),
      };
    },
    async setThreshold(mps) {
      await ok('PUT', `${ATHLETE}/sport-settings/Run?recalcHrZones=false`, { threshold_pace: mps });
    },
    async disconnect() {
      // A key belongs to the runner, not to the app
      if (access.kind === 'token') await ok('DELETE', `${HOST}/api/v1/disconnect-app`);
    },
  };
}

export const authorizePage = `${HOST}/oauth/authorize`;

// The code of a finished sign-in for an access. id and name: the athlete's, when it says them
export async function exchangeCode(
  p: { clientId: string; code: string; verifier: string },
  fetchFn: typeof fetch = (input, init) => fetch(input, init),
): Promise<{ token: string; scopes: readonly string[]; name: string; id?: string }> {
  const answer = await request(fetchFn, `${HOST}/api/oauth/token`, {
    method: 'POST',
    body: new URLSearchParams({
      client_id: p.clientId,
      code: p.code,
      code_verifier: p.verifier,
    }),
  });
  if (!answer.ok) throw new IntervalsError('failed');
  const got = objectOf(await jsonOf(answer));
  const { access_token: token, scope } = got;
  const athlete = isRecord(got['athlete']) ? got['athlete'] : {};
  const { id, name } = athlete;
  if (typeof token !== 'string' || token === '' || typeof scope !== 'string') {
    throw new IntervalsError('failed');
  }
  return {
    token,
    scopes: scope.split(/[\s,]+/).filter((s) => s !== ''),
    name: typeof name === 'string' ? name : '',
    ...((typeof id === 'string' || typeof id === 'number') && { id: String(id) }),
  };
}
