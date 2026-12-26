import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import * as engine from '@plansays/engine';
import { ENGINE_VERSION } from '@plansays/engine';
import type { IsoDate, PlanRequest, RunRecord, RunSession, TrackPoint } from '@plansays/engine';
import * as training from '@plansays/training';
import {
  applyOperation,
  emptyDocument,
  fingerprint,
  SYNC_VERSION,
  makeOperation,
  type Operation,
  type OperationBody,
  type TrainingDocument,
} from '@plansays/training';
import { MAX_BODY_BYTES, MAX_UPLOAD_BYTES } from './http.js';
import { PasswordHasher } from './passwords.js';
import { hashSecret } from './secrets.js';
import { createDevice } from './devices.js';
import {
  connectAssistant,
  connectDevice,
  count,
  setUpAdmin,
  signUpRunner,
  startTestServer,
  type TestServer,
} from './test-helpers.js';

// The engine version this server has; undefined for the real one
const serverEngine = vi.hoisted((): { version?: string } => ({}));
vi.mock('@plansays/engine', async (original) => {
  const actual = await original<typeof engine>();
  return {
    ...actual,
    get ENGINE_VERSION() {
      return serverEngine.version ?? actual.ENGINE_VERSION;
    },
  };
});

// Passes through to the real engine; one test makes it return a document that does not check
vi.mock('@plansays/training', async (original) => {
  const actual = await original<typeof training>();
  return { ...actual, applyOperation: vi.fn(actual.applyOperation) };
});

const TODAY: IsoDate = '2026-12-09';
const AT = '2026-12-09T10:00:00.000Z';
const ADA = { name: 'Ada', password: 'ada password 1' };
const BO = { name: 'Bo', password: 'bo password 12' };
const REQUEST = JSON.parse(
  readFileSync(new URL('../../engine/fixtures/benchmark.json', import.meta.url), 'utf8'),
) as PlanRequest;

// The password hash is not what these tests are about
const fastHasher = new PasswordHasher({
  derive: (password, salt, keyBytes) =>
    Promise.resolve(
      createHash('sha256').update(password).update(salt).digest().subarray(0, keyBytes),
    ),
});

let server: TestServer;
let ada: string;
let ada2: string;
let bo: string;

beforeEach(async () => {
  server = await startTestServer({ now: new Date(AT), hasher: fastHasher });
  const admin = await setUpAdmin(server);
  await signUpRunner(server, admin, ADA);
  await signUpRunner(server, admin, BO);
  ada = await connectDevice(server, { ...ADA, deviceName: 'iPhone' });
  ada2 = await connectDevice(server, { ...ADA, deviceName: 'iPad' });
  bo = await connectDevice(server, { ...BO, deviceName: 'iPhone' });
});

afterEach(async () => {
  delete serverEngine.version;
  await server.close();
});

interface Answer {
  status: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- answers are checked by the tests
  body: any;
}

async function call(
  method: string,
  path: string,
  key: string | undefined,
  body?: unknown,
  headers: Record<string, string> = { 'PlanSays-Client-Version': '0.6.0' },
): Promise<Answer> {
  const res = await fetch(server.url + path, {
    method,
    headers: {
      ...(key && { Authorization: `Bearer ${key}` }),
      ...(body !== undefined && { 'Content-Type': 'application/json' }),
      ...headers,
    },
    ...(body !== undefined && { body: typeof body === 'string' ? body : JSON.stringify(body) }),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

const make = (body: OperationBody): Operation => makeOperation(body, { today: TODAY, at: AT }, []);

let sent = 0;
interface Send {
  id?: string;
  generation?: string;
  base: number;
  operation: unknown;
  expect?: string;
  after?: number;
  last?: string;
}
const send = (key: string, s: Send) =>
  call('POST', '/api/operations', key, { id: s.id ?? `op-${++sent}`, ...s });

async function current(key: string): Promise<{
  generation: string;
  version: number;
  document: TrainingDocument;
}> {
  const res = await call('GET', '/api/document', key);
  expect(res.status).toBe(200);
  return res.body;
}

/** Sends an operation on the account's current version, with the expect a preview gives. */
async function sendNow(key: string, op: Operation): Promise<Answer> {
  const status = (await call('GET', '/api/status', key)).body;
  if (status.version === undefined) {
    return send(key, { base: 0, operation: op, expect: previewOf(emptyDocument, op) });
  }
  const { generation, version, document } = await current(key);
  return send(key, { generation, base: version, operation: op, expect: previewOf(document, op) });
}

const previewOf = (doc: TrainingDocument, op: Operation) =>
  fingerprint(applyOperation(doc, op).doc);

const startPlan = make({ op: 'startPlan', args: { request: REQUEST, id: 'p1', unit: 'km' } });
const setHr = (maxHr: number) => make({ op: 'setHr', args: { setting: { maxHr } } });

function track(points: number, hr = 150): TrackPoint[] {
  return Array.from({ length: points }, (_, i) => ({ t: i * 5, d: i * 14.5, hr }));
}

function runRecord(id: string, points = 2): RunRecord {
  return {
    id,
    source: { bundleId: 'com.apple.health' },
    start: '2026-12-08T07:00:00.000Z',
    end: '2026-12-08T07:30:00.000Z',
    date: '2026-12-08',
    location: 'outdoor',
    distanceM: 5000,
    movingS: 1500,
    elapsedS: 1600,
    track: track(points),
  };
}

const uploadDoc = (): {
  document: TrainingDocument;
  tracks: Record<string, readonly TrackPoint[]>;
} => {
  const record = runRecord('r1');
  const document = applyOperation(
    emptyDocument,
    make({ op: 'recordRuns', args: { records: [record] } }),
  ).doc;
  return { document, tracks: { r1: record.track } };
};

describe('the document', () => {
  it('is empty at first, takes one upload, and is replaced after a delete', async () => {
    expect(await call('GET', '/api/document', ada)).toEqual({
      status: 404,
      body: { status: 'empty' },
    });
    const status = await call('GET', '/api/status', ada);
    expect(status).toEqual({
      status: 200,
      body: { server: '0.6.0', engine: ENGINE_VERSION, minimumClient: '0.6.0', account: 'Ada' },
    });

    const upload = uploadDoc();
    const first = await call('POST', '/api/document', ada, upload);
    expect(first.status).toBe(201);
    expect(first.body).toEqual({ generation: expect.any(String), version: 0 });
    expect(await current(ada)).toEqual({
      generation: first.body.generation,
      version: 0,
      document: upload.document,
    });
    expect(await call('GET', '/api/tracks/r1', ada)).toEqual({
      status: 200,
      body: { track: upload.tracks['r1'] },
    });
    expect((await call('GET', '/api/status', ada)).body).toMatchObject({
      generation: first.body.generation,
      version: 0,
    });

    expect(await call('POST', '/api/document', ada2, upload)).toEqual({
      status: 409,
      body: { status: 'notEmpty' },
    });

    expect((await call('DELETE', '/api/document', ada, {})).status).toBe(400);
    expect((await call('DELETE', '/api/document', ada, { confirm: 'delete' })).status).toBe(204);
    expect((await call('GET', '/api/document', ada)).status).toBe(404);
    expect((await call('GET', '/api/tracks/r1', ada)).status).toBe(404);
    expect(count(server.db, 'tracks')).toBe(0);

    const again = await call('POST', '/api/document', ada, upload);
    expect(again.status).toBe(201);
    expect(again.body.generation).not.toBe(first.body.generation);
  });

  it('clears the log with the document', async () => {
    await sendNow(ada, setHr(190));
    expect(count(server.db, 'operations')).toBe(1);
    expect((await call('DELETE', '/api/document', ada, { confirm: 'delete' })).status).toBe(204);
    expect(count(server.db, 'operations')).toBe(0);
    expect(count(server.db, 'documents')).toBe(0);
  });

  it('refuses an upload that does not check, and tracks for runs it does not hold', async () => {
    const upload = uploadDoc();
    for (const body of [
      { document: { ...upload.document, runs: 'nope' }, tracks: {} },
      { document: upload.document, tracks: { r2: upload.tracks['r1'] } },
      {
        document: upload.document,
        tracks: {
          r1: [
            { t: 5, d: 0 },
            { t: 1, d: 0 },
          ],
        },
      },
      { document: upload.document },
      [],
    ]) {
      const res = await call('POST', '/api/document', ada, body);
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({ status: 'invalid', message: expect.any(String) });
    }
    expect(count(server.db, 'documents')).toBe(0);
    expect(count(server.db, 'tracks')).toBe(0);
  });
});

describe('an operation', () => {
  it('needs an expect for a new plan, and answers with the plan’s fingerprint', async () => {
    const missing = await send(ada, { base: 0, operation: startPlan });
    expect(missing.status).toBe(400);
    expect(missing.body.status).toBe('invalid');
    expect(count(server.db, 'documents')).toBe(0);

    const expected = previewOf(emptyDocument, startPlan);
    const res = await send(ada, { base: 0, operation: startPlan, expect: expected });
    const now = await current(ada);
    expect(res).toEqual({
      status: 200,
      body: {
        status: 'applied',
        generation: now.generation,
        version: 1,
        outcome: { kind: 'none' },
        fingerprint: expected,
      },
    });
    expect(now.version).toBe(1);
    expect(now.document).toEqual(applyOperation(emptyDocument, startPlan).doc);
  });

  it('is invalid when it does not parse', async () => {
    await sendNow(ada, setHr(190));
    const { generation } = await current(ada);
    for (const body of [
      { generation, base: 1, operation: { ...setHr(180), op: 'explode' } },
      { generation, base: -1, operation: setHr(180) },
      { generation, base: 1, operation: { ...setHr(180), today: '2026-12-11' } },
    ]) {
      const res = await send(ada, body);
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({ status: 'invalid', message: expect.any(String) });
    }
    const noId = await call('POST', '/api/operations', ada, {
      generation,
      base: 1,
      operation: setHr(180),
    });
    expect(noId.status).toBe(400);
    expect((await current(ada)).version).toBe(1);
  });

  it('asks for a download when the generation is not the account’s', async () => {
    await sendNow(ada, setHr(190));
    for (const generation of ['someone-else', undefined]) {
      const res = await send(ada, {
        ...(generation && { generation }),
        base: 1,
        operation: setHr(180),
      });
      expect(res).toEqual({ status: 409, body: { status: 'download' } });
    }
  });

  describe('made offline', () => {
    let move: (sessionId: string, toDate: IsoDate, entryId: string) => Operation;
    let runA: RunSession;
    let runB: RunSession;
    let dateA: IsoDate;
    let dateB: IsoDate;

    beforeEach(async () => {
      await sendNow(ada, startPlan);
      await sendNow(ada, setHr(190));
      await sendNow(ada, make({ op: 'recordRuns', args: { records: [runRecord('r1')] } }));
      const plan = (await current(ada)).document.chain?.current.plan;
      const week = plan?.weeks.find((w) => w.sessions.some((s) => s.date > '2026-12-14'));
      const runs = week?.sessions.filter((s): s is RunSession => s.kind === 'run') ?? [];
      const taken = new Set(week?.sessions.map((s) => s.date));
      const free = ['14', '15', '16', '17', '18', '19', '20']
        .map((d): IsoDate => `2026-12-${d}`)
        .filter((d) => !taken.has(d) && d > TODAY);
      [runA, runB] = runs as [RunSession, RunSession];
      [dateA, dateB] = free as [IsoDate, IsoDate];
      move = (sessionId, toDate, entryId) =>
        make({
          op: 'moveSession',
          args: { sessionId, toDate },
          entry: { id: entryId, note: { kind: 'easeBackIn' } },
        });
    });

    it('applies on a newer version when only other data changed', async () => {
      const seen = await current(ada);
      expect(seen.version).toBe(3);
      const opA = move(runA.id, dateA, 'eA');
      const expected = previewOf(seen.document, opA);

      expect((await sendNow(ada2, setHr(180))).body).toMatchObject({ version: 4 });

      const res = await send(ada, {
        generation: seen.generation,
        base: 3,
        operation: opA,
        expect: expected,
      });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ status: 'applied', version: 5, fingerprint: expected });
      expect((await current(ada)).document.hr).toEqual({ maxHr: 180 });
    });

    it('comes back for a re-check when the plan changed in between, and applies nothing', async () => {
      const seen = await current(ada);
      const opA = move(runA.id, dateA, 'eA');
      const expected = previewOf(seen.document, opA);

      expect((await sendNow(ada2, move(runB.id, dateB, 'eB'))).body).toMatchObject({
        status: 'applied',
        version: 4,
      });
      const between = await current(ada);

      const res = await send(ada, {
        generation: seen.generation,
        base: 3,
        operation: opA,
        expect: expected,
      });
      expect(res.status).toBe(409);
      expect(res.body).toEqual({
        status: 'recheck',
        version: 4,
        document: applyOperation(between.document, opA).doc,
      });
      expect(fingerprint(res.body.document)).not.toBe(expected);
      expect(await current(ada)).toEqual(between);
      expect(count(server.db, 'operations')).toBe(4);
    });

    it('does not check expect when the base is the current version', async () => {
      const seen = await current(ada);
      const res = await send(ada, {
        generation: seen.generation,
        base: 3,
        operation: move(runA.id, dateA, 'eA'),
        expect: 'not-the-fingerprint',
      });
      expect(res.body).toMatchObject({ status: 'applied', version: 4 });
    });

    it('is refused when the engine refuses it, with the error', async () => {
      const seen = await current(ada);
      const res = await send(ada, {
        generation: seen.generation,
        base: 3,
        operation: move('no-such-session', dateA, 'eA'),
        expect: 'x',
      });
      expect(res.status).toBe(422);
      expect(res.body).toEqual({
        status: 'refused',
        error: {
          name: 'InvalidRequestError',
          message: expect.any(String),
          problem: { code: 'session-not-in-plan' },
        },
      });
      expect(server.logs.at(-1)?.error).toBe(
        'InvalidRequestError: invalid sessionId (moveSession)',
      );
      expect((await current(ada)).version).toBe(3);
    });
  });

  it('is refused without a plan', async () => {
    const res = await send(ada, {
      base: 0,
      operation: make({ op: 'advance', args: {} }),
    });
    expect(res.status).toBe(422);
    expect(res.body.error.name).toBe('NoPlanError');
    expect(res.body.error).not.toHaveProperty('problem');
    expect(server.logs.at(-1)?.error).toBe('NoPlanError: There is no plan to change');
    expect(count(server.db, 'documents')).toBe(0);
  });

  it('asks to update the server when its engine is newer', async () => {
    for (const operation of [
      { ...setHr(190), engineVersion: '99.0.0' },
      { ...setHr(190), op: 'aKindFromTheFuture', engineVersion: '99.0.0' },
    ]) {
      const res = await send(ada, { base: 0, operation });
      expect(res).toEqual({
        status: 422,
        body: { status: 'updateServer', engine: ENGINE_VERSION },
      });
    }
    expect(count(server.db, 'documents')).toBe(0);
  });

  it('asks to update a server from before start times', async () => {
    const operation = make({
      op: 'setStartTime',
      args: { planId: 'p1', plannedId: '2026-12-14-run-1', time: '18:00' },
    });
    serverEngine.version = '0.4.0';
    expect(await send(ada, { base: 0, operation })).toEqual({
      status: 422,
      body: { status: 'updateServer', engine: '0.4.0' },
    });
  });

  it('brings a start time set on one device to another', async () => {
    await sendNow(ada, startPlan);
    const { generation, version, document } = await current(ada);
    const session = document.chain?.current.plan.weeks
      .flatMap((w) => w.sessions)
      .find((s) => s.kind === 'run' && s.date > TODAY) as RunSession;
    const operation = make({
      op: 'setStartTime',
      args: { planId: document.chain?.currentId ?? 'none', plannedId: session.id, time: '18:00' },
    });
    const res = await send(ada, { generation, base: version, operation });
    expect(res.body).toMatchObject({ status: 'applied', version: version + 1 });

    expect((await current(ada2)).document.startTimes).toEqual({ [session.id]: '18:00' });
    const news = await call(
      'GET',
      `/api/operations?generation=${generation}&after=${version}`,
      ada2,
    );
    expect(news.body.operations).toMatchObject([{ version: version + 1, operation }]);
  });
});

describe('the version the server answers', () => {
  it('is the sync version, on /health and on the status', async () => {
    const health = await call('GET', '/health', undefined);
    const status = await call('GET', '/api/status', ada);
    expect(health.body.server).toBe(SYNC_VERSION);
    expect(status.body.server).toBe(SYNC_VERSION);
  });
});

describe('the status', () => {
  it('names the account and when its training changed', async () => {
    const empty = (await call('GET', '/api/status', ada)).body;
    expect(empty.account).toBe('Ada');
    expect(empty).not.toHaveProperty('updatedAt');

    server.clock.set(new Date('2026-12-10T09:30:00Z'));
    await call('POST', '/api/document', ada, uploadDoc());
    const status = (await call('GET', '/api/status', ada)).body;
    expect(status.account).toBe('Ada');
    expect(status.updatedAt).toBe('2026-12-10T09:30:00.000Z');
  });
});

describe('an assistant', () => {
  it('an assistant access token on /api/operations is 401', async () => {
    const tokens = await connectAssistant(server, ADA);
    expect((await call('GET', '/api/operations', tokens.access_token)).status).toBe(401);
    expect((await call('GET', '/api/status', tokens.refresh_token)).status).toBe(401);
  });

  it('can’t use its device row’s key on the sync API', async () => {
    const accountId = (
      server.db.prepare("SELECT id FROM accounts WHERE name = 'Ada'").get() as { id: number }
    ).id;
    const key = server.db.transaction(() =>
      createDevice(server.db, {
        accountId,
        name: 'Claude',
        client: 'assistant',
        now: new Date(AT),
      }),
    );
    expect((await call('GET', '/api/status', key)).status).toBe(401);
  });
});

describe('a retry', () => {
  it('gets the first answer for the same operation, and idReused for another', async () => {
    const first = await send(ada, { id: 'same', base: 0, operation: setHr(190) });
    const { generation } = await current(ada);
    expect(first.body).toMatchObject({ status: 'applied', generation, version: 1 });
    await send(ada, { generation, base: 1, operation: setHr(185) });

    for (const again of [
      { id: 'same', base: 0, operation: setHr(190) },
      { id: 'same', generation, base: 2, operation: setHr(190) },
      { id: 'same', generation, base: 0, operation: setHr(190), expect: 'other' },
    ]) {
      expect(await send(ada, again)).toEqual(first);
    }
    expect(await send(ada, { id: 'same', base: 0, operation: setHr(191) })).toEqual({
      status: 409,
      body: { status: 'idReused' },
    });
    expect((await current(ada)).version).toBe(2);
    expect((await current(ada)).document.hr).toEqual({ maxHr: 185 });
  });

  it('after a lost answer, catching up shows its id and a resend on the new version gets the first answer', async () => {
    await sendNow(ada, setHr(190));
    const { generation } = await current(ada);
    const first = await send(ada, { id: 'lost', generation, base: 1, operation: setHr(185) });
    expect(first.body).toMatchObject({ status: 'applied', version: 2 });

    const caughtUp = await call('GET', `/api/operations?generation=${generation}&after=1`, ada);
    expect(caughtUp.body.operations).toEqual([{ version: 2, id: 'lost', operation: setHr(185) }]);

    const retry = await send(ada, { id: 'lost', generation, base: 2, operation: setHr(185) });
    expect(retry).toEqual(first);
    expect((await current(ada)).version).toBe(2);
    expect(count(server.db, 'operations')).toBe(2);
  });

  it('may reuse an id another account used', async () => {
    await send(ada, { id: 'shared', base: 0, operation: setHr(190) });
    expect((await send(bo, { id: 'shared', base: 0, operation: setHr(170) })).body).toMatchObject({
      status: 'applied',
      version: 1,
    });
  });
});

describe('tracks', () => {
  it('are kept from an import’s checked records and removed with deleteRuns', async () => {
    await sendNow(ada, startPlan);
    const points = [
      { t: 0, d: 0, hr: 120 },
      { t: 5, d: 14, hr: 400 },
      { t: 10, d: 29, hr: 130 },
    ];
    const run = {
      workoutId: 'w1',
      source: { bundleId: 'com.apple.health', name: 'Health' },
      start: '2026-12-08T07:00:00.000Z',
      end: '2026-12-08T07:40:00.000Z',
      indoor: false,
      distanceM: 6000,
      movingS: 2300,
      elapsedS: 2400,
      steps: [],
      track: points,
      date: '2026-12-08',
    };
    const op = make({
      op: 'importRuns',
      args: {
        runs: [run],
        unreadable: [],
        sent: {},
        recordOnly: true,
        fromWatch: [],
        treadmill: [],
        efforts: [],
        moveEntryId: 'm1',
      },
    });
    const before = await current(ada);
    const local = applyOperation(before.document, op);
    if (local.outcome.kind !== 'import') throw new Error('not an import');
    const record = local.outcome.records[0];
    expect(record?.track).toEqual([
      { t: 0, d: 0, hr: 120 },
      { t: 5, d: 14 },
      { t: 10, d: 29, hr: 130 },
    ]);

    const res = await send(ada, {
      id: 'import',
      generation: before.generation,
      base: 1,
      operation: op,
    });
    expect(res.status).toBe(200);
    // Tracks are fetched one by one; the answer and the stored answer leave them out
    const withoutTracks = {
      ...local.outcome,
      records: local.outcome.records.map((r) => ({ ...r, track: undefined })),
    };
    expect(res.body.outcome).toEqual(withoutTracks);
    expect(res.body.outcome.records[0]).not.toHaveProperty('track');
    const stored = server.db
      .prepare("SELECT answer FROM operations WHERE op_id = 'import'")
      .get() as {
      answer: string;
    };
    expect(stored.answer).not.toContain('"track"');
    expect((await send(ada, { id: 'import', base: 1, operation: op })).body).toEqual(res.body);
    expect(await call('GET', `/api/tracks/${record?.id}`, ada)).toEqual({
      status: 200,
      body: { track: record?.track },
    });
    expect((await current(ada)).document.runs.map((r) => r.id)).toEqual([record?.id]);

    const del = make({ op: 'deleteRuns', args: { ids: [record?.id ?? ''] } });
    expect(
      (await send(ada, { generation: before.generation, base: 2, operation: del })).status,
    ).toBe(200);
    expect((await call('GET', `/api/tracks/${record?.id}`, ada)).status).toBe(404);
    expect(count(server.db, 'tracks')).toBe(0);
  });

  it('are kept for recorded runs, and dropped when a run is recorded again without one', async () => {
    await send(ada, {
      base: 0,
      operation: make({ op: 'recordRuns', args: { records: [runRecord('r1')] } }),
    });
    expect((await call('GET', '/api/tracks/r1', ada)).body).toEqual({ track: track(2) });
    const { generation } = await current(ada);
    await send(ada, {
      generation,
      base: 1,
      operation: make({ op: 'recordRuns', args: { records: [{ ...runRecord('r1'), track: [] }] } }),
    });
    expect((await call('GET', '/api/tracks/r1', ada)).status).toBe(404);
  });
});

describe('a database put back from a backup', () => {
  // The phone confirmed versions 1 to 3; the backup is from version 1
  async function restored() {
    await send(ada, { id: 'a1', base: 0, operation: setHr(181) });
    const { generation, document } = await current(ada);
    await send(ada, { id: 'a2', generation, base: 1, operation: setHr(182) });
    await send(ada, { id: 'a3', generation, base: 2, operation: setHr(183) });
    server.db.prepare('DELETE FROM operations WHERE version > 1').run();
    server.db
      .prepare('UPDATE documents SET version = 1, document = ?')
      .run(JSON.stringify(document));
    return generation;
  }
  const diverged = { status: 409, body: { status: 'diverged' } };

  it('tells a phone that is ahead of it', async () => {
    const generation = await restored();
    expect(
      await call('GET', `/api/operations?generation=${generation}&after=3&last=a3`, ada),
    ).toEqual(diverged);
    // Also one that does not say what it confirmed last
    expect(await call('GET', `/api/operations?generation=${generation}&after=3`, ada)).toEqual(
      diverged,
    );
    expect(await send(ada, { generation, base: 3, operation: setHr(184) })).toEqual(diverged);
    expect((await current(ada)).version).toBe(1);
  });

  it('tells that phone once the server has passed it, and applies nothing it sends', async () => {
    const generation = await restored();
    for (const [i, id] of ['b2', 'b3', 'b4'].entries()) {
      await send(ada, { id, generation, base: i + 1, operation: setHr(170 + i) });
    }
    expect(
      await call('GET', `/api/operations?generation=${generation}&after=3&last=a3`, ada),
    ).toEqual(diverged);
    expect(
      await send(ada, { generation, base: 3, after: 3, last: 'a3', operation: setHr(184) }),
    ).toEqual(diverged);
    expect((await current(ada)).version).toBe(4);
  });

  it('goes on with a phone that has only what the backup has', async () => {
    const generation = await restored();
    const page = await call('GET', `/api/operations?generation=${generation}&after=1&last=a1`, ada);
    expect(page.body).toMatchObject({ version: 1, operations: [] });
    expect(
      await send(ada, { generation, base: 1, after: 1, last: 'a1', operation: setHr(184) }),
    ).toMatchObject({ status: 200, body: { version: 2 } });
  });

  it('names the last change of a phone that does not know it', async () => {
    await send(ada, { id: 'a1', base: 0, operation: setHr(181) });
    const { generation } = await current(ada);
    await send(ada, { id: 'a2', generation, base: 1, operation: setHr(182) });
    const page = (query: string) =>
      call('GET', `/api/operations?generation=${generation}&${query}`, ada);
    expect((await page('after=1')).body).toMatchObject({ last: 'a1', operations: [{ id: 'a2' }] });
    expect((await page('after=1&last=a1')).body).not.toHaveProperty('last');
    expect((await page('after=0')).body).not.toHaveProperty('last');
  });

  it('names the last change of the document, and none on a new one', async () => {
    await call('POST', '/api/document', ada, uploadDoc());
    const { generation } = await current(ada);
    expect(await current(ada)).not.toHaveProperty('last');
    await send(ada, { id: 'a1', generation, base: 0, operation: setHr(181) });
    expect(await current(ada)).toMatchObject({ version: 1, last: 'a1' });
  });
});

describe('catching up', () => {
  it('pages at 500 operations', { timeout: 60_000 }, async () => {
    await send(ada, { id: 'first', base: 0, operation: setHr(100) });
    const { generation } = await current(ada);
    for (let i = 1; i <= 500; i++) {
      const res = await send(ada, { generation, base: i, operation: setHr(100 + (i % 100)) });
      expect(res.status).toBe(200);
    }
    const first = await call('GET', `/api/operations?generation=${generation}&after=0`, ada);
    expect(first.status).toBe(200);
    expect(first.body.generation).toBe(generation);
    expect(first.body.version).toBe(501);
    expect(first.body.more).toBe(true);
    expect(first.body.operations).toHaveLength(500);
    expect(first.body.operations[0]).toEqual({ version: 1, id: 'first', operation: setHr(100) });
    expect(first.body.operations.at(-1).version).toBe(500);

    const rest = await call('GET', `/api/operations?generation=${generation}&after=500`, ada);
    expect(rest.body).toMatchObject({ version: 501, more: false });
    expect(rest.body.operations.map((o: { version: number }) => o.version)).toEqual([501]);

    const none = await call('GET', `/api/operations?generation=${generation}&after=501`, ada);
    expect(none.body).toEqual({
      generation,
      version: 501,
      operations: [],
      more: false,
      last: expect.any(String),
    });
  });

  it('ends a page before 4 MB of large tracks', { timeout: 60_000 }, async () => {
    const ops = Array.from({ length: 5 }, (_, i) =>
      make({
        op: 'recordRuns',
        args: { records: [runRecord(`a${i}`, 20_000), runRecord(`b${i}`, 20_000)] },
      }),
    );
    const size = Buffer.byteLength(JSON.stringify(ops[0]));
    expect(size).toBeGreaterThan(1_000_000);
    expect(size).toBeLessThan(1_400_000);
    await send(ada, { base: 0, operation: ops[0] });
    const { generation } = await current(ada);
    for (const [i, op] of ops.slice(1).entries()) {
      expect((await send(ada, { generation, base: i + 1, operation: op })).status).toBe(200);
    }

    const pages: number[][] = [];
    for (let after = 0, more = true; more;) {
      const page = await call(
        'GET',
        `/api/operations?generation=${generation}&after=${after}`,
        ada,
      );
      const versions = page.body.operations.map((o: { version: number }) => o.version);
      expect(Buffer.byteLength(JSON.stringify(page.body.operations))).toBeLessThanOrEqual(
        4 * 1024 * 1024,
      );
      pages.push(versions);
      more = page.body.more;
      after = versions.at(-1);
    }
    expect(pages).toEqual([
      [1, 2, 3],
      [4, 5],
    ]);
  });

  it('asks for a download for another generation, and refuses a bad after', async () => {
    expect((await call('GET', '/api/operations?generation=g&after=0', ada)).body).toEqual({
      status: 'download',
    });
    await sendNow(ada, setHr(190));
    const { generation } = await current(ada);
    expect(await call('GET', '/api/operations?generation=g&after=0', ada)).toEqual({
      status: 409,
      body: { status: 'download' },
    });
    for (const after of ['-1', 'x', '1.5', '', '1&last=']) {
      const res = await call('GET', `/api/operations?generation=${generation}&after=${after}`, ada);
      expect(res.status).toBe(400);
    }
  });
});

describe('every sync route', () => {
  const routes: [string, string, unknown?][] = [
    ['GET', '/api/status'],
    ['GET', '/api/document'],
    ['POST', '/api/document', uploadDoc()],
    ['DELETE', '/api/document', { confirm: 'delete' }],
    ['GET', '/api/tracks/r1'],
    ['GET', '/api/operations?generation=g&after=0'],
    ['POST', '/api/operations', { id: 'x', base: 0, operation: setHr(190) }],
  ];

  it('needs a device key', async () => {
    for (const [method, path, body] of routes) {
      expect(await call(method, path, undefined, body)).toEqual({
        status: 401,
        body: { status: 'unauthorized' },
      });
    }
  });

  it('asks an old or unnamed client to update', async () => {
    for (const headers of [
      { 'PlanSays-Client-Version': '0.1.0' },
      // It would drop the start times of a download
      { 'PlanSays-Client-Version': '0.3.0' },
      // It knows no moves across weeks
      { 'PlanSays-Client-Version': '0.4.0' },
      { 'PlanSays-Client-Version': '0.5.0' },
      // How an app before 0.6.0 names its version
      { 'OpenRun-Client-Version': '0.5.0' },
      {},
      { 'PlanSays-Client-Version': 'new' },
    ]) {
      for (const [method, path, body] of routes) {
        expect(await call(method, path, ada, body, headers)).toEqual({
          status: 426,
          body: { status: 'updateApp', minimum: '0.6.0' },
        });
      }
    }
    expect(count(server.db, 'documents')).toBe(0);
    expect(
      (await call('GET', '/api/status', ada, undefined, { 'PlanSays-Client-Version': '0.10.0' }))
        .status,
    ).toBe(200);
  });

  it('answers a body to another route over 8 MB with 413', async () => {
    const res = await call('DELETE', '/api/document', ada, 'x'.repeat(MAX_BODY_BYTES + 1));
    expect(res).toEqual({ status: 413, body: { status: 'tooLarge' } });
  });

  it('keeps one account’s training from another, whatever the request names', async () => {
    const upload = uploadDoc();
    const mine = await call('POST', '/api/document', ada, upload);
    await send(ada, { generation: mine.body.generation, base: 0, operation: setHr(190) });
    const adaId = (
      server.db.prepare('SELECT id FROM accounts WHERE name = ?').get('Ada') as {
        id: number;
      }
    ).id;

    expect((await call('GET', `/api/document?account=${adaId}`, bo)).status).toBe(404);
    expect((await call('GET', '/api/tracks/r1', bo)).status).toBe(404);
    expect(
      await call('GET', `/api/operations?generation=${mine.body.generation}&after=0`, bo),
    ).toEqual({ status: 409, body: { status: 'download' } });
    expect(
      await send(bo, { generation: mine.body.generation, base: 1, operation: setHr(150) }),
    ).toEqual({ status: 409, body: { status: 'download' } });
    expect((await call('GET', '/api/status', bo)).body.version).toBeUndefined();
    expect((await call('DELETE', '/api/document', bo, { confirm: 'delete' })).status).toBe(204);
    expect((await current(ada)).document.hr).toEqual({ maxHr: 190 });
  });
});

describe('a stored document that no longer checks', () => {
  it('fails only that account, and the log holds no content', async () => {
    const upload = uploadDoc();
    const mine = await call('POST', '/api/document', ada, upload);
    await call('POST', '/api/document', bo, upload);
    const adaId = (
      server.db.prepare('SELECT id FROM accounts WHERE name = ?').get('Ada') as {
        id: number;
      }
    ).id;

    for (const broken of ['{"runs": "secret-content-1"', '{"runs": "secret-content-2"}']) {
      server.db
        .prepare('UPDATE documents SET document = ? WHERE account_id = ?')
        .run(broken, adaId);
      server.logs.length = 0;
      expect(await call('GET', '/api/document', ada)).toEqual({
        status: 500,
        body: { status: 'error' },
      });
      expect(
        await send(ada, { generation: mine.body.generation, base: 0, operation: setHr(190) }),
      ).toEqual({ status: 500, body: { status: 'error' } });
      expect(server.logs.map((l) => l.status)).toEqual([500, 500]);
      expect(server.logs[0]?.error).toMatch(/^(SyntaxError|InvalidDocumentError at \w+)$/);
      expect(JSON.stringify(server.logs)).not.toContain('secret-content');
    }
    expect(server.logs[0]?.error).toBe('InvalidDocumentError at pastPlans');

    expect((await current(bo)).document).toEqual(upload.document);
    expect((await sendNow(bo, setHr(170))).status).toBe(200);
  });

  it('leaves status, tracks and the log readable, and a delete then an upload recover it', async () => {
    const upload = uploadDoc();
    const mine = await call('POST', '/api/document', ada, upload);
    const { generation } = mine.body;
    await send(ada, { generation, base: 0, operation: setHr(190) });
    server.db
      .prepare('UPDATE documents SET document = \'{"runs": 1}\' WHERE generation = ?')
      .run(generation);

    expect((await call('GET', '/api/status', ada)).body).toMatchObject({ generation, version: 1 });
    expect(await call('GET', '/api/tracks/r1', ada)).toEqual({
      status: 200,
      body: { track: upload.tracks['r1'] },
    });
    const log = await call('GET', `/api/operations?generation=${generation}&after=0`, ada);
    expect(log.status).toBe(200);
    expect(log.body.operations).toHaveLength(1);

    expect((await call('DELETE', '/api/document', ada, { confirm: 'delete' })).status).toBe(204);
    const again = await call('POST', '/api/document', ada, upload);
    expect(again.status).toBe(201);
    expect((await current(ada)).document).toEqual(upload.document);
  });
});

describe('a large import', () => {
  it('near the body cap is applied', { timeout: 30_000 }, async () => {
    await sendNow(ada, startPlan);
    const { generation } = await current(ada);
    const n = 48_000;
    const op = make({
      op: 'importRuns',
      args: {
        runs: [],
        unreadable: [],
        sent: {},
        recordOnly: false,
        fromWatch: [],
        treadmill: Array.from({ length: n }, (_, i) => ({
          planId: `plan-${i}`,
          plannedId: `planned-${i}`,
          date: '2026-12-08',
          workoutId: `workout-${i}`,
          effort: 3,
        })),
        efforts: Array.from({ length: n }, (_, i) => ({ workoutId: `w-${i}`, effort: 4 })),
        moveEntryId: 'm1',
      },
    });
    const body = JSON.stringify({ id: 'big', generation, base: 1, operation: op });
    expect(body.length).toBeGreaterThan(6 * 1024 * 1024);
    expect(body.length).toBeLessThan(MAX_BODY_BYTES);
    const res = await call('POST', '/api/operations', ada, body);
    expect(res.status).toBe(200);
  });
});

describe('an operation over 8 MB', () => {
  // A track holds at most 20000 points, so the body grows with the number of runs
  const padded = (runs: number) => {
    const records = Array.from({ length: runs }, (_, i) => runRecord(`r${i}`, 20_000));
    const op = make({ op: 'recordRuns', args: { records } });
    return JSON.stringify({ id: `big-${runs}`, base: 0, operation: op });
  };

  it('is accepted under 64 MB', { timeout: 60_000 }, async () => {
    const body = padded(16);
    expect(body.length).toBeGreaterThan(MAX_BODY_BYTES);
    expect(body.length).toBeLessThan(MAX_UPLOAD_BYTES);
    expect((await call('POST', '/api/operations', ada, body)).status).toBe(200);
  });

  it('answers 413 tooLarge over 64 MB', { timeout: 60_000 }, async () => {
    const res = await call('POST', '/api/operations', ada, 'x'.repeat(MAX_UPLOAD_BYTES + 1));
    expect(res).toEqual({ status: 413, body: { status: 'tooLarge' } });
  });
});

describe('CORS for the app', () => {
  const APP = 'capacitor://localhost';

  it('allows an api preflight from the app origin', async () => {
    const res = await fetch(`${server.url}/api/operations`, {
      method: 'OPTIONS',
      headers: { Origin: APP, 'Access-Control-Request-Method': 'POST' },
    });
    expect(res.status).toBe(204);
    expect(res.headers.get('access-control-allow-origin')).toBe(APP);
    expect(res.headers.get('access-control-allow-methods')).toBe('GET, POST, DELETE');
    expect(res.headers.get('access-control-allow-headers')).toBe(
      'Authorization, Content-Type, PlanSays-Client-Version, PlanSays-Language, PlanSays-Time-Zone, PlanSays-Waiting',
    );
    expect(res.headers.get('access-control-max-age')).toBe('600');
    expect(res.headers.get('access-control-allow-credentials')).toBeNull();
  });

  it('allows headers a newer app may add, and no others', async () => {
    const res = await fetch(`${server.url}/api/operations`, {
      method: 'OPTIONS',
      headers: {
        Origin: APP,
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers':
          'authorization,plansays-future, PlanSays-Two-2,plansays-waiting,x-other,plansays-,plansays-a b,*',
      },
    });
    expect(res.headers.get('access-control-allow-headers')).toBe(
      'Authorization, Content-Type, PlanSays-Client-Version, PlanSays-Language, PlanSays-Time-Zone, PlanSays-Waiting, plansays-future, PlanSays-Two-2, plansays-waiting',
    );
  });

  it('carries the app origin on an api answer, an error too', async () => {
    for (const key of [ada, undefined]) {
      const res = await fetch(`${server.url}/api/status`, {
        headers: {
          Origin: APP,
          'PlanSays-Client-Version': '0.6.0',
          ...(key && { Authorization: `Bearer ${key}` }),
        },
      });
      expect(res.status).toBe(key ? 200 : 401);
      expect(res.headers.get('access-control-allow-origin')).toBe(APP);
      expect(res.headers.get('vary')).toBe('Origin');
      expect(res.headers.get('access-control-allow-credentials')).toBeNull();
    }
  });

  it('gives another origin no CORS headers', async () => {
    for (const method of ['GET', 'OPTIONS']) {
      const res = await fetch(`${server.url}/api/status`, {
        method,
        headers: { Origin: 'https://example.com' },
      });
      expect(res.headers.get('access-control-allow-origin')).toBeNull();
      expect(res.headers.get('access-control-allow-methods')).toBeNull();
    }
  });

  it('carries the app origin on the health check, for the connect probe', async () => {
    const res = await fetch(`${server.url}/health`, { headers: { Origin: APP } });
    expect(res.status).toBe(200);
    expect(res.headers.get('access-control-allow-origin')).toBe(APP);
    const other = await fetch(`${server.url}/health`, {
      headers: { Origin: 'https://example.com' },
    });
    expect(other.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('gives the server pages no CORS headers', async () => {
    for (const path of ['/style.css', '/signin']) {
      const res = await fetch(server.url + path, { headers: { Origin: APP } });
      expect(res.headers.get('access-control-allow-origin')).toBeNull();
    }
  });
});

describe('a result that does not check', () => {
  it('is refused, stores nothing, and the same id can be sent again', async () => {
    await sendNow(ada, startPlan);
    const before = await current(ada);
    const operations = count(server.db, 'operations');
    vi.mocked(applyOperation).mockImplementationOnce((doc) => ({
      doc: { ...doc, runs: 'not runs' } as unknown as TrainingDocument,
      outcome: { kind: 'none' },
    }));
    const op = setHr(180);
    const refused = await send(ada, {
      id: 'odd',
      generation: before.generation,
      base: 1,
      operation: op,
    });
    expect(refused).toEqual({
      status: 422,
      body: { status: 'refused', error: { name: 'InvalidDocumentError' } },
    });
    expect(server.logs.at(-1)?.error).toMatch(/^InvalidDocumentError at /);
    expect(await current(ada)).toEqual(before);
    expect(count(server.db, 'operations')).toBe(operations);

    const retry = await send(ada, {
      id: 'odd',
      generation: before.generation,
      base: 1,
      operation: op,
    });
    expect(retry.body).toMatchObject({ status: 'applied', version: 2 });
  });
});

describe('a key that stops working', () => {
  const ids = () => {
    const row = (name: string) =>
      server.db.prepare('SELECT id FROM accounts WHERE name = ?').get(name) as { id: number };
    return { account: row('Ada').id };
  };
  const revoke = () =>
    server.db
      .prepare('UPDATE devices SET revoked_at = ? WHERE key_hash = ?')
      .run(AT, hashSecret(ada));
  const disable = () =>
    server.db.prepare('UPDATE accounts SET disabled = 1 WHERE id = ?').run(ids().account);
  const remove = () => server.db.prepare('DELETE FROM accounts WHERE id = ?').run(ids().account);
  const lastUsed = () =>
    (
      server.db
        .prepare('SELECT last_used_at FROM devices WHERE key_hash = ?')
        .get(hashSecret(ada)) as { last_used_at: string | null } | undefined
    )?.last_used_at;
  const writes = () => ['documents', 'operations', 'tracks'].map((t) => count(server.db, t));

  it.each([
    ['revoked', revoke],
    ['of a disabled account', disable],
    ['of a deleted account', remove],
  ])('is refused when %s, and writes nothing', async (_, stop) => {
    stop();
    const before = writes();
    const used = lastUsed();
    server.clock.set(new Date(new Date(AT).getTime() + 120_000));
    for (const [method, path, body] of [
      ['POST', '/api/operations', { id: 'x', base: 0, operation: setHr(190) }],
      ['POST', '/api/document', uploadDoc()],
    ] as const) {
      expect(await call(method, path, ada, body)).toEqual({
        status: 401,
        body: { status: 'unauthorized' },
      });
    }
    expect(writes()).toEqual(before);
    expect(lastUsed()).toBe(used);
  });

  /** Sends the body only after the server has checked the key and `between` has run. */
  async function sendAround(
    method: string,
    path: string,
    body: unknown,
    between: () => void,
  ): Promise<Answer> {
    // A use a minute after the last one is recorded: that shows the key was checked
    const at = new Date(server.clock.now().getTime() + 120_000);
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
    const res = fetch(server.url + path, {
      method,
      headers: {
        Authorization: `Bearer ${ada}`,
        'Content-Type': 'application/json',
        'PlanSays-Client-Version': '0.6.0',
      },
      body: stream,
      duplex: 'half',
    } as RequestInit);
    await vi.waitFor(() => expect(lastUsed()).toBe(at.toISOString()));
    between();
    release();
    const answer = await res;
    return { status: answer.status, body: await answer.json() };
  }

  it.each([
    ['revoked', revoke],
    ['disabled', disable],
    ['deleted', remove],
  ])('mid-request (%s) refuses an operation and writes nothing', async (_, stop) => {
    await sendNow(ada, setHr(190));
    const { generation } = await current(ada);
    const before = writes();
    const res = await sendAround(
      'POST',
      '/api/operations',
      { id: 'late', generation, base: 1, operation: setHr(185) },
      stop,
    );
    expect(res).toEqual({ status: 401, body: { status: 'unauthorized' } });
    expect(count(server.db, 'operations', "op_id = 'late'")).toBe(0);
    if (stop !== remove) expect(writes()).toEqual(before);
  });

  it('mid-request refuses an upload and a delete, and writes nothing', async () => {
    const res = await sendAround('POST', '/api/document', uploadDoc(), revoke);
    expect(res).toEqual({ status: 401, body: { status: 'unauthorized' } });
    expect(count(server.db, 'documents')).toBe(0);
    expect(count(server.db, 'tracks')).toBe(0);

    await call('POST', '/api/document', ada2, uploadDoc());
    server.db
      .prepare('UPDATE devices SET revoked_at = NULL WHERE key_hash = ?')
      .run(hashSecret(ada));
    const del = await sendAround('DELETE', '/api/document', { confirm: 'delete' }, revoke);
    expect(del).toEqual({ status: 401, body: { status: 'unauthorized' } });
    expect(count(server.db, 'documents')).toBe(1);
    expect(count(server.db, 'tracks')).toBe(1);
  });
});

describe("the runner's time zone and waiting runs", () => {
  const V = { 'PlanSays-Client-Version': '0.6.0' };
  const stored = (name: string) =>
    server.db.prepare('SELECT time_zone, waiting FROM accounts WHERE name = ?').get(name) as {
      time_zone: string | null;
      waiting: string;
    };

  it('stores the zone and the waiting ids from the latest sync', async () => {
    await call('GET', '/api/status', ada, undefined, {
      ...V,
      'PlanSays-Time-Zone': 'Europe/Budapest',
      'PlanSays-Waiting': 'r1,r2',
    });
    expect(stored('Ada')).toEqual({ time_zone: 'Europe/Budapest', waiting: '["r1","r2"]' });
    await call('GET', '/api/status', ada, undefined, { ...V, 'PlanSays-Waiting': '' });
    expect(stored('Ada')).toEqual({ time_zone: 'Europe/Budapest', waiting: '[]' });
  });

  it('keeps the stored values when the headers are absent', async () => {
    await call('GET', '/api/status', ada, undefined, { ...V, 'PlanSays-Waiting': 'r1' });
    await call('GET', '/api/status', ada, undefined, V);
    expect(stored('Ada').waiting).toBe('["r1"]');
  });

  it('ignores an unknown zone, without an error', async () => {
    const res = await call('GET', '/api/status', ada, undefined, {
      ...V,
      'PlanSays-Time-Zone': 'Mars/Olympus',
    });
    expect(res.status).toBe(200);
    expect(stored('Ada').time_zone).toBeNull();
  });

  it('stores a zone missing from the canonical list, such as Asia/Kolkata', async () => {
    await call('GET', '/api/status', ada, undefined, {
      ...V,
      'PlanSays-Time-Zone': 'Asia/Kolkata',
    });
    expect(stored('Ada').time_zone).toBe('Asia/Kolkata');
  });

  it('refuses more than 100 waiting ids or an invalid id with a 400', async () => {
    const many = Array.from({ length: 101 }, (_, i) => `r${i}`).join(',');
    for (const waiting of [many, 'a,,b']) {
      const res = await call('GET', '/api/status', ada, undefined, {
        ...V,
        'PlanSays-Waiting': waiting,
      });
      expect(res.status).toBe(400);
    }
    expect(stored('Ada').waiting).toBe('[]');
  });

  it("validates a sent operation's date in the runner's zone", async () => {
    server.clock.set(new Date('2026-12-09T23:30:00Z'));
    const ahead = { ...setHr(190), today: '2026-12-11' };
    const body = { id: 'op-tz', base: 0, operation: ahead };
    expect((await call('POST', '/api/operations', ada, body, V)).status).toBe(400);
    const res = await call('POST', '/api/operations', ada, body, {
      ...V,
      'PlanSays-Time-Zone': 'Europe/Budapest',
    });
    expect(res.status).toBe(200);
  });
});

describe("the runner's language", () => {
  const V = { 'PlanSays-Client-Version': '0.6.0' };
  const stored = () =>
    server.db.prepare("SELECT locale FROM accounts WHERE name = 'Ada'").get()?.['locale'];
  const sync = (language?: string) =>
    call('GET', '/api/status', ada, undefined, {
      ...V,
      ...(language !== undefined && { 'PlanSays-Language': language }),
    });

  it('is the one of the latest sync, whatever was stored before', async () => {
    server.db.exec("UPDATE accounts SET locale = 'en-US'");
    await sync('hu-HU');
    expect(stored()).toBe('hu-HU');
    await sync('en-ie');
    expect(stored()).toBe('en-IE');
  });

  it('stays when an old app sends none, or an app sends no language', async () => {
    await sync('hu-HU');
    for (const bad of [undefined, '', 'hu_HU', '<b>', 'x'.repeat(5000)]) {
      expect((await sync(bad)).status).toBe(200);
      expect(stored()).toBe('hu-HU');
    }
    expect(JSON.stringify(server.logs)).not.toContain('hu');
  });
});
