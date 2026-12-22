import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { IsoDate, PlanRequest, RunRecord, RunSession, TrackPoint } from '@openrun/engine';
import {
  applyOperation,
  emptyDocument,
  fingerprint,
  makeOperation,
  type Operation,
  type OperationBody,
  type TrainingDocument,
} from '@openrun/training';
import { PasswordHasher } from './passwords.js';
import {
  connectDevice,
  setUpAdmin,
  signUpRunner,
  startTestServer,
  type TestServer,
} from './test-helpers.js';

const TODAY: IsoDate = '2026-12-09';
const AT = '2026-12-09T10:00:00.000Z';
const ADA = { name: 'Ada', password: 'ada password 1' };
const REQUEST = JSON.parse(
  readFileSync(new URL('../../engine/fixtures/benchmark.json', import.meta.url), 'utf8'),
) as PlanRequest;

const fastHasher = new PasswordHasher({
  derive: (password, salt, keyBytes) =>
    Promise.resolve(
      createHash('sha256').update(password).update(salt).digest().subarray(0, keyBytes),
    ),
});

let server: TestServer;

afterEach(async () => {
  await server.close();
});

interface Answer {
  status: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- answers are checked by the tests
  body: any;
}

async function call(method: string, path: string, key: string, body?: unknown): Promise<Answer> {
  const res = await fetch(server.url + path, {
    method,
    headers: {
      Authorization: `Bearer ${key}`,
      'OpenRun-Client-Version': '0.2.0',
      ...(body !== undefined && { 'Content-Type': 'application/json' }),
    },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

const make = (body: OperationBody, today: IsoDate = TODAY): Operation =>
  makeOperation(body, { today, at: AT }, []);

const replay = (from: TrainingDocument, ops: readonly Operation[]): TrainingDocument =>
  ops.reduce((doc, op) => applyOperation(doc, op).doc, from);

function track(points: number): TrackPoint[] {
  return Array.from({ length: points }, (_, i) => ({ t: i * 5, d: i * 14.5, hr: 150 }));
}

const record: RunRecord = {
  id: 'r1',
  source: { bundleId: 'com.apple.health', app: 'Workout' },
  start: '2026-12-01T07:00:00.000Z',
  end: '2026-12-01T07:30:00.000Z',
  date: '2026-12-01',
  location: 'outdoor',
  distanceM: 5000,
  movingS: 1500,
  elapsedS: 1600,
  track: track(4),
};

const importRuns: OperationBody = {
  op: 'importRuns',
  args: {
    runs: [
      {
        workoutId: 'w1',
        source: { bundleId: 'com.apple.health', name: 'Health' },
        start: '2026-12-08T07:00:00.000Z',
        end: '2026-12-08T07:40:00.000Z',
        indoor: false,
        distanceM: 6000,
        movingS: 2300,
        elapsedS: 2400,
        steps: [],
        track: track(6),
        date: '2026-12-08',
      },
    ],
    unreadable: [],
    sent: {},
    recordOnly: true,
    fromWatch: [],
    treadmill: [],
    efforts: [],
    moveEntryId: 'm1',
  },
};

/** A device as 3c will build it: a confirmed position, its document there, and its unsent queue. */
class Device {
  generation = '';
  version = 0;
  confirmed: TrainingDocument = emptyDocument;
  queue: Operation[] = [];
  sent = 0;
  lastSend: unknown;

  constructor(
    readonly name: string,
    readonly key: string,
  ) {}

  /** The document the runner sees: the confirmed one with the unsent queue on top. */
  local(): TrainingDocument {
    return replay(this.confirmed, this.queue);
  }

  /** The catch-up contract: operations after the confirmed version, then the queue again. */
  async catchUp(): Promise<void> {
    for (let more = true; more;) {
      const page = await call(
        'GET',
        `/api/operations?generation=${this.generation}&after=${this.version}`,
        this.key,
      );
      expect(page.status).toBe(200);
      for (const { version, operation } of page.body.operations as {
        version: number;
        operation: Operation;
      }[]) {
        expect(version).toBe(this.version + 1);
        this.confirmed = applyOperation(this.confirmed, operation).doc;
        this.version = version;
      }
      more = page.body.more;
    }
  }

  /** Makes a change offline: queued, with the fingerprint of the preview the runner saw. */
  make(body: OperationBody, today: IsoDate = TODAY): { op: Operation; expect: string } {
    const op = make(body, today);
    const expectPrint = fingerprint(applyOperation(this.local(), op).doc);
    this.queue.push(op);
    return { op, expect: expectPrint };
  }

  /** Sends the first queued operation on the confirmed version; drops it from the queue on applied. */
  async send(expectPrint?: string, id = `${this.name}-${++this.sent}`): Promise<Answer> {
    const op = this.queue[0];
    if (!op) throw new Error('nothing queued');
    this.lastSend = {
      id,
      generation: this.generation,
      base: this.version,
      operation: op,
      ...(expectPrint !== undefined && { expect: expectPrint }),
    };
    const res = await call('POST', '/api/operations', this.key, this.lastSend);
    if (res.body.status === 'applied') this.queue.shift();
    return res;
  }
}

describe('the server’s log', () => {
  it('replays to the stored document, and a device that catches up ends on its fingerprint', async () => {
    server = await startTestServer({ now: new Date(AT), hasher: fastHasher });
    const admin = await setUpAdmin(server);
    await signUpRunner(server, admin, ADA);
    const phone = new Device(
      'phone',
      await connectDevice(server, { ...ADA, deviceName: 'iPhone' }),
    );
    const pad = new Device('pad', await connectDevice(server, { ...ADA, deviceName: 'iPad' }));

    const start = applyOperation(
      emptyDocument,
      make({ op: 'recordRuns', args: { records: [record] } }),
    ).doc;
    const upload = await call('POST', '/api/document', phone.key, {
      document: start,
      tracks: { r1: record.track },
    });
    expect(upload.status).toBe(201);
    for (const d of [phone, pad]) {
      d.generation = upload.body.generation;
      d.confirmed = start;
    }

    // Online on the phone: each change is sent at once and the phone catches up after it
    const online = async (body: OperationBody, today?: IsoDate): Promise<Answer> => {
      await phone.catchUp();
      const { expect: print } = phone.make(body, today);
      const res = await phone.send(print);
      expect(res.body).toMatchObject({ status: 'applied', fingerprint: print });
      await phone.catchUp();
      expect(fingerprint(phone.local())).toBe(res.body.fingerprint);
      return res;
    };

    await online({ op: 'startPlan', args: { request: REQUEST, id: 'p1', unit: 'km' } });
    await online({ op: 'setHr', args: { setting: { maxHr: 190 } } });
    await pad.catchUp();
    expect(pad.version).toBe(2);

    const plan = phone.local().chain?.current.plan;
    const week = plan?.weeks.find((w) => w.sessions.some((s) => s.date > '2026-12-14'));
    const runs = week?.sessions.filter((s): s is RunSession => s.kind === 'run') ?? [];
    const taken = new Set(week?.sessions.map((s) => s.date));
    const free = ['14', '15', '16', '17', '18', '19', '20']
      .map((d): IsoDate => `2026-12-${d}`)
      .filter((d) => !taken.has(d) && d > TODAY);
    const [runA, runB, runC] = runs as [RunSession, RunSession, RunSession];
    const [dateA, dateB] = free as [IsoDate, IsoDate];
    expect(runC).toBeDefined();
    expect(dateB).toBeDefined();
    const move = (session: RunSession, toDate: IsoDate, entryId: string): OperationBody => ({
      op: 'moveSession',
      args: { sessionId: session.id, toDate },
      entry: { id: entryId, note: { kind: 'easeBackIn' } },
    });

    // The pad goes offline at version 2 and queues two plan changes, the second on the first
    const offlineB = pad.make(move(runB, dateB, 'eB'));
    const offlineC = pad.make(move(runC, runB.date, 'eC'));

    // An import with a track lands first; the pad's first change still replays cleanly on it
    const imported = await online(importRuns);
    expect(imported.body.outcome.kind).toBe('import');
    const importedId: string = imported.body.outcome.records[0].id;
    expect((await call('GET', `/api/tracks/${importedId}`, phone.key)).status).toBe(200);

    const cleanly = await pad.send(offlineB.expect);
    expect(cleanly.body).toMatchObject({
      status: 'applied',
      version: 4,
      fingerprint: offlineB.expect,
    });

    // The phone moves a run the pad's second change did not see: it comes back for a re-check
    const phoneMove = await online(move(runA, dateA, 'eA'));
    expect(phoneMove.body.version).toBe(5);
    const recheck = await pad.send(offlineC.expect);
    expect(recheck.status).toBe(409);
    expect(recheck.body).toMatchObject({ status: 'recheck', version: 5 });
    expect(pad.queue).toHaveLength(1);

    // A retry of an applied send gets the first answer and logs nothing
    const retry = await call('POST', '/api/operations', phone.key, phone.lastSend);
    expect(retry).toEqual(phoneMove);

    // The pad catches up: the log (its own change included) and then its queue again
    await pad.catchUp();
    expect(pad.version).toBe(5);
    expect(pad.local()).toEqual(recheck.body.document);
    const confirmedAgain = await pad.send(fingerprint(pad.local()));
    expect(confirmedAgain.body).toMatchObject({ status: 'applied', version: 6 });

    await online({ op: 'deleteRuns', args: { ids: [importedId] } });
    expect((await call('GET', `/api/tracks/${importedId}`, phone.key)).status).toBe(404);
    expect((await call('GET', '/api/tracks/r1', phone.key)).body).toEqual({ track: record.track });

    server.clock.set(new Date('2027-01-25T08:00:00.000Z'));
    const advanced = await online({ op: 'advance', args: {} }, '2027-01-25');
    expect(advanced.body.version).toBe(8);
    expect(phone.local().pastPlans).toHaveLength(1);

    const stored = await call('GET', '/api/document', phone.key);
    expect(stored.body.version).toBe(8);
    const log = await call(
      'GET',
      `/api/operations?generation=${upload.body.generation}&after=0`,
      phone.key,
    );
    const ops = (log.body.operations as { operation: Operation }[]).map((o) => o.operation);
    expect(ops).toHaveLength(8);
    expect(replay(start, ops)).toEqual(stored.body.document);

    await pad.catchUp();
    expect(pad.queue).toEqual([]);
    expect(pad.local()).toEqual(stored.body.document);
    expect(fingerprint(pad.local())).toBe(advanced.body.fingerprint);
  });
});
