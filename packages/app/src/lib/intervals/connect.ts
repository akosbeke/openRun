import type { GarminConnectProblem } from '@plansays/text';
import { pkce } from '../sync/connect';
import type { ServerConnectPlugin } from '../sync/serverConnect';
import { errorName } from '../wipe/launch';
import type { AccessStore } from './access';
import { IntervalsError, authorizePage, exchangeCode, intervalsClient } from './client';
import type { IntervalsClient } from './client';
import type { Connection } from './sync';

// Given by intervals.icu once it has approved the app; public, as an app on a phone has no secret.
// Without it the feature is hidden
export const INTERVALS_CLIENT_ID: string | undefined = undefined;

const REDIRECT_URI = 'openrun://intervals';
const CALLBACK_SCHEME = 'openrun';
const CALENDAR = 'CALENDAR:WRITE';
const SETTINGS = 'SETTINGS:WRITE';

export type IntervalsConnectResult =
  | { kind: 'connected'; connection: Connection }
  | { kind: 'cancelled' }
  | { kind: 'failed'; problem: GarminConnectProblem };

type Deps = {
  clientId: string;
  plugin: Pick<ServerConnectPlugin, 'signIn'>;
  access: AccessStore;
  newId: () => string;
  fetch?: typeof fetch;
};

const failed = (problem: GarminConnectProblem): IntervalsConnectResult => ({
  kind: 'failed',
  problem,
});

export function intervalsAuthorizeUrl(p: {
  clientId: string;
  state: string;
  challenge: string;
}): string {
  const query = new URLSearchParams({
    client_id: p.clientId,
    redirect_uri: REDIRECT_URI,
    scope: `${CALENDAR},${SETTINGS}`,
    state: p.state,
    code_challenge: p.challenge,
    code_challenge_method: 'S256',
  });
  return `${authorizePage}?${query}`;
}

export function readIntervalsCallback(
  url: string,
  sentState: string,
): { code: string } | 'declined' | 'refused' {
  if (!url.startsWith(`${REDIRECT_URI}?`)) return 'refused';
  const fields = new URLSearchParams(url.slice(REDIRECT_URI.length + 1));
  const only = (name: string) => {
    const all = fields.getAll(name);
    return all.length === 1 ? all[0] : undefined;
  };
  if (only('state') !== sentState) return 'refused';
  if (only('error') === 'access_denied') return 'declined';
  const code = only('code');
  return code ? { code } : 'refused';
}

// For an access nobody keeps; when it fails the runner still sees the app at intervals.icu
export const endAccess = (client: Pick<IntervalsClient, 'disconnect'>): Promise<void> =>
  client
    .disconnect()
    .catch((e: unknown) => console.warn('Could not end an unused access', errorName(e)));

export async function connectIntervals(deps: Deps): Promise<IntervalsConnectResult> {
  const { clientId, plugin, access } = deps;
  const state = deps.newId();
  const { verifier, challenge } = await pkce();
  let callback: string;
  try {
    ({ url: callback } = await plugin.signIn({
      url: intervalsAuthorizeUrl({ clientId, state, challenge }),
      callbackScheme: CALLBACK_SCHEME,
    }));
  } catch (e) {
    if ((e as { code?: unknown } | undefined)?.code === 'cancelled') return { kind: 'cancelled' };
    console.error('The intervals.icu sign-in sheet failed', errorName(e));
    return failed('noSignIn');
  }
  const read = readIntervalsCallback(callback, state);
  if (read === 'declined') return { kind: 'cancelled' };
  if (read === 'refused') {
    console.error('The intervals.icu sign-in came back without a code');
    return failed('noSignIn');
  }

  let got: Awaited<ReturnType<typeof exchangeCode>>;
  try {
    got = await exchangeCode({ clientId, code: read.code, verifier }, deps.fetch);
  } catch (e) {
    const reason = e instanceof IntervalsError ? e.reason : errorName(e);
    console.error(`Could not finish the intervals.icu sign-in: ${reason}`);
    const offline = reason === 'offline';
    return failed(offline ? 'offline' : 'noSignIn');
  }
  const token = { kind: 'token', value: got.token } as const;
  const giveUp = async (problem: GarminConnectProblem) => {
    await endAccess(intervalsClient(token, deps.fetch));
    return failed(problem);
  };
  if (!got.scopes.includes(CALENDAR)) return giveUp('noCalendar');
  try {
    await access.save(token);
  } catch (e) {
    console.error('Could not save the access to intervals.icu', errorName(e));
    return giveUp('notSaved');
  }
  return {
    kind: 'connected',
    connection: {
      name: got.name,
      settings: got.scopes.includes(SETTINGS),
      ...(got.id !== undefined && { id: got.id }),
    },
  };
}
