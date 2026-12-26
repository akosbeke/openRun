import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Access } from './client';
import { connectIntervals, intervalsAuthorizeUrl, readIntervalsCallback } from './connect';

const STATE = 'state-1';

function setUp({
  scope = 'CALENDAR:WRITE,SETTINGS:WRITE',
  callback = `run.plansays.app://intervals?code=c0de&state=${STATE}`,
  signInError,
  saveError,
  fetchError,
}: {
  scope?: string;
  callback?: string;
  signInError?: unknown;
  saveError?: unknown;
  fetchError?: unknown;
} = {}) {
  let saved: Access | undefined;
  const calls: string[] = [];
  const signIn = vi.fn(async (o: { url: string; callbackScheme: string }) => {
    void o;
    if (signInError !== undefined) throw signInError;
    return { url: callback };
  });
  const result = connectIntervals({
    clientId: '12',
    plugin: { signIn },
    newId: () => STATE,
    access: {
      read: async () => saved,
      async save(access) {
        if (saveError !== undefined) throw saveError;
        saved = access;
      },
      async delete() {
        saved = undefined;
      },
    },
    fetch: async (url, init) => {
      if (fetchError !== undefined) throw fetchError;
      calls.push(`${init?.method} ${url as string}`);
      return new Response(
        JSON.stringify({ access_token: 'secret', scope, athlete: { name: 'Akos' } }),
      );
    },
  });
  return { result, signIn, calls, saved: () => saved };
}
const EXCHANGE = 'POST https://intervals.icu/api/oauth/token';
const END = 'DELETE https://intervals.icu/api/v1/disconnect-app';

describe('connecting intervals.icu', () => {
  let logs: ReturnType<typeof vi.spyOn>[];
  beforeEach(() => {
    logs = (['error', 'warn'] as const).map((level) =>
      vi.spyOn(console, level).mockImplementation(() => undefined),
    );
  });
  afterEach(() => {
    // Neither the access nor the code of the sign-in is ever logged
    expect(JSON.stringify(logs.map((l) => l.mock.calls))).not.toMatch(/secret|c0de/);
    vi.restoreAllMocks();
  });

  it('asks for the calendar and the settings, without a secret', () => {
    expect(intervalsAuthorizeUrl({ clientId: '12', state: STATE, challenge: 'ch' })).toBe(
      'https://intervals.icu/oauth/authorize?client_id=12&redirect_uri=run.plansays.app%3A%2F%2Fintervals' +
        '&scope=CALENDAR%3AWRITE%2CSETTINGS%3AWRITE&state=state-1&code_challenge=ch' +
        '&code_challenge_method=S256',
    );
  });

  it('keeps the access in the Keychain and says who is connected', async () => {
    const { result, saved, calls, signIn } = setUp();
    expect(await result).toEqual({
      kind: 'connected',
      connection: { name: 'Akos', settings: true },
    });
    expect(saved()).toEqual({ kind: 'token', value: 'secret' });
    expect(calls).toEqual([EXCHANGE]);
    expect(signIn.mock.calls[0]?.[0].callbackScheme).toBe('run.plansays.app');
  });

  it('connects without the settings', async () => {
    const { result } = setUp({ scope: 'CALENDAR:WRITE' });
    expect(await result).toMatchObject({ kind: 'connected', connection: { settings: false } });
  });

  it('ends an access without the calendar', async () => {
    const { result, saved, calls } = setUp({ scope: 'SETTINGS:WRITE,CALENDAR:READ' });
    expect(await result).toEqual({ kind: 'failed', problem: 'noCalendar' });
    expect(saved()).toBeUndefined();
    expect(calls).toEqual([EXCHANGE, END]);
  });

  it('ends an access it can not keep', async () => {
    const { result, calls } = setUp({ saveError: new Error('secret') });
    expect(await result).toEqual({ kind: 'failed', problem: 'notSaved' });
    expect(calls).toEqual([EXCHANGE, END]);
  });

  it('is cancelled when the runner closes the sheet or declines', async () => {
    const closed = setUp({ signInError: Object.assign(new Error(), { code: 'cancelled' }) });
    expect(await closed.result).toEqual({ kind: 'cancelled' });
    const declined = setUp({
      callback: `run.plansays.app://intervals?error=access_denied&state=${STATE}`,
    });
    expect(await declined.result).toEqual({ kind: 'cancelled' });
    expect(declined.calls).toEqual([]);
  });

  it('fails when the sheet does', async () => {
    const { result } = setUp({ signInError: Object.assign(new Error(), { code: 'failed' }) });
    expect(await result).toEqual({ kind: 'failed', problem: 'noSignIn' });
  });

  it('says when intervals.icu can’t be reached', async () => {
    const { result } = setUp({ fetchError: new TypeError('no network') });
    expect(await result).toEqual({ kind: 'failed', problem: 'offline' });
  });

  it.each([
    ['another state', 'run.plansays.app://intervals?code=c0de&state=other'],
    ['no state', 'run.plansays.app://intervals?code=c0de'],
    ['two states', `run.plansays.app://intervals?code=c0de&state=${STATE}&state=${STATE}`],
    ['no code', `run.plansays.app://intervals?state=${STATE}`],
    ['another address', `run.plansays.app://connected?code=c0de&state=${STATE}`],
  ])('refuses an answer with %s', async (_, callback) => {
    expect(readIntervalsCallback(callback, STATE)).toBe('refused');
    const { result, calls } = setUp({ callback });
    expect(await result).toEqual({ kind: 'failed', problem: 'noSignIn' });
    expect(calls).toEqual([]);
  });
});
