// @vitest-environment node
import type { IsoDate, RunRecord, TrackPoint } from '@plansays/engine';
import {
  Browser,
  connectDevice,
  pressConnect,
  setUpAdmin,
  signUpRunner,
  startTestServer,
} from '@plansays/server/test-helpers';
import type { TestServer } from '@plansays/server/test-helpers';
import { applyOperation, fingerprint, makeOperation, proposalOf } from '@plansays/training';
import type { Operation, OperationBody, TrainingDocument } from '@plansays/training';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { heldOn } from '../../components/RecheckCard';
import { chainOf, collectExport } from '../export/collect';
import type { ExportTraining } from '../export/collect';
import exampleJson from '../export/example-export.json';
import { jsonChunks } from '../export/json';
import type { PlanStorage } from '../planStore';
import { readRestoreFile } from '../restore/read';
import type { RestoreFile } from '../restore/read';
import type { StorageHold } from '../storage';
import { START_TIMES_KEY } from '../startTimeStore';
import { webTrackStore } from '../trackStore';
import type { TrackStore } from '../trackStore';
import { createTrainingStore, loadTrainingDocument } from '../trainingStore';
import type { RunsOperation, TrainingStore } from '../trainingStore';
import { createClient } from './client';
import { connect, finishChoice, resumeChoice } from './connect';
import type { ConnectDeps, ConnectResult } from './connect';
import { createSync } from './controller';
import type { Sync, SyncDeps } from './controller';
import { documentKeys } from './documentKeys';
import { replaceAll } from './replaceAll';
import { exportServerTraining } from './serverExport';
import { SYNC_KEY, loadSyncState } from './state';
import type { Connection, SyncState } from './types';

const savedFiles = vi.hoisted(() => [] as string[]);
vi.mock('../export/saveFile', () => ({
  async saveFile(_file: unknown, chunks: AsyncIterable<string>) {
    let text = '';
    for await (const chunk of chunks) text += chunk;
    savedFiles.push(text);
  },
}));

const NOW = new Date('2026-12-16T09:30:00.000Z');
const today = '2026-12-16' as IsoDate;
const at = NOW.toISOString();
const RUNNER = { name: 'Runner', password: 'runner password 1' };

const { snapshot, tracks: exampleTracks } = readRestoreFile(
  JSON.stringify(exampleJson),
  today,
) as RestoreFile;
const example: TrainingDocument = {
  chain: chainOf(snapshot.training as ExportTraining),
  pastPlans: snapshot.pastPlans,
  fitness: snapshot.fitness,
  runs: snapshot.runs,
  activities: snapshot.activities,
  unit: 'mi',
  hr: snapshot.settings.heartRate,
  ...(snapshot.startTimes !== undefined && { startTimes: snapshot.startTimes }),
};

const make = (body: OperationBody): Operation => makeOperation(body, { today, at }, []);
const goalTime = (goalTimeS: number): Operation =>
  make({
    op: 'setGoalTime',
    args: { goalTimeS },
    entry: { id: `goal-${goalTimeS}`, note: { kind: 'goalTime', timeS: goalTimeS } },
  });
const unit = (u: 'km' | 'mi'): Operation => make({ op: 'setUnit', args: { unit: u } });
const track: TrackPoint[] = [
  { t: 0, d: 0, hr: 120 },
  { t: 60, d: 180, hr: 130 },
  { t: 120, d: 360, hr: 140 },
];
const runRecord = (id: string): RunRecord => ({
  id,
  source: { bundleId: 'com.apple.health' },
  start: '2026-12-15T09:00:00.000Z',
  end: '2026-12-15T09:02:10.000Z',
  date: '2026-12-15' as IsoDate,
  location: 'outdoor',
  distanceM: 360,
  movingS: 120,
  elapsedS: 130,
  track,
});
const recordRun = (id: string) =>
  make({ op: 'recordRuns', args: { records: [runRecord(id)] } }) as RunsOperation;

type Phone = {
  entries: Map<string, string>;
  storage: PlanStorage;
  tracks: TrackStore;
  key: string | undefined;
  offline: boolean;
  // What /health says of the server when it is not this build
  oldServer?: string | undefined;
  language: string;
  // The requests to the API, by method and path
  requests: string[];
  // Answers to sent changes the server handled that are lost on the way back
  lose: number;
  store: TrainingStore;
  sync: Sync | undefined;
  restarts: number;
  errors: unknown[];
};

let server: TestServer;
let runner: Browser;

beforeEach(async () => {
  server = await startTestServer({ now: NOW });
  runner = await signUpRunner(server, await setUpAdmin(server), RUNNER);
});

afterEach(async () => {
  vi.unstubAllGlobals();
  await server.close();
});

const clientOf = (
  phone: Pick<Phone, 'offline'> &
    Partial<Pick<Phone, 'language' | 'lose' | 'oldServer' | 'requests'>>,
  key: () => string | undefined,
) =>
  createClient({
    address: server.url,
    key: async () => key(),
    ...(phone.language !== undefined && { language: () => phone.language ?? '' }),
    async fetch(input, init) {
      if (phone.offline) throw new TypeError('offline');
      const { pathname } = new URL(String(input));
      if (pathname === '/health' && phone.oldServer !== undefined) {
        return new Response(JSON.stringify({ app: 'openrun', server: phone.oldServer }));
      }
      if (pathname !== '/health') phone.requests?.push(`${init?.method} ${pathname}`);
      const response = await fetch(input, init);
      const sent = init?.method === 'POST' && String(input).endsWith('/api/operations');
      if (sent && phone.lose !== undefined && phone.lose > 0) {
        phone.lose--;
        throw new TypeError('lost');
      }
      return response;
    },
  });

// The browser's storage holds the training and, as on the web, the tracks
async function newPhone(
  doc?: TrainingDocument,
  tracks: ReadonlyMap<string, readonly TrackPoint[]> = new Map(),
): Promise<Phone> {
  const entries = new Map<string, string>(doc === undefined ? [] : documentKeys(doc));
  const storage = {
    getItem: (k: string) => entries.get(k) ?? null,
    setItem(k: string, v: string) {
      entries.set(k, v);
      return true;
    },
    removeItem: (k: string) => entries.delete(k),
  };
  const phone = {
    entries,
    storage,
    tracks: webTrackStore({ ...storage, keys: () => [...entries.keys()] }),
    key: undefined,
    offline: false,
    language: 'hu-HU',
    requests: [],
    lose: 0,
    sync: undefined,
    restarts: 0,
    errors: [],
  } as Omit<Phone, 'store'> as Phone;
  for (const [id, points] of tracks) await phone.tracks.write(id, JSON.stringify(points));
  launch(phone);
  return phone;
}

// What the app's launch does: the store and the sync from storage
function launch(phone: Phone): void {
  const loaded = loadTrainingDocument(phone.storage, today);
  phone.store = createTrainingStore(loaded.doc, {
    storage: phone.storage,
    tracks: () => phone.tracks,
    flush: () => Promise.resolve(),
    fitnessWritable: loaded.fitnessWritable,
    fitnessStored: loaded.fitnessStored,
    held: () => false,
  });
  const state = loadSyncState(phone.storage, today);
  if (state === 'unreadable') throw new Error('The stored sync state is unreadable');
  phone.sync = state && createSync(state, syncDeps(phone));
}

// The hold the browser would give, over this phone's storage
const holdOf = (phone: Phone): StorageHold => ({
  tracks: phone.tracks,
  commit({ set, remove }) {
    for (const key of remove) phone.entries.delete(key);
    for (const [key, value] of set) phone.entries.set(key, value);
    return Promise.resolve();
  },
  release: () => undefined,
});

const replaceAllOf =
  (phone: Phone): ConnectDeps['replaceAll'] =>
  async (doc, tracks, state) => {
    // replaceAll lists the stored keys through the browser's storage: this phone's
    vi.stubGlobal('localStorage', Object.fromEntries(phone.entries));
    try {
      await replaceAll(doc, tracks, state, {
        hold: () => holdOf(phone),
        restart: () => phone.restarts++,
      });
    } finally {
      vi.unstubAllGlobals();
    }
  };

const syncDeps = (phone: Phone): SyncDeps => ({
  client: clientOf(phone, () => phone.key),
  storage: phone.storage,
  store: {
    doc: () => phone.store.doc(),
    replace: (doc, t) => phone.store.replace(doc, t),
    forgetTreadmill: (runId) => phone.store.forgetTreadmill(runId),
  },
  keychain: {
    deleteKey() {
      phone.key = undefined;
      return Promise.resolve();
    },
  },
  now: () => at,
  newId: () => crypto.randomUUID(),
  replaceAll: replaceAllOf(phone),
  onError: (e) => phone.errors.push(e),
});

const exports = { phone: 0, server: 0 };

const connectDeps = (phone: Phone): ConnectDeps => ({
  client: (address, key) => clientOf(phone, () => key),
  plugin: {
    // The sign-in sheet: the runner, signed in on the server's pages, presses Connect
    async signIn({ url }) {
      const back = await pressConnect(runner, url.slice(server.url.length));
      return { url: back.href };
    },
    getKey: () => Promise.resolve(phone.key === undefined ? {} : { key: phone.key }),
    setKey({ key }) {
      phone.key = key;
      return Promise.resolve();
    },
    deleteKey() {
      phone.key = undefined;
      return Promise.resolve();
    },
  },
  store: { doc: () => phone.store.doc() },
  storage: { ...phone.storage, loaded: () => true },
  tracks: phone.tracks,
  now: () => at,
  newId: () => crypto.randomUUID(),
  exportPhone() {
    exports.phone++;
    return Promise.resolve(true);
  },
  exportServer() {
    exports.server++;
    return Promise.resolve(true);
  },
  replaceAll: replaceAllOf(phone),
  language: () => phone.language,
});

// As the app does after a connect: a download restarted it, an upload goes on with the state
async function connected(phone: Phone, result: Promise<ConnectResult>): Promise<SyncState> {
  const restarts = phone.restarts;
  const answer = await result;
  if (answer.kind !== 'connected') throw new Error(`The connect ended ${answer.kind}`);
  if (phone.restarts > restarts) launch(phone);
  else phone.sync = createSync(answer.state, syncDeps(phone));
  return answer.state;
}

const connectPhone = (phone: Phone) => connected(phone, connect(server.url, connectDeps(phone)));

async function phoneWith(
  doc: TrainingDocument | undefined,
  tracks?: ReadonlyMap<string, readonly TrackPoint[]>,
): Promise<Phone & { sync: Sync }> {
  const phone = await newPhone(doc, tracks);
  await connectPhone(phone);
  if (phone.sync === undefined) throw new Error('The phone did not connect');
  return phone as Phone & { sync: Sync };
}

// What App does: an operation that changed the training is passed to sync
async function change(phone: Phone, op: Operation): Promise<void> {
  const before = phone.store.doc();
  const saving =
    op.op === 'recordRuns'
      ? phone.store.dispatchRuns(op)
      : Promise.resolve(phone.store.dispatch(op));
  if (phone.store.doc() !== before) phone.sync?.changed(op);
  await saving;
}

async function serverDoc(key: string | undefined) {
  const got = await clientOf({ offline: false }, () => key).document();
  if ('status' in got) throw new Error(`The server answered ${got.status}`);
  return got;
}

async function expectSame(phone: Phone, key = phone.key): Promise<TrainingDocument> {
  const client = clientOf({ offline: false }, () => key);
  const { doc } = await serverDoc(key);
  const shown = phone.store.doc();
  expect(fingerprint(shown)).toBe(fingerprint(doc));
  expect(shown.runs).toEqual(doc.runs);
  for (const run of doc.runs.filter((r) => r.hasTrack)) {
    const stored = await phone.tracks.read(run.id);
    expect(stored === undefined ? undefined : JSON.parse(stored)).toEqual(
      await client.track(run.id),
    );
  }
  expect(phone.errors).toEqual([]);
  return doc;
}

async function joined(chunks: AsyncIterable<string>): Promise<string> {
  let text = '';
  for await (const chunk of chunks) text += chunk;
  return text;
}

const withRuns = (doc: TrainingDocument) => doc.runs.filter((r) => r.hasTrack).length;

describe('sync against the real server', () => {
  beforeEach(() => {
    exports.phone = 0;
    exports.server = 0;
  });

  it('connects to no server that is too old, and sends it no training', async () => {
    const phone = await newPhone(example, exampleTracks);
    phone.oldServer = '0.3.0';
    const before = new Map(phone.entries);
    expect(await connect(server.url, connectDeps(phone))).toEqual({
      kind: 'failed',
      problem: 'updateServer',
    });
    expect(phone.requests).toEqual(['POST /api/token']);
    expect(phone.entries).toEqual(before);

    phone.oldServer = undefined;
    await connectPhone(phone);
    await expectSame(phone);
  });

  it('a connected phone keeps its changes until a server that is too old is updated', async () => {
    const phone = await phoneWith(example, exampleTracks);
    launch(phone);
    phone.oldServer = '0.3.0';
    phone.requests.length = 0;
    await phone.sync?.syncNow();
    await change(phone, goalTime(3000));
    await phone.sync?.syncNow();
    expect(phone.sync?.status()).toEqual({ kind: 'updateServer', count: 1 });
    expect(phone.requests).toEqual([]);

    phone.oldServer = undefined;
    await phone.sync?.syncNow();
    expect(phone.sync?.status()).toMatchObject({ kind: 'upToDate' });
    await expectSame(phone);
  });

  it('a choice while connected replaces nothing on a server that is too old', async () => {
    const phone = await phoneWith(example, exampleTracks);
    const connection = phone.sync.connection();
    if (connection === undefined) throw new Error('not connected');
    await resumeChoice(connection, connectDeps(phone));
    phone.oldServer = '0.3.0';
    phone.requests.length = 0;
    expect(await finishChoice('phone', connectDeps(phone))).toMatchObject({ kind: 'failed' });
    expect(phone.requests).toEqual([]);
  });

  it('the server knows the language from the connect on, and the one chosen later', async () => {
    const locale = () =>
      server.db.prepare('SELECT locale FROM accounts WHERE name = ?').get(RUNNER.name)?.['locale'];
    const phone = await phoneWith(example, exampleTracks);
    expect(runner.lastPage).toContain('<html lang="hu">');
    expect(locale()).toBe('hu-HU');
    phone.language = 'en-DE';
    await phone.sync.syncNow();
    expect(locale()).toBe('en-DE');
  });

  it('start times go with an upload, a change and a download', async () => {
    const phone = await phoneWith(example, exampleTracks);
    expect((await serverDoc(phone.key)).doc.startTimes).toEqual(example.startTimes);
    const planId = example.chain?.currentId ?? 'none';
    const plannedId = '2026-12-16-race-1';
    await change(phone, make({ op: 'setStartTime', args: { planId, plannedId, time: '09:15' } }));
    await phone.sync.syncNow();
    const startTimes = { ...example.startTimes, [plannedId]: '09:15' };
    expect((await serverDoc(phone.key)).doc.startTimes).toEqual(startTimes);

    const other = await phoneWith(undefined);
    expect(other.store.doc().startTimes).toEqual(startTimes);
    expect(JSON.parse(other.entries.get(START_TIMES_KEY) ?? '')).toEqual(startTimes);
  });

  it("an empty account takes the phone's training", async () => {
    const phone = await phoneWith(example, exampleTracks);

    const doc = await expectSame(phone);
    expect(doc.runs.map((r) => r.id)).toEqual(example.runs.map((r) => r.id));
    expect(withRuns(doc)).toBeGreaterThan(0);
    expect(phone.restarts).toBe(0);
  });

  it("an empty phone takes the server's training with tracks", async () => {
    const source = (await phoneWith(example, exampleTracks)).store.doc();
    const phone = await newPhone();

    await connectPhone(phone);

    expect(phone.restarts).toBe(1);
    expect(phone.store.doc().runs.map((r) => r.id)).toEqual(source.runs.map((r) => r.id));
    expect(fingerprint(phone.store.doc())).toBe(fingerprint(source));
    for (const id of exampleTracks.keys()) expect(await phone.tracks.read(id)).toBeDefined();
    await expectSame(phone);
  });

  // The phone's training: another goal time and one run fewer than the server's
  const phoneDoc = (): TrainingDocument => {
    const changed = applyOperation(example, goalTime(1500)).doc;
    return { ...changed, runs: changed.runs.slice(1) };
  };

  it("keeping the phone's replaces the server's", async () => {
    await phoneWith(example, exampleTracks);
    const phone = await newPhone(phoneDoc());
    const kept = phone.store.doc();

    const result = await connect(server.url, connectDeps(phone));
    expect(result.kind).toBe('choose');
    await connected(phone, finishChoice('phone', connectDeps(phone)));

    expect(exports.server).toBe(1);
    expect(phone.restarts).toBe(0);
    const doc = await expectSame(phone);
    expect(fingerprint(doc)).toBe(fingerprint(kept));
    expect(doc.runs.map((r) => r.id)).toEqual(kept.runs.map((r) => r.id));
  });

  it("keeping the server's replaces the phone's", async () => {
    const source = (await phoneWith(example, exampleTracks)).store.doc();
    const phone = await newPhone(phoneDoc());

    const result = await connect(server.url, connectDeps(phone));
    expect(result.kind).toBe('choose');
    await connected(phone, finishChoice('server', connectDeps(phone)));

    expect(exports.phone).toBe(1);
    expect(phone.restarts).toBe(1);
    expect(fingerprint(phone.store.doc())).toBe(fingerprint(source));
    expect(phone.store.doc().runs.map((r) => r.id)).toEqual(source.runs.map((r) => r.id));
    await expectSame(phone);
  });

  it('offline changes are sent in order once back', async () => {
    const phone = await phoneWith(example, exampleTracks);
    phone.offline = true;

    await change(phone, goalTime(1500));
    await change(phone, unit('km'));
    await change(phone, recordRun('run-offline'));
    await phone.sync.syncNow();
    expect(phone.sync.status()).toEqual({ kind: 'waiting', count: 3, offline: true });
    const queued = (JSON.parse(phone.storage.getItem(SYNC_KEY) ?? '') as SyncState).queue;

    phone.offline = false;
    await phone.sync.syncNow();

    expect(phone.sync.status()).toEqual({ kind: 'upToDate', at });
    const { generation } = await serverDoc(phone.key);
    const log = await clientOf(phone, () => phone.key).operations(generation, { version: 0 });
    if ('status' in log) throw new Error(`The log answered ${log.status}`);
    expect(log.operations.map((o) => o.id)).toEqual(queued.map((e) => e.id));
    expect(log.operations.map((o) => o.operation.op)).toEqual([
      'setGoalTime',
      'setUnit',
      'recordRuns',
    ]);
    const doc = await expectSame(phone);
    expect(doc.unit).toBe('km');
    expect(doc.runs.some((r) => r.id === 'run-offline')).toBe(true);
  });

  it('a change whose answer was lost is applied once', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const phone = await phoneWith(example, exampleTracks);
    const { version } = await serverDoc(phone.key);
    phone.lose = 1;

    // The change sends itself; with the answer lost the phone reads offline
    await change(phone, recordRun('run-lost'));
    await vi.waitFor(() =>
      expect(phone.sync.status()).toEqual({ kind: 'waiting', count: 1, offline: true }),
    );
    expect(phone.lose).toBe(0);

    await phone.sync.syncNow();

    expect(phone.sync.status()).toEqual({ kind: 'upToDate', at });
    expect((await serverDoc(phone.key)).version).toBe(version + 1);
    expect(phone.sync.waiting()).toBe(0);
    expect((JSON.parse(phone.storage.getItem(SYNC_KEY) ?? '') as SyncState).queue).toEqual([]);
    const doc = await expectSame(phone);
    expect(doc.runs.filter((r) => r.id === 'run-lost')).toHaveLength(1);
    expect(warn).toHaveBeenCalledWith('The server could not be reached', 'TypeError');
    warn.mockRestore();
  });

  it('a change of an older engine whose answer was lost is applied once', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const phone = await phoneWith(example, exampleTracks);
    const { version } = await serverDoc(phone.key);
    phone.lose = 1;
    await change(phone, { ...recordRun('run-lost'), engineVersion: '0.7.0' });
    await vi.waitFor(() => expect(phone.sync.status()).toMatchObject({ offline: true }));
    phone.offline = true;
    await change(phone, goalTime(1500));
    phone.offline = false;

    await phone.sync.syncNow();
    expect(phone.requests).toContain('GET /api/document');
    expect(phone.restarts).toBe(1);
    launch(phone);
    await phone.sync.syncNow();

    expect(phone.sync.status()).toEqual({ kind: 'upToDate', at });
    expect((await serverDoc(phone.key)).version).toBe(version + 2);
    const doc = await expectSame(phone);
    expect(doc.runs.filter((r) => r.id === 'run-lost')).toHaveLength(1);
    warn.mockRestore();
  });

  it("another device's change arrives in catch-up", async () => {
    const phone = await phoneWith(example, exampleTracks);
    const other = await phoneWith(undefined);
    expect(other.restarts).toBe(1);

    await change(other, goalTime(1500));
    await change(other, recordRun('run-other'));
    await other.sync.syncNow();
    expect(other.sync.status().kind).toBe('upToDate');

    await phone.sync.syncNow();

    expect(phone.sync.status().kind).toBe('upToDate');
    expect(phone.store.doc().runs.some((r) => r.id === 'run-other')).toBe(true);
    expect(await phone.tracks.read('run-other')).toBe(JSON.stringify(track));
    await expectSame(phone);
    await expectSame(other);
  });

  // Both phones start on the same plan; the other changes the goal time first
  async function behind() {
    const phone = await phoneWith(example, exampleTracks);
    const other = await phoneWith(undefined);
    await change(other, goalTime(1500));
    await other.sync.syncNow();
    return { phone, other };
  }

  it('a plan change made on an older plan comes back for re-check, then applies', async () => {
    const { phone, other } = await behind();

    await change(phone, goalTime(1400));
    await phone.sync.syncNow();
    expect(phone.sync.status()).toEqual({
      kind: 'recheck',
      change: { note: { kind: 'goalTime', timeS: 1400 } },
      behind: 0,
    });

    await phone.sync.applyRecheck();

    expect(phone.sync.status().kind).toBe('upToDate');
    const doc = await expectSame(phone);
    expect(fingerprint(doc)).toBe(
      fingerprint(applyOperation(other.store.doc(), goalTime(1400)).doc),
    );
    await other.sync.syncNow();
    await expectSame(other);
  });

  it("the re-check preview shows the change on the server's plan before it", async () => {
    const { phone, other } = await behind();

    await change(phone, goalTime(1400));
    await phone.sync.syncNow();
    const found = phone.sync.recheck();
    if (found === undefined) throw new Error('No change waits for a recheck');
    const op = found.entry.operation;
    if (!('entry' in op)) throw new Error('The held change is not a plan change');

    const serverBefore = other.store.doc();
    expect(fingerprint(found.before)).toBe(fingerprint(serverBefore));
    expect(fingerprint(found.after)).toBe(fingerprint(applyOperation(serverBefore, op).doc));
    expect(heldOn(found.before, found.after, op)).toEqual({
      kind: 'proposal',
      proposal: proposalOf(serverBefore, op, { today: op.today }, op.waiting),
    });
  });

  it('a re-check applied after the server moved on comes back for re-check again', async () => {
    const { phone, other } = await behind();
    await change(phone, goalTime(1400));
    await phone.sync.syncNow();
    expect(phone.sync.status()).toEqual({
      kind: 'recheck',
      change: { note: { kind: 'goalTime', timeS: 1400 } },
      behind: 0,
    });

    await change(other, goalTime(1300));
    await other.sync.syncNow();
    const { version } = await serverDoc(phone.key);

    await phone.sync.applyRecheck();

    expect(phone.sync.status()).toEqual({
      kind: 'recheck',
      change: { note: { kind: 'goalTime', timeS: 1400 } },
      behind: 0,
    });
    expect((await serverDoc(phone.key)).version).toBe(version);
    const found = phone.sync.recheck();
    expect(fingerprint(found?.before ?? example)).toBe(fingerprint(other.store.doc()));
    expect(phone.errors).toEqual([]);
  });

  it('a dropped re-check lets the rest through', async () => {
    const { phone, other } = await behind();

    await change(phone, goalTime(1400));
    await change(phone, unit('km'));
    await phone.sync.syncNow();
    expect(phone.sync.status()).toEqual({
      kind: 'recheck',
      change: { note: { kind: 'goalTime', timeS: 1400 } },
      behind: 1,
    });

    await phone.sync.dropRecheck();

    expect(phone.sync.status().kind).toBe('upToDate');
    const doc = await expectSame(phone);
    expect(fingerprint(doc)).toBe(fingerprint(applyOperation(other.store.doc(), unit('km')).doc));
    await other.sync.syncNow();
    await expectSame(other);
  });

  describe('after an older backup of the server is put back', () => {
    // Both phones have run-1; run-2 came after the backup and only the first phone has it
    async function restored() {
      const phone = await phoneWith(example, exampleTracks);
      await change(phone, recordRun('run-1'));
      await phone.sync.syncNow();
      const other = await phoneWith(undefined);
      const backup = server.db.prepare('SELECT version, document FROM documents').get() as {
        version: number;
        document: string;
      };
      await change(phone, recordRun('run-2'));
      await phone.sync.syncNow();
      expect(phone.sync.status().kind).toBe('upToDate');
      server.db.prepare('DELETE FROM operations WHERE version > ?').run(backup.version);
      server.db
        .prepare('UPDATE documents SET version = ?, document = ?')
        .run(backup.version, backup.document);
      return { phone, other };
    }
    const idsOf = (phone: Phone) => phone.store.doc().runs.map((r) => r.id);

    it('a phone that is ahead asks which training to keep', async () => {
      const { phone } = await restored();
      await phone.sync.syncNow();
      expect(phone.sync.status().kind).toBe('choose');
      expect(idsOf(phone)).toContain('run-2');
    });

    it.each(['syncs', 'sends a change'])(
      'a phone the server has passed asks when it %s, and keeps its runs',
      async (how) => {
        const { phone, other } = await restored();
        await change(other, recordRun('run-3'));
        await other.sync.syncNow();
        if (how === 'syncs') {
          await change(other, recordRun('run-4'));
          await other.sync.syncNow();
          await phone.sync.syncNow();
        } else {
          await change(phone, unit('km'));
          await vi.waitFor(() => expect(phone.sync.status().kind).not.toBe('waiting'));
        }
        expect(phone.sync.status().kind).toBe('choose');

        await resumeChoice(phone.sync.connection() as Connection, connectDeps(phone));
        await connected(phone, finishChoice('phone', connectDeps(phone)));
        expect(idsOf(phone)).toEqual(expect.arrayContaining(['run-1', 'run-2']));
        await expectSame(phone);
        await other.sync.syncNow();
        expect(other.sync.status().kind).toBe('choose');
      },
    );

    it('a phone with only what the backup has goes on', async () => {
      const { other } = await restored();
      await change(other, recordRun('run-3'));
      await other.sync.syncNow();
      expect(other.sync.status().kind).toBe('upToDate');
      await expectSame(other);
    });
  });

  it('a revoked key disconnects', async () => {
    const phone = await phoneWith(example, exampleTracks);
    const { id } = server.db.prepare('SELECT id FROM devices').get() as { id: number };
    await runner.get('/account');
    expect((await runner.post(`/account/devices/${id}/revoke`)).status).toBe(303);

    await phone.sync.syncNow();

    expect(phone.sync.status()).toEqual({ kind: 'disconnected', address: server.url });
    expect(phone.key).toBeUndefined();
    expect(phone.storage.getItem(SYNC_KEY)).toBeNull();
    const key = await connectDevice(server, { ...RUNNER, deviceName: 'Laptop' });
    await expectSame(phone, key);
  });
  it('the device key stays out of storage and out of both exports', async () => {
    const phone = await phoneWith(example, exampleTracks);
    await change(phone, recordRun('run-key'));
    await phone.sync.syncNow();
    const key = phone.key;
    if (key === undefined) throw new Error('The phone has no key');

    for (const [name, value] of phone.entries) {
      expect(value.includes(key), name).toBe(false);
    }
    const snapshot = collectExport({ ...phone.storage, loaded: () => true }, today);
    const phoneExport = await joined(
      jsonChunks({
        snapshot,
        tracks: phone.tracks,
        onMissing: () => undefined,
        now: NOW,
        appVersion: '0.1.0',
      }),
    );
    expect(phoneExport).toContain('run-key');
    expect(phoneExport.includes(key)).toBe(false);
    const { doc } = await serverDoc(key);
    savedFiles.length = 0;
    await exportServerTraining(doc, new Map([['run-key', track]]), NOW);
    expect(savedFiles).toHaveLength(1);
    expect(savedFiles[0]).toContain('run-key');
    expect(savedFiles[0]?.includes(key)).toBe(false);
  });
});
