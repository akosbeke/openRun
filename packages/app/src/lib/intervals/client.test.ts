import { afterEach, describe, expect, it, vi } from 'vitest';
import { IntervalsError, exchangeCode, intervalsClient } from './client';
import type { IntervalsClient } from './client';

type Reply = { status?: number; body?: unknown; raw?: string };
const ATHLETE = 'https://intervals.icu/api/v1/athlete/0';

function fake(reply: Reply | Error) {
  const fetchFn = vi.fn(async (...sent: Parameters<typeof fetch>) => {
    void sent;
    if (reply instanceof Error) throw reply;
    return new Response(reply.raw ?? JSON.stringify(reply.body ?? {}), {
      status: reply.status ?? 200,
    });
  });
  const sent = () => {
    const [url, init] = fetchFn.mock.calls[0] ?? [];
    return { url, init: init as RequestInit };
  };
  return { fetchFn, sent };
}
const token = { kind: 'token', value: 'secret' } as const;
const withReply = (reply: Reply | Error, access: Parameters<typeof intervalsClient>[0] = token) => {
  const f = fake(reply);
  return { ...f, client: intervalsClient(access, f.fetchFn) };
};
const reasonOf = (task: Promise<unknown>) =>
  task.then(
    () => 'none',
    (e: unknown) => (e instanceof IntervalsError ? e.reason : e),
  );

const workout = {
  externalId: 'plansays:c/1',
  date: '2026-12-27',
  name: 'Easy run',
  description: 'Easy.\n\n- Run 8km',
  done: false,
};
const body = {
  category: 'WORKOUT',
  type: 'Run',
  target: 'PACE',
  external_id: 'plansays:c/1',
  start_date_local: '2026-12-27T00:00:00',
  name: 'Easy run',
  description: 'Easy.\n\n- Run 8km',
};

afterEach(() => vi.restoreAllMocks());

describe('the intervals.icu client', () => {
  it('sends the access of a sign-in as a bearer, and a personal key as a password', async () => {
    const signedIn = withReply({ body: [] });
    await signedIn.client.events('2026-12-25', '2026-12-31');
    expect(signedIn.sent().init.headers).toEqual({ Authorization: 'Bearer secret' });
    const keyed = withReply({ body: [] }, { kind: 'key', value: 'secret' });
    await keyed.client.events('2026-12-25', '2026-12-31');
    expect(keyed.sent().init.headers).toEqual({ Authorization: `Basic ${btoa('API_KEY:secret')}` });
  });

  it('reads the events of the calendar, the runner’s own ones too', async () => {
    const { client, sent } = withReply({
      body: [
        {
          id: 5,
          external_id: 'plansays:c/1',
          start_date_local: '2026-12-27T00:00:00',
          name: 'Easy run',
          description: 'Easy.',
          type: 'Run',
          push_errors: [{ service: 'GARMIN', message: 'No' }],
        },
        { id: 6, external_id: null, start_date_local: '2026-12-28T08:30:00', push_errors: null },
      ],
    });
    expect(await client.events('2026-12-25', '2027-12-25')).toEqual([
      {
        id: 5,
        externalId: 'plansays:c/1',
        date: '2026-12-27',
        name: 'Easy run',
        description: 'Easy.',
        type: 'Run',
        refused: true,
      },
      { id: 6, date: '2026-12-28', refused: false },
    ]);
    expect(sent().url).toBe(`${ATHLETE}/events?oldest=2026-12-25&newest=2027-12-25`);
  });

  it.each<[string, (c: IntervalsClient) => Promise<void>, string, string, unknown]>([
    [
      'saves workouts in one request',
      (c) => c.save([workout, { ...workout, externalId: 'plansays:c/2' }]),
      'POST',
      '/events/bulk?upsert=true&upsertOnUid=false&updatePlanApplied=false',
      [body, { ...body, external_id: 'plansays:c/2' }],
    ],
    [
      'removes workouts in one request',
      (c) => c.remove([7, 8]),
      'PUT',
      '/events/bulk-delete',
      [{ id: 7 }, { id: 8 }],
    ],
    [
      'sets the threshold pace',
      (c) => c.setThreshold(3.7),
      'PUT',
      '/sport-settings/Run?recalcHrZones=false',
      { threshold_pace: 3.7 },
    ],
  ])('%s', async (_, act, method, path, sentBody) => {
    const { client, sent } = withReply({});
    await act(client);
    const { url, init } = sent();
    expect(url).toBe(`${ATHLETE}${path}`);
    expect(init.method).toBe(method);
    expect(JSON.parse(init.body as string)).toEqual(sentBody);
  });

  it('reads the threshold pace of running and what is passed on', async () => {
    const athlete = (sportSettings: unknown) => ({
      body: {
        icu_garmin_upload_workouts: true,
        coros_upload_workouts: false,
        suunto_upload_workouts: true,
        sportSettings,
      },
    });
    const uploads = { garmin: true, coros: false, suunto: true };
    const ride = { types: ['Ride'], threshold_pace: 9 };
    expect(
      await withReply(
        athlete([ride, { types: ['Run', 'TrailRun'], threshold_pace: 3.7 }]),
      ).client.athlete(),
    ).toEqual({ thresholdMps: 3.7, uploads });
    for (const none of [null, 0]) {
      const got = withReply(athlete([ride, { types: ['Run'], threshold_pace: none }]));
      expect(await got.client.athlete()).toEqual({ thresholdMps: 'none', uploads });
    }
  });

  it('takes what it doesn’t say as not known, and still reads the rest', async () => {
    const body = { icu_garmin_upload_workouts: null, sportSettings: [{ types: ['Run'] }] };
    expect(await withReply({ body }).client.athlete()).toEqual({
      thresholdMps: 'none',
      uploads: { garmin: undefined, coros: undefined, suunto: undefined },
    });
    expect((await withReply({ body: {} }).client.athlete()).thresholdMps).toBeUndefined();
  });

  it('reads which watches are connected', async () => {
    const { client, sent } = withReply({
      body: {
        garmin_training_connected: false,
        garmin_health_connected: true,
        coros_connected: true,
        suunto_connected: false,
      },
    });
    expect(await client.connections()).toEqual({ garmin: false, coros: true, suunto: false });
    expect(sent().url).toBe(`${ATHLETE}/connections`);
  });

  it('ends the access of a sign-in, and leaves a personal key alone', async () => {
    const signedIn = withReply({});
    await signedIn.client.disconnect();
    expect(signedIn.sent()).toMatchObject({
      url: 'https://intervals.icu/api/v1/disconnect-app',
      init: { method: 'DELETE' },
    });
    const keyed = withReply({}, { kind: 'key', value: 'secret' });
    await keyed.client.disconnect();
    expect(keyed.fetchFn).not.toHaveBeenCalled();
  });

  it('tells an ended access from one that does not reach that far', async () => {
    const on = (status: number) => withReply({ status }).client;
    expect(await reasonOf(on(401).athlete())).toBe('ended');
    expect(await reasonOf(on(403).athlete())).toBe('forbidden');
    // Of no use without the calendar
    expect(await reasonOf(on(403).events('2026-12-25', '2026-12-31'))).toBe('ended');
    expect(await reasonOf(on(403).save([workout]))).toBe('ended');
  });

  it('tells too many requests from a site that is down', async () => {
    expect(await reasonOf(withReply({ status: 429 }).client.connections())).toBe('busy');
  });

  it('is offline without an answer, or with one that says that it is down', async () => {
    expect(await reasonOf(withReply(new TypeError('no network')).client.connections())).toBe(
      'offline',
    );
    for (const status of [500, 503]) {
      expect(await reasonOf(withReply({ status }).client.connections())).toBe('offline');
    }
  });

  it.each<[string, Reply]>([
    ['another status', { status: 422 }],
    ['no JSON', { raw: '<html>' }],
    ['no list', { body: {} }],
    ['an event without an id', { body: [{ start_date_local: '2026-12-27T00:00:00' }] }],
    ['an event without a day', { body: [{ id: 1 }] }],
  ])('fails on %s', async (_, reply) => {
    expect(await reasonOf(withReply(reply).client.events('2026-12-25', '2026-12-31'))).toBe(
      'failed',
    );
  });
});

describe('the code of a sign-in', () => {
  const p = { clientId: '12', code: 'c0de', verifier: 'v' };
  const got = {
    token_type: 'Bearer',
    access_token: 'secret',
    scope: 'CALENDAR:WRITE,SETTINGS:WRITE',
    athlete: { id: '1', name: 'Akos' },
  };

  it('is exchanged for an access, without a client secret', async () => {
    const { fetchFn, sent } = fake({ body: got });
    expect(await exchangeCode(p, fetchFn)).toEqual({
      token: 'secret',
      scopes: ['CALENDAR:WRITE', 'SETTINGS:WRITE'],
      name: 'Akos',
      id: '1',
    });
    expect(sent().url).toBe('https://intervals.icu/api/oauth/token');
    expect(Object.fromEntries(sent().init.body as URLSearchParams)).toEqual({
      client_id: '12',
      code: 'c0de',
      code_verifier: 'v',
    });
  });

  it('is taken without the athlete, so that the access can still be ended', async () => {
    const { fetchFn } = fake({ body: { ...got, athlete: undefined } });
    expect(await exchangeCode(p, fetchFn)).toMatchObject({ token: 'secret', name: '' });
  });

  it.each<[string, Reply]>([
    ['a refusal', { status: 400 }],
    ['no token', { body: { ...got, access_token: undefined } }],
    ['no scopes', { body: { ...got, scope: undefined } }],
  ])('fails on %s', async (_, reply) => {
    expect(await reasonOf(exchangeCode(p, fake(reply).fetchFn))).toBe('failed');
  });
});
