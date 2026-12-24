import type { IsoDate, RunRecord } from '@plansays/engine';
import { emptyDocument, makeOperation } from '@plansays/training';
import type { ImportOutcome, Operation } from '@plansays/training';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockInstance } from 'vitest';
import { checkAddress, createClient } from './client';
import type { QueueEntry } from './types';

const now = { today: '2026-12-16' as IsoDate, at: '2026-12-16T09:30:00.000Z' };
const operation: Operation = makeOperation(
  { op: 'easeBackIn', args: {}, entry: { id: 'entry-1', note: { kind: 'easeBackIn' } } },
  now,
  [],
);
const operationJson: unknown = JSON.parse(JSON.stringify(operation));
const entry: QueueEntry = { id: 'op-1', base: 2, operation, expect: 'abc' };

const runRecord: Omit<RunRecord, 'track'> = {
  id: 'r1',
  source: { bundleId: 'com.apple.health' },
  start: '2026-12-16T07:00:00.000Z',
  end: '2026-12-16T07:30:00.000Z',
  date: '2026-12-16' as IsoDate,
  location: 'outdoor',
  distanceM: 5000,
  movingS: 1800,
  elapsedS: 1800,
};

type Seen = { url: string; init: RequestInit };

function first(seen: Seen[]): Seen {
  const one = seen.find((s) => !s.url.endsWith('/health'));
  if (!one) throw new Error('no request was made');
  return one;
}

// What /health answers, which the client asks for the server's version before its first request
const health = (server: string | undefined = '0.2.0') =>
  new Response(JSON.stringify({ status: 'ok', app: 'openrun', server }));

// What the phone confirmed last
const SEEN = { version: 2, last: 'op-2' };

const bodyOf = (seen: Seen[]): unknown => JSON.parse(first(seen).init.body as string);

function setup(answer: (() => Response) | Error, healthAnswer = () => health(), version = '0.2.0') {
  const seen: Seen[] = [];
  const fetchFake = ((url: string, init: RequestInit) => {
    seen.push({ url, init });
    if (answer instanceof Error) return Promise.reject(answer);
    if (url.endsWith('/health')) return Promise.resolve(healthAnswer());
    return Promise.resolve(answer());
  }) as unknown as typeof fetch;
  const client = createClient({
    address: 'https://run.example.com',
    key: () => Promise.resolve('secret-key'),
    fetch: fetchFake,
    version,
  });
  return { client, seen };
}

const reply = (code: number, body: unknown) => () =>
  new Response(JSON.stringify(body), { status: code });

const sendWith = (code: number, body: unknown) =>
  setup(reply(code, body)).client.send(entry, 'gen-1', SEEN);

describe('send', () => {
  it('maps 200 applied', async () => {
    const body = {
      status: 'applied',
      generation: 'gen-1',
      version: 3,
      fingerprint: 'fp',
      outcome: { kind: 'none' },
    };
    expect(await sendWith(200, body)).toEqual(body);
  });

  it('keeps the run ids of a full import outcome and drops the rest', async () => {
    const outcome: Omit<ImportOutcome, 'records'> & { records: Omit<RunRecord, 'track'>[] } = {
      kind: 'import',
      moved: [],
      imported: [{ key: 'current', sessionId: 's1', date: '2026-12-16' as IsoDate }],
      newTreadmill: [],
      unlogged: [],
      logged: ['s1'],
      handledWorkoutIds: ['w1'],
      handledPlanIds: [],
      records: [runRecord],
      waiting: false,
      followerChanged: false,
      state: { fromWatch: [], treadmill: [] },
      warnings: ['w'],
    };
    const body = { status: 'applied', generation: 'g', version: 3, fingerprint: 'fp', outcome };
    expect((await sendWith(200, body)) as unknown).toEqual({
      status: 'applied',
      generation: 'g',
      version: 3,
      fingerprint: 'fp',
      outcome: { kind: 'import', warnings: ['w'], records: [{ id: 'r1' }] },
    });
  });

  it.each([{}, { kind: 'bogus' }, { kind: 'log' }, { kind: 'import', warnings: [] }])(
    'says invalid for an applied outcome %j',
    async (outcome) => {
      const body = { status: 'applied', generation: 'g', version: 3, fingerprint: 'fp', outcome };
      expect(await sendWith(200, body)).toEqual({ status: 'invalid' });
    },
  );

  it('maps 409 recheck with the document', async () => {
    const answer = await sendWith(409, { status: 'recheck', version: 5, document: emptyDocument });
    expect(answer).toEqual({ status: 'recheck', version: 5, document: emptyDocument });
  });

  it('maps 422 refused with the name and the problem, not the message', async () => {
    const error = { name: 'InvalidRequestError', message: 'x', problem: { code: 'move-race' } };
    expect(await sendWith(422, { status: 'refused', error })).toEqual({
      status: 'refused',
      error: { name: 'InvalidRequestError', problem: { code: 'move-race' } },
    });
    expect(
      await sendWith(422, { status: 'refused', error: { name: 'NoPlanError', message: 'x' } }),
    ).toEqual({ status: 'refused', error: { name: 'NoPlanError' } });
  });

  it('logs what was refused and why, in names and codes only', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const loggedFor = async (error: object) => {
      warn.mockClear();
      await sendWith(422, { status: 'refused', error });
      return warn.mock.calls;
    };
    const name = 'InvalidRequestError';
    expect(await loggedFor({ name, message: 'secret', problem: { code: 'too-windy' } })).toEqual([
      ['The server refused easeBackIn: InvalidRequestError, too-windy'],
    ]);
    expect(await loggedFor({ name: 'NoPlanError', message: 'secret' })).toEqual([
      ['The server refused easeBackIn: NoPlanError, no code'],
    ]);
    expect(await loggedFor({ name: 'a secret', problem: { code: 'a secret' } })).toEqual([
      ['The server refused easeBackIn: unknown name, unknown code'],
    ]);
    warn.mockRestore();
  });

  it('reads a problem of a newer server it does not know as general', async () => {
    const error = { name: 'InvalidRequestError', message: 'x', problem: { code: 'too-windy' } };
    expect(await sendWith(422, { status: 'refused', error })).toEqual({
      status: 'refused',
      error: { name: 'InvalidRequestError', problem: { code: 'general' } },
    });
  });

  it.each([
    [422, 'updateServer'],
    [426, 'updateApp'],
    [409, 'download'],
    [409, 'diverged'],
    [409, 'idReused'],
    [400, 'invalid'],
    [413, 'tooLarge'],
    [401, 'unauthorized'],
  ] as const)('maps %i %s', async (code, status) => {
    expect(await sendWith(code, { status })).toEqual({ status });
  });

  it('says offline when fetch rejects, and logs only the error name', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { client } = setup(new TypeError('failed for https://run.example.com secret-key'));
    expect(await client.send(entry, 'gen-1', SEEN)).toEqual({ status: 'offline' });
    expect(warn).toHaveBeenCalledWith(expect.any(String), 'TypeError');
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/secret-key|failed for/);
    warn.mockRestore();
  });

  it('says offline for 502', async () => {
    expect(await sendWith(502, 'bad gateway')).toEqual({ status: 'offline' });
  });

  it('says invalid for a non-JSON answer', async () => {
    const { client } = setup(() => new Response('<html>', { status: 200 }));
    expect(await client.send(entry, 'gen-1', SEEN)).toEqual({ status: 'invalid' });
  });

  it('says invalid for an applied answer that lacks fields', async () => {
    expect(await sendWith(200, { status: 'applied', version: 3 })).toEqual({ status: 'invalid' });
  });

  it('says invalid when a recheck document fails the check', async () => {
    const answer = await sendWith(409, { status: 'recheck', version: 5, document: { unit: 'x' } });
    expect(answer).toEqual({ status: 'invalid' });
  });

  it('sends the id, base, operation, expect and generation', async () => {
    const { client, seen } = setup(reply(409, { status: 'download' }));
    await client.send(entry, 'gen-1', SEEN);
    expect(bodyOf(seen)).toEqual({
      id: 'op-1',
      base: 2,
      operation: operationJson,
      expect: 'abc',
      generation: 'gen-1',
      after: 2,
      last: 'op-2',
    });
  });

  it('says unauthorized without a request when there is no key', async () => {
    const seen: string[] = [];
    const client = createClient({
      address: 'https://run.example.com',
      key: () => Promise.resolve(undefined),
      fetch: ((url: string) => {
        seen.push(url);
        return Promise.reject(new Error('unexpected'));
      }) as unknown as typeof fetch,
      version: '0.1.0',
    });
    expect(await client.send(entry, undefined, SEEN)).toEqual({ status: 'unauthorized' });
    expect(seen).toEqual([]);
  });
});

describe('requests', () => {
  it('carry the client version and the bearer key', async () => {
    const { client, seen } = setup(reply(404, { status: 'empty' }));
    await client.document();
    const headers = first(seen).init.headers as Record<string, string>;
    expect(headers['OpenRun-Client-Version']).toBe('0.2.0');
    expect(headers.Authorization).toBe('Bearer secret-key');
  });

  it('carry the time zone and the waiting run ids', async () => {
    const seen: Seen[] = [];
    const client = createClient({
      address: 'https://run.example.com',
      key: () => Promise.resolve('secret-key'),
      fetch: ((url: string, init: RequestInit) => {
        seen.push({ url, init });
        if (url.endsWith('/health')) return Promise.resolve(health());
        return Promise.resolve(new Response('{}', { status: 404 }));
      }) as unknown as typeof fetch,
      version: '0.1.0',
      waiting: () => ['s1', 's2'],
    });
    await client.document();
    const headers = first(seen).init.headers as Record<string, string>;
    expect(headers['OpenRun-Time-Zone']).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone);
    expect(headers['OpenRun-Waiting']).toBe('s1,s2');
  });

  it('send only the 100 most recently imported waiting run ids', async () => {
    const seen: Seen[] = [];
    const ids = Array.from({ length: 130 }, (_, i) => `s${i}`);
    const client = createClient({
      address: 'https://run.example.com',
      key: () => Promise.resolve('secret-key'),
      fetch: ((url: string, init: RequestInit) => {
        seen.push({ url, init });
        if (url.endsWith('/health')) return Promise.resolve(health());
        return Promise.resolve(new Response('{}', { status: 404 }));
      }) as unknown as typeof fetch,
      version: '0.1.0',
      waiting: () => ids,
    });
    await client.document();
    const headers = first(seen).init.headers as Record<string, string>;
    expect(headers['OpenRun-Waiting']).toBe(ids.slice(30).join(','));
  });

  it('send no waiting header without a waiting list', async () => {
    const { client, seen } = setup(reply(404, { status: 'empty' }));
    await client.document();
    const headers = first(seen).init.headers as Record<string, string>;
    expect(headers).not.toHaveProperty('OpenRun-Waiting');
  });

  it('refuse a redirect, so the bearer key goes nowhere else', async () => {
    const { client, seen } = setup(reply(404, { status: 'empty' }));
    await client.document();
    await client.probe('https://run.example.com');
    await client.token('code', 'verifier');
    expect(seen.map((s) => new URL(s.url).pathname)).toEqual([
      '/health',
      '/api/document',
      '/health',
      '/api/token',
    ]);
    expect(new Set(seen.map((s) => s.init.redirect))).toEqual(new Set(['error']));
  });
});

describe('requests of a page the server serves', () => {
  const session = (code: number, body: unknown) => {
    const seen: Seen[] = [];
    const client = createClient({
      address: 'https://run.example.com',
      session: true,
      language: () => 'hu-HU',
      version: '0.3.0',
      fetch: ((url: string, init: RequestInit) => {
        seen.push({ url, init });
        return Promise.resolve(url.endsWith('/health') ? health('0.3.0') : reply(code, body)());
      }) as unknown as typeof fetch,
    });
    return { client, seen };
  };

  it('carry the cookie of the session, and no key or waiting run ids', async () => {
    const { client, seen } = session(200, { account: 'Ana', minimumClient: '0.2.0' });
    expect(await client.status()).toEqual({ account: 'Ana', minimumClient: '0.2.0' });
    const { init } = first(seen);
    expect(init.credentials).toBe('same-origin');
    expect(init.headers).toEqual({
      'OpenRun-Client-Version': '0.3.0',
      'OpenRun-Time-Zone': Intl.DateTimeFormat().resolvedOptions().timeZone,
      'OpenRun-Language': 'hu-HU',
    });
  });

  it('are offline when one gets no answer, as no preflight can have refused it', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const asked: string[] = [];
    const client = createClient({
      address: 'https://run.example.com',
      session: true,
      fetch: ((url: string) => {
        asked.push(new URL(url).pathname);
        return url.endsWith('/health')
          ? Promise.resolve(health())
          : Promise.reject(new TypeError());
      }) as unknown as typeof fetch,
    });
    expect(await client.status()).toEqual({ status: 'offline' });
    expect(asked).toEqual(['/health', '/api/status']);
    warn.mockRestore();
  });

  it('are unauthorized once the session has ended', async () => {
    const { client } = session(401, { status: 'unauthorized' });
    expect(await client.send(entry, 'gen-1', SEEN)).toEqual({ status: 'unauthorized' });
    expect(await client.document()).toEqual({ status: 'unauthorized' });
  });

  it('change nothing when the server forbids them', async () => {
    const { client } = session(403, { status: 'forbidden' });
    expect(await client.send(entry, 'gen-1', SEEN)).toEqual({ status: 'invalid' });
    expect(await client.upload(emptyDocument, new Map())).toEqual({ status: 'invalid' });
    expect(await client.clear()).toBe('invalid');
  });
});

describe('document', () => {
  it('returns the checked document', async () => {
    const { client } = setup(
      reply(200, { generation: 'gen-1', version: 4, document: emptyDocument }),
    );
    expect(await client.document()).toEqual({
      generation: 'gen-1',
      version: 4,
      doc: emptyDocument,
    });
  });

  it('says invalid for a document that fails the check', async () => {
    const { client } = setup(
      reply(200, { generation: 'gen-1', version: 4, document: { unit: 'x' } }),
    );
    expect(await client.document()).toEqual({ status: 'invalid' });
  });

  it('says empty for 404', async () => {
    const { client } = setup(reply(404, { status: 'empty' }));
    expect(await client.document()).toEqual({ status: 'empty' });
  });
});

describe('operations', () => {
  it('asks with generation and after, and maps more', async () => {
    const { client, seen } = setup(
      reply(200, {
        generation: 'gen-1',
        version: 3,
        operations: [{ version: 3, id: 'op-3', operation: operationJson }],
        more: true,
      }),
    );
    const page = await client.operations('gen-1', SEEN);
    expect(first(seen).url).toBe(
      'https://run.example.com/api/operations?generation=gen-1&after=2&last=op-2',
    );
    expect(page).toMatchObject({ more: true, operations: [{ version: 3, id: 'op-3' }] });
  });

  it.each(['download', 'diverged'] as const)('says %s for another history', async (status) => {
    const { client } = setup(reply(409, { status }));
    expect(await client.operations('gen-1', { version: 0 })).toEqual({ status });
  });

  it('says invalid for an operation that does not parse', async () => {
    const { client } = setup(
      reply(200, { operations: [{ version: 3, id: 'x', operation: { op: 'nope' } }], more: false }),
    );
    expect(await client.operations('gen-1', { version: 2 })).toEqual({ status: 'invalid' });
  });
});

describe('track', () => {
  it('says notFound for 404', async () => {
    const { client } = setup(reply(404, { status: 'notFound' }));
    expect(await client.track('run-1')).toEqual({ status: 'notFound' });
  });

  it('says invalid for a track that fails the check', async () => {
    const { client } = setup(reply(200, { track: [{ lat: 'x' }] }));
    expect(await client.track('run-1')).toEqual({ status: 'invalid' });
  });
});

describe('an answer this version cannot read', () => {
  // Shaped as each route's, with a part no 0.2.0 knows
  const unknown = {
    recheck: reply(409, { status: 'recheck', version: 5, document: { unit: 'furlong' } }),
    operations: reply(200, {
      operations: [{ version: 3, id: 'x', operation: { op: 'nope' } }],
      more: false,
    }),
    document: reply(200, { generation: 'gen-1', version: 4, document: { unit: 'furlong' } }),
    track: reply(200, { track: [{ lat: 'x' }] }),
  };
  const read = async (server: string, version: string) => {
    const from = (answer: () => Response) => setup(answer, () => health(server), version).client;
    return [
      await from(unknown.recheck).send(entry, 'gen-1', SEEN),
      await from(unknown.operations).operations('gen-1', { version: 2 }),
      await from(unknown.document).document(),
      await from(unknown.track).track('r1'),
    ];
  };

  it.each([
    ['0.3.0', '0.2.0'],
    ['0.10.0', '0.9.0'],
    ['1.0.0', '0.2.0'],
  ])('asks for an update of the app when the server is newer: %s for %s', async (server, app) => {
    expect(await read(server, app)).toEqual(Array(4).fill({ status: 'updateApp' }));
  });

  it.each([
    ['0.2.0', '0.2.0'],
    ['0.2.0', '0.3.0'],
    ['0.2.0', '0.10.0'],
  ])('is broken when the server is not newer: %s for %s', async (server, app) => {
    expect(await read(server, app)).toEqual(Array(4).fill({ status: 'invalid' }));
  });

  it('reads the version again, as the server may have been updated since', async () => {
    let server = '0.2.0';
    const { client } = setup(unknown.document, () => health(server));
    expect(await client.document()).toEqual({ status: 'invalid' });
    server = '0.3.0';
    expect(await client.document()).toEqual({ status: 'updateApp' });
  });

  it('goes by the version it knows when the server cannot be asked again', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const answers = [() => health('0.3.0'), reply(502, {})];
    const { client } = setup(unknown.document, () => (answers.shift() ?? reply(502, {}))());
    expect(await client.document()).toEqual({ status: 'updateApp' });
    warn.mockRestore();
  });

  it('asks for an update of the app when the server says so', async () => {
    const { client } = setup(reply(426, { status: 'updateApp' }));
    expect(await client.document()).toEqual({ status: 'updateApp' });
    expect(await client.track('r1')).toEqual({ status: 'updateApp' });
  });
});

describe('status, upload, clear', () => {
  it('returns the status with the account', async () => {
    const body = { account: 'Ana', minimumClient: '0.1.0', generation: 'g', version: 2 };
    const { client } = setup(reply(200, { server: '0.1.0', engine: '1', ...body }));
    expect(await client.status()).toEqual(body);
  });

  it('shares the failure statuses with send', async () => {
    expect(await setup(reply(426, { status: 'updateApp' })).client.status()).toEqual({
      status: 'updateApp',
    });
  });

  it('uploads the document with tracks as an object', async () => {
    const { client, seen } = setup(reply(201, { generation: 'g', version: 0 }));
    expect(await client.upload(emptyDocument, new Map())).toEqual({ generation: 'g' });
    expect(bodyOf(seen)).toEqual({
      document: JSON.parse(JSON.stringify(emptyDocument)),
      tracks: {},
    });
  });

  it('says notEmpty when the server has a document', async () => {
    const { client } = setup(reply(409, { status: 'notEmpty' }));
    expect(await client.upload(emptyDocument, new Map())).toEqual({ status: 'notEmpty' });
  });

  it('clears with the confirmation field', async () => {
    const { client, seen } = setup(() => new Response(null, { status: 204 }));
    expect(await client.clear()).toBe('cleared');
    expect(first(seen).init.method).toBe('DELETE');
    expect(bodyOf(seen)).toEqual({ confirm: 'delete' });
  });
});

describe('token', () => {
  it('posts the form and returns the key', async () => {
    const { client, seen } = setup(reply(200, { access_token: 'k', token_type: 'Bearer' }));
    expect(await client.token('code-1', 'verifier-1')).toBe('k');
    expect(first(seen).url).toBe('https://run.example.com/api/token');
    expect(Object.fromEntries(new URLSearchParams(first(seen).init.body as string))).toEqual({
      grant_type: 'authorization_code',
      code: 'code-1',
      code_verifier: 'verifier-1',
      client_id: 'openrun-app',
      redirect_uri: 'openrun://connected',
    });
  });

  it('says refused for invalid_grant', async () => {
    const { client } = setup(reply(400, { error: 'invalid_grant' }));
    expect(await client.token('c', 'v')).toBe('refused');
  });

  it('says offline when fetch rejects, and logs the error name', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(await setup(new TypeError('x')).client.token('c', 'v')).toBe('offline');
    expect(warn).toHaveBeenCalledWith(expect.any(String), 'TypeError');
    warn.mockRestore();
  });

  it('says refused for an answer that is not JSON, and logs the error name', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { client } = setup(() => new Response('<html>', { status: 200 }));
    expect(await client.token('c', 'v')).toBe('refused');
    expect(warn).toHaveBeenCalledWith(expect.any(String), 'SyntaxError');
    warn.mockRestore();
  });
});

describe('a server too old for this format', () => {
  it.each(['0.1.0', '0.1.12', undefined])('is refused on every route: %s', async (server) => {
    const { client, seen } = setup(reply(200, {}), () => health(server ?? 'none'));
    const refused = { status: 'updateServer' };
    expect(await client.status()).toEqual(refused);
    expect(await client.send(entry, 'gen-1', SEEN)).toEqual(refused);
    expect(await client.operations('gen-1', { version: 0 })).toEqual(refused);
    expect(await client.document()).toEqual(refused);
    expect(await client.track('r1')).toEqual(refused);
    expect(await client.upload(emptyDocument, new Map())).toEqual(refused);
    expect(await client.clear()).toBe('updateServer');
    expect(new Set(seen.map((s) => s.url))).toEqual(new Set(['https://run.example.com/health']));
  });

  it.each(['0.2.0', '0.10.0', '1.0.0', '0.3.0-beta.1'])(
    '%s is new enough, and is asked once',
    async (server) => {
      const { client, seen } = setup(reply(404, { status: 'empty' }), () => health(server));
      expect(await client.document()).toEqual({ status: 'empty' });
      expect(await client.document()).toEqual({ status: 'empty' });
      expect(seen.map((s) => new URL(s.url).pathname)).toEqual([
        '/health',
        '/api/document',
        '/api/document',
      ]);
    },
  );

  it('is named in the log by its version, and only by a version', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const loggedFor = async (server: unknown) => {
      warn.mockClear();
      await setup(reply(200, {}), reply(200, { app: 'openrun', server })).client.document();
      return warn.mock.calls;
    };
    expect(await loggedFor('0.1.12')).toEqual([['The server is too old: 0.1.12']]);
    expect(await loggedFor('0.1.0 secret')).toEqual([['The server is too old: 0.1.0']]);
    for (const server of ['secret', { a: 1 }, undefined]) {
      expect(await loggedFor(server)).toEqual([['The server is too old: unknown version']]);
    }
    warn.mockRestore();
  });

  it('is asked again until it has been updated', async () => {
    let server = '0.1.0';
    const { client } = setup(reply(404, { status: 'empty' }), () => health(server));
    expect(await client.document()).toEqual({ status: 'updateServer' });
    server = '0.2.0';
    expect(await client.document()).toEqual({ status: 'empty' });
  });

  it.each([
    ['a gateway error', reply(502, {})],
    ['another page', () => new Response('<html>')],
  ])('is not concluded from %s, which reads as offline', async (_, answer) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { client, seen } = setup(reply(200, {}), answer);
    expect(await client.document()).toEqual({ status: 'offline' });
    expect(seen).toHaveLength(1);
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/HTTP (502|200)/));
    warn.mockRestore();
  });
});

describe('probe', () => {
  const probing = (answer: () => Response) => setup(answer, answer).client;

  it('says openrun only for app: openrun', async () => {
    const ok = probing(reply(200, { status: 'ok', app: 'openrun', server: '0.1.0' }));
    const other = probing(reply(200, { status: 'ok' }));
    expect(await ok.probe('https://run.example.com')).toBe('openrun');
    expect(await other.probe('https://run.example.com')).toBe('other');
  });

  it('says offline for a 5xx answer', async () => {
    const client = probing(reply(502, { app: 'openrun' }));
    expect(await client.probe('https://run.example.com')).toBe('offline');
  });

  it('says offline when fetch rejects, and logs the error name', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(await setup(new TypeError('x')).client.probe('https://x.example.com')).toBe('offline');
    expect(warn).toHaveBeenCalledWith(expect.any(String), 'TypeError');
    warn.mockRestore();
  });

  it('says other for an answer that is not JSON, and logs the error name', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const client = probing(() => new Response('<html>', { status: 200 }));
    expect(await client.probe('https://x.example.com')).toBe('other');
    expect(warn).toHaveBeenCalledWith(expect.any(String), 'SyntaxError');
    warn.mockRestore();
  });
});

describe('a request without an answer', () => {
  const HEALTH = 'https://run.example.com/health';
  const STATUS = 'https://run.example.com/api/status';
  const blocked = () => Promise.reject(new TypeError('blocked'));
  const answer = (code: number, body: unknown) => () => Promise.resolve(reply(code, body)());
  const healthy = answer(200, { status: 'ok', app: 'openrun', server: '0.2.0' });
  // As fetch does: without a signal that has fired, it goes on waiting
  const late = (init: RequestInit) =>
    init.signal?.aborted
      ? Promise.reject(init.signal.reason as Error)
      : new Promise<Response>(() => undefined);

  type Answer = (init: RequestInit) => Promise<Response>;
  // The version check before the request gets its answer; `then` is what the checks after it get
  const once = (then: Answer) => vi.fn<Answer>(then).mockImplementationOnce(healthy);

  function failing(checks: { health: Answer; status: Answer }) {
    const seen: Seen[] = [];
    const client = createClient({
      address: 'https://run.example.com',
      key: () => Promise.resolve('secret-key'),
      fetch: ((url: string, init: RequestInit) => {
        seen.push({ url, init });
        if (url === HEALTH) return checks.health(init);
        if (url === STATUS) return checks.status(init);
        return blocked();
      }) as unknown as typeof fetch,
      version: '0.1.0',
      waiting: () => [],
    });
    return { client, seen };
  }

  let warn: MockInstance<typeof console.warn>;
  beforeEach(() => {
    warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('says updateServer when Plan Says Run is there but refuses the app’s headers', async () => {
    const { client, seen } = failing({ health: healthy, status: blocked });
    expect(await client.send(entry, 'gen-1', SEEN)).toEqual({ status: 'updateServer' });
    // The change itself is sent once
    expect(seen.map((s) => s.url)).toEqual([
      HEALTH,
      'https://run.example.com/api/operations',
      HEALTH,
      STATUS,
      HEALTH,
    ]);
    const [, sent, health, status] = seen.map(
      (s) => (s.init.headers ?? {}) as Record<string, string>,
    );
    expect(health).toEqual({});
    const names = Object.keys(sent ?? {}).filter((n) => n !== 'Content-Type');
    expect(Object.keys(status ?? {})).toEqual(names);
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/secret-key|blocked|run\.example/);
  });

  it('says offline when the connection is lost between the checks', async () => {
    const health = once(blocked).mockImplementationOnce(healthy);
    const { client } = failing({ health, status: blocked });
    expect(await client.send(entry, 'gen-1', SEEN)).toEqual({ status: 'offline' });
  });

  it('says updateServer on every route', async () => {
    const { client } = failing({ health: healthy, status: blocked });
    const refused = { status: 'updateServer' };
    expect(await client.status()).toEqual(refused);
    expect(await client.operations('gen-1', { version: 0 })).toEqual(refused);
    expect(await client.document()).toEqual(refused);
    expect(await client.track('r1')).toEqual(refused);
    expect(await client.upload(emptyDocument, new Map())).toEqual(refused);
    expect(await client.clear()).toBe('updateServer');
  });

  it.each([200, 401, 426, 502])(
    'says offline when the status check gets a %i: the connection dropped for a moment',
    async (code) => {
      const { client } = failing({ health: healthy, status: answer(code, {}) });
      expect(await client.send(entry, 'gen-1', SEEN)).toEqual({ status: 'offline' });
    },
  );

  it.each([
    ['no answer', blocked],
    ['another app', answer(200, { status: 'ok' })],
    ['a gateway error', answer(502, {})],
  ])('says offline when the health check gets %s, without a second check', async (_, health) => {
    const { client, seen } = failing({ health: once(health), status: blocked });
    expect(await client.send(entry, 'gen-1', SEEN)).toEqual({ status: 'offline' });
    expect(seen.map((s) => s.url)).not.toContain(STATUS);
  });

  it.each([
    ['health', { health: once(late), status: blocked }],
    ['status', { health: healthy, status: late }],
  ])('says offline when the %s check takes longer than 5 seconds', async (_, checks) => {
    const timeout = vi
      .spyOn(AbortSignal, 'timeout')
      .mockImplementation(() => AbortSignal.abort(new DOMException('slow', 'TimeoutError')));
    const { client } = failing(checks);
    expect(await client.send(entry, 'gen-1', SEEN)).toEqual({ status: 'offline' });
    expect(timeout).toHaveBeenCalledWith(5000);
  });
});

describe('checkAddress', () => {
  it('accepts https and http://localhost:8080 as origins', () => {
    expect(checkAddress('https://run.example.com/')).toBe('https://run.example.com');
    expect(checkAddress('http://localhost:8080')).toBe('http://localhost:8080');
  });

  it.each(['http://example.com', 'ftp://example.com', 'https://example.com/path', 'nonsense'])(
    'refuses %s',
    (text) => {
      expect(checkAddress(text)).toBeUndefined();
    },
  );
});

describe('the language of the runner', () => {
  const KNOWN = ['authorization', 'content-type', 'openrun-client-version', 'openrun-time-zone'];
  const APPLIED = {
    status: 'applied',
    generation: 'gen-1',
    version: 3,
    fingerprint: 'fp',
    outcome: { kind: 'none' },
  };
  const LOG = { operations: [], more: false };

  // A server of the version, which answers as each route does. Before 0.3.0 the browser's preflight
  // refuses a header it doesn't know, and the request never reaches it
  function serving(version: string) {
    const server = { version, offline: false, missedHealth: 0, language: 'hu-HU' };
    const reached: { path: string; language: string | undefined }[] = [];
    const refused: string[] = [];
    const client = createClient({
      address: 'https://run.example.com',
      key: () => Promise.resolve('secret-key'),
      version: '0.2.0',
      language: () => server.language,
      fetch: ((url: string, init: RequestInit) => {
        if (server.offline) return Promise.reject(new TypeError('offline'));
        const { pathname } = new URL(url);
        if (pathname === '/health') {
          if (server.missedHealth-- > 0) return Promise.reject(new TypeError('missed'));
          return Promise.resolve(health(server.version));
        }
        const headers = (init.headers ?? {}) as Record<string, string>;
        const allowed = server.version.startsWith('0.3') ? [...KNOWN, 'openrun-language'] : KNOWN;
        if (Object.keys(headers).some((h) => !allowed.includes(h.toLowerCase()))) {
          refused.push(pathname);
          return Promise.reject(new TypeError('Failed to fetch'));
        }
        reached.push({ path: pathname, language: headers['OpenRun-Language'] });
        if (init.method === 'DELETE') return Promise.resolve(new Response(null, { status: 204 }));
        const body = pathname !== '/api/operations' ? {} : init.method === 'POST' ? APPLIED : LOG;
        return Promise.resolve(new Response(JSON.stringify(body)));
      }) as unknown as typeof fetch,
    });
    return { client, server, reached, refused };
  }

  beforeEach(() => void vi.spyOn(console, 'warn').mockImplementation(() => undefined));
  afterEach(() => void vi.restoreAllMocks());

  it('goes with every request to a server that knows it, as it is then', async () => {
    const { client, server, reached } = serving('0.3.0');
    await client.operations('gen-1', { version: 0 });
    server.language = 'en-DE';
    await client.send(entry, 'gen-1', SEEN);
    expect(reached).toEqual([
      { path: '/api/operations', language: 'hu-HU' },
      { path: '/api/operations', language: 'en-DE' },
    ]);
  });

  it('is never sent to a server that would refuse it, so every route works', async () => {
    const { client, reached, refused } = serving('0.2.0');
    expect(await client.operations('gen-1', { version: 0 })).toEqual(LOG);
    expect(await client.operations('gen-1', { version: 0 })).toEqual(LOG);
    expect(await client.send(entry, 'gen-1', SEEN)).toEqual(APPLIED);
    expect(await client.clear()).toBe('cleared');
    await client.status();
    await client.document();
    await client.track('r1');
    await client.upload(emptyDocument, new Map());
    expect(refused).toEqual([]);
    expect(reached).toHaveLength(8);
    expect(reached.every((r) => r.language === undefined)).toBe(true);
  });

  it('is sent from the next catch-up on when the server is updated while the app runs', async () => {
    const { client, server, reached } = serving('0.2.0');
    await client.operations('gen-1', { version: 0 });
    server.version = '0.3.0';
    expect(await client.operations('gen-1', { version: 0 })).toEqual(LOG);
    await client.send(entry, 'gen-1', SEEN);
    expect(reached.map((r) => r.language)).toEqual([undefined, 'hu-HU', 'hu-HU']);
  });

  it('is left out when an older server is put back while the app runs', async () => {
    const { client, server, reached, refused } = serving('0.3.0');
    await client.operations('gen-1', { version: 0 });
    server.version = '0.2.0';
    expect(await client.send(entry, 'gen-1', SEEN)).toEqual(APPLIED);
    expect(await client.send(entry, 'gen-1', SEEN)).toEqual(APPLIED);
    expect(refused).toEqual(['/api/operations']);
    expect(reached.map((r) => r.language)).toEqual(['hu-HU', undefined, undefined]);
  });

  it('reads as offline, not as a server to update, when that server misses one check', async () => {
    const { client, server } = serving('0.3.0');
    await client.operations('gen-1', { version: 0 });
    server.version = '0.2.0';
    server.missedHealth = 1;
    expect(await client.send(entry, 'gen-1', SEEN)).toEqual({ status: 'offline' });
    expect(await client.send(entry, 'gen-1', SEEN)).toEqual(APPLIED);
  });

  it('puts no training on a server that is too old and was put back', async () => {
    const { client, server, reached } = serving('0.3.0');
    await client.operations('gen-1', { version: 0 });
    server.version = '0.1.0';
    expect(await client.send(entry, 'gen-1', SEEN)).toEqual({ status: 'updateServer' });
    expect(reached).toHaveLength(1);
  });

  it('changes nothing about a lost connection, before or after the server is known', async () => {
    const { client, server } = serving('0.2.0');
    await client.operations('gen-1', { version: 0 });
    for (const version of ['0.2.0', '0.3.0']) {
      server.version = version;
      server.offline = false;
      expect(await client.operations('gen-1', { version: 0 })).toEqual(LOG);
      server.offline = true;
      expect(await client.operations('gen-1', { version: 0 })).toEqual({ status: 'offline' });
      expect(await client.send(entry, 'gen-1', SEEN)).toEqual({ status: 'offline' });
    }
  });
});
