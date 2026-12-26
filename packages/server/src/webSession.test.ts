import type { TrackPoint } from '@plansays/engine';
import {
  applyOperation,
  emptyDocument,
  makeOperation,
  type OperationBody,
} from '@plansays/training';
import { PasswordHasher } from './passwords.js';
import { hashSecret } from './secrets.js';
import {
  connectDevice,
  count,
  fastDerive,
  setUpAdmin,
  signUpRunner,
  startTestServer,
  type TestServer,
} from './test-helpers.js';

const TODAY = '2026-12-09';
const AT = '2026-12-09T10:00:00.000Z';
const ADA = { name: 'Ada', password: 'ada password 1' };
const BO = { name: 'Bo', password: 'bo password 12' };
const DAY_MS = 86_400_000;
const UNAUTHORIZED = { status: 401, body: { status: 'unauthorized' } };
const FORBIDDEN = { status: 403, body: { status: 'forbidden' } };

let server: TestServer;
let ada: string;
let bo: string;

beforeEach(async () => {
  server = await startTestServer({
    now: new Date(AT),
    hasher: new PasswordHasher({ derive: fastDerive }),
  });
  const admin = await setUpAdmin(server);
  ada = (await signUpRunner(server, admin, ADA)).cookie ?? '';
  bo = (await signUpRunner(server, admin, BO)).cookie ?? '';
});

afterEach(async () => {
  await server.close();
});

interface Answer {
  status: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- answers are checked by the tests
  body: any;
}

/** A request as the web view sends it; a header set to undefined is left out. */
async function call(
  session: string | undefined,
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string | undefined> = {},
): Promise<Answer> {
  const all: Record<string, string | undefined> = {
    'PlanSays-Client-Version': '0.6.0',
    Cookie: session && `plansays_session=${session}`,
    Origin: method === 'GET' ? undefined : server.url,
    'Content-Type': body === undefined ? undefined : 'application/json',
    ...headers,
  };
  const res = await fetch(server.url + path, {
    method,
    headers: Object.entries(all).filter((h): h is [string, string] => h[1] !== undefined),
    ...(body !== undefined && {
      body: body instanceof ReadableStream ? body : JSON.stringify(body),
    }),
    ...(body instanceof ReadableStream && { duplex: 'half' }),
  } as RequestInit);
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

const make = (body: OperationBody) => makeOperation(body, { today: TODAY, at: AT }, []);
const setHr = (maxHr: number) => make({ op: 'setHr', args: { setting: { maxHr } } });

const TRACK: TrackPoint[] = [
  { t: 0, d: 0, hr: 150 },
  { t: 5, d: 14.5, hr: 150 },
];

const recordRun = make({
  op: 'recordRuns',
  args: {
    records: [
      {
        id: 'r1',
        source: { bundleId: 'com.apple.health' },
        start: '2026-12-08T07:00:00.000Z',
        end: '2026-12-08T07:30:00.000Z',
        date: '2026-12-08',
        location: 'outdoor',
        distanceM: 5000,
        movingS: 1500,
        elapsedS: 1600,
        track: TRACK,
      },
    ],
  },
});

const upload = () => ({
  document: applyOperation(emptyDocument, recordRun).doc,
  tracks: { r1: TRACK },
});

const changes: [string, string, unknown][] = [
  ['POST', '/api/operations', { id: 'x', base: 0, operation: setHr(190) }],
  ['POST', '/api/document', upload()],
  ['DELETE', '/api/document', { confirm: 'delete' }],
];

const reads = [
  '/api/status',
  '/api/document',
  '/api/tracks/r1',
  '/api/operations?generation=g&after=0',
];

const writes = () => ['documents', 'operations', 'tracks'].map((t) => count(server.db, t));
const endSession = () =>
  server.db.prepare('DELETE FROM sessions WHERE secret_hash = ?').run(hashSecret(ada));
const disable = () =>
  server.db.prepare("UPDATE accounts SET disabled = 1 WHERE name = 'Ada'").run();
const remove = () => server.db.prepare("DELETE FROM accounts WHERE name = 'Ada'").run();
const expire = () => server.clock.set(new Date(server.clock.now().getTime() + 14 * DAY_MS));

describe('a signed-in browser on the sync API', () => {
  it('uploads, reads, changes and deletes its own training', async () => {
    expect((await call(ada, 'GET', '/api/status')).body.account).toBe('Ada');
    const { status, body } = await call(ada, 'POST', '/api/document', upload());
    expect(status).toBe(201);
    const sent = await call(ada, 'POST', '/api/operations', {
      id: 'web-1',
      generation: body.generation,
      base: 0,
      operation: setHr(190),
    });
    expect(sent.body).toMatchObject({ status: 'applied', version: 1 });
    expect((await call(ada, 'GET', '/api/document')).body.document.hr).toEqual({ maxHr: 190 });
    expect((await call(ada, 'GET', '/api/tracks/r1')).body).toEqual({ track: TRACK });
    expect((await call(ada, 'HEAD', '/api/status', undefined, { Origin: undefined })).status).toBe(
      200,
    );
    expect((await call(ada, 'DELETE', '/api/document', { confirm: 'delete' })).status).toBe(204);
    expect(writes()).toEqual([0, 0, 0]);
  });

  it('logs its change with no device, and the runner’s phone catches up on it', async () => {
    const key = await connectDevice(server, { ...ADA, deviceName: 'iPhone' });
    const phone = { Authorization: `Bearer ${key}`, Origin: undefined };
    const first = await call(undefined, 'POST', '/api/operations', changes[0]?.[2], phone);
    const { generation } = first.body;
    await call(ada, 'POST', '/api/operations', {
      id: 'web-1',
      generation,
      base: 1,
      operation: setHr(185),
    });
    expect(
      server.db.prepare('SELECT op_id, device_id FROM operations ORDER BY version').all(),
    ).toEqual([
      { op_id: 'x', device_id: expect.any(Number) },
      { op_id: 'web-1', device_id: null },
    ]);
    const log = await call(
      undefined,
      'GET',
      `/api/operations?generation=${generation}&after=1`,
      undefined,
      phone,
    );
    expect(log.body.operations).toMatchObject([{ version: 2, id: 'web-1' }]);
  });

  it('gets the first answer again for a resent change', async () => {
    const first = await call(ada, ...(changes[0] as (typeof changes)[number]));
    expect(first.status).toBe(200);
    expect(await call(ada, ...(changes[0] as (typeof changes)[number]))).toEqual(first);
    expect(count(server.db, 'operations')).toBe(1);
  });

  it.each([
    ['no', undefined],
    ['another site’s', 'https://evil.example'],
    ['a "null"', 'null'],
    ['the iPhone app’s', 'capacitor://localhost'],
  ])('changes nothing with %s Origin', async (_, origin) => {
    for (const [method, path, body] of changes) {
      expect(await call(ada, method, path, body, { Origin: origin })).toEqual(FORBIDDEN);
    }
    expect(writes()).toEqual([0, 0, 0]);

    await call(ada, 'POST', '/api/document', upload());
    const before = writes();
    expect(
      await call(ada, 'DELETE', '/api/document', { confirm: 'delete' }, { Origin: origin }),
    ).toEqual(FORBIDDEN);
    expect(writes()).toEqual(before);
  });

  it('is asked to update when it names no version or an old one', async () => {
    for (const version of [undefined, '0.1.0']) {
      const headers = { 'PlanSays-Client-Version': version };
      expect((await call(ada, 'GET', '/api/status', undefined, headers)).status).toBe(426);
      for (const [method, path, body] of changes) {
        expect((await call(ada, method, path, body, headers)).status).toBe(426);
      }
    }
    expect(writes()).toEqual([0, 0, 0]);
  });

  it('never reaches another account’s training', async () => {
    const { generation } = (await call(ada, 'POST', '/api/document', upload())).body;
    expect((await call(bo, 'GET', '/api/document?account=2')).status).toBe(404);
    expect((await call(bo, 'GET', '/api/tracks/r1')).status).toBe(404);
    const download = { status: 409, body: { status: 'download' } };
    expect(await call(bo, 'GET', `/api/operations?generation=${generation}&after=0`)).toEqual(
      download,
    );
    expect(
      await call(bo, 'POST', '/api/operations', {
        id: 'b1',
        generation,
        base: 0,
        operation: setHr(150),
      }),
    ).toEqual(download);
    expect((await call(bo, 'DELETE', '/api/document', { confirm: 'delete' })).status).toBe(204);
    expect((await call(ada, 'GET', '/api/document')).body).toMatchObject({
      generation,
      version: 0,
    });
  });

  it('gets no CORS headers for another site', async () => {
    const res = await fetch(`${server.url}/api/status`, {
      headers: {
        Cookie: `plansays_session=${ada}`,
        Origin: 'https://evil.example',
        'PlanSays-Client-Version': '0.6.0',
      },
    });
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
    expect(res.headers.get('access-control-allow-credentials')).toBeNull();
  });
});

describe('a session that is not live', () => {
  it.each([
    ['of a made-up secret', () => (ada = 'x'.repeat(43))],
    ['that was ended', endSession],
    ['past its 14 days', expire],
    ['of a disabled account', disable],
    ['of a deleted account', remove],
  ])('%s is refused on every route', async (_, stop) => {
    stop();
    for (const path of reads) expect(await call(ada, 'GET', path)).toEqual(UNAUTHORIZED);
    for (const change of changes) expect(await call(ada, ...change)).toEqual(UNAUTHORIZED);
    expect(writes()).toEqual([0, 0, 0]);
  });

  /** Sends the body only after the server has read the session and `between` has run. */
  async function callAround(
    [method, path, body]: (typeof changes)[number],
    between: () => void,
  ): Promise<Answer> {
    const at = new Date(server.clock.now().getTime() + 1000);
    server.clock.set(at);
    const text = new TextEncoder().encode(JSON.stringify(body));
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        controller.enqueue(text.subarray(0, 1));
        await gate;
        controller.enqueue(text.subarray(1));
        controller.close();
      },
    });
    const answer = call(ada, method, path, stream, { 'Content-Type': 'application/json' });
    await vi.waitFor(() =>
      expect(
        server.db
          .prepare('SELECT last_seen_at FROM sessions WHERE secret_hash = ?')
          .get(hashSecret(ada)),
      ).toEqual({ last_seen_at: at.toISOString() }),
    );
    between();
    release();
    return answer;
  }

  describe.each([
    ['ended', endSession],
    ['expired', expire],
    ['disabled', disable],
    ['deleted', remove],
  ])('once its body arrives (%s)', (_, stop) => {
    it.each(changes.slice(0, 2))('refuses %s %s and stores nothing', async (...change) => {
      expect(await callAround(change, stop)).toEqual(UNAUTHORIZED);
      expect(writes()).toEqual([0, 0, 0]);
    });
  });

  it('refuses a delete whose session ended while its body arrived', async () => {
    await call(ada, 'POST', '/api/document', upload());
    const before = writes();
    expect(await callAround(changes[2] as (typeof changes)[number], endSession)).toEqual(
      UNAUTHORIZED,
    );
    expect(writes()).toEqual(before);
  });
});

describe('a request with both a key and a cookie', () => {
  it.each(['Bearer wrong', `Bearer ${'x'.repeat(43)}`, 'Bearer', 'bearer wrong'])(
    'is refused with the bad key "%s", whatever the cookie',
    async (Authorization) => {
      expect(await call(ada, 'GET', '/api/status', undefined, { Authorization })).toEqual(
        UNAUTHORIZED,
      );
      for (const [method, path, body] of changes) {
        expect(await call(ada, method, path, body, { Authorization })).toEqual(UNAUTHORIZED);
      }
      expect(writes()).toEqual([0, 0, 0]);
    },
  );

  it('is the session’s when a proxy asks for a password of its own', async () => {
    const answer = await call(ada, 'GET', '/api/status', undefined, {
      Authorization: 'Basic YTpi',
    });
    expect(answer.status).toBe(200);
  });

  it('is the key’s account, and needs no Origin', async () => {
    const key = await connectDevice(server, { ...BO, deviceName: 'iPhone' });
    const headers = { Authorization: `Bearer ${key}`, Origin: undefined };
    expect((await call(ada, 'GET', '/api/status', undefined, headers)).body.account).toBe('Bo');
    expect((await call(ada, 'POST', '/api/document', upload(), headers)).status).toBe(201);
    expect((await call(ada, 'GET', '/api/document')).status).toBe(404);
  });
});

describe('an account with an empty document, as the web view makes one', () => {
  const empty = { document: emptyDocument, tracks: {} };

  it('takes the training of a phone that uploads it afterwards', async () => {
    const first = await call(ada, 'POST', '/api/document', empty);
    const second = await call(ada, 'POST', '/api/document', upload());
    expect(second.status).toBe(201);
    expect(second.body).not.toEqual(first.body);
    expect((await call(ada, 'POST', '/api/document', upload())).status).toBe(409);
  });

  it('keeps it when another page makes an empty one too', async () => {
    await call(ada, 'POST', '/api/document', empty);
    expect((await call(ada, 'POST', '/api/document', empty)).status).toBe(409);
  });
});
