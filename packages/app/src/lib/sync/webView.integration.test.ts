// @vitest-environment node
import type { IsoDate, TrackPoint } from '@plansays/engine';
import {
  connectDevice,
  setUpAdmin,
  signUpRunner,
  startTestServer,
} from '@plansays/server/test-helpers';
import type { Browser, TestServer } from '@plansays/server/test-helpers';
import { applyOperation, fingerprint, makeOperation } from '@plansays/training';
import type { Operation, OperationBody, TrainingDocument } from '@plansays/training';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { chainOf } from '../export/collect';
import type { ExportTraining } from '../export/collect';
import exampleJson from '../export/example-export.json';
import { readRestoreFile } from '../restore/read';
import type { RestoreFile } from '../restore/read';
import type { TrainingStore } from '../trainingStore';
import { createClient } from './client';
import type { Client } from './client';
import type { Sync } from './controller';

const NOW = new Date('2026-12-16T09:30:00.000Z');
const today = '2026-12-16' as IsoDate;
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
};

const make = (body: OperationBody): Operation =>
  makeOperation(body, { today, at: NOW.toISOString() }, []);
const goalTime = (goalTimeS: number): Operation =>
  make({
    op: 'setGoalTime',
    args: { goalTimeS },
    entry: { id: `goal-${goalTimeS}`, note: { kind: 'goalTime', timeS: goalTimeS } },
  });
const unit = (u: 'km' | 'mi'): Operation => make({ op: 'setUnit', args: { unit: u } });

let server: TestServer;
let runner: Browser;
let phone: Client;
const network = {
  offline: false,
  // The next applied answer names another plan than the server's
  otherPlan: false,
  requests: [] as string[],
};
const location = { origin: '', replace: vi.fn(), reload: vi.fn() };
const kept = { getItem: () => null, setItem: vi.fn(), removeItem: vi.fn() };

// As the browser sends the requests of a page of the server
const browserFetch = (realFetch: typeof fetch) => async (input: string, init: RequestInit) => {
  if (network.offline) throw new TypeError('offline');
  const { pathname } = new URL(input);
  network.requests.push(`${init.method ?? 'GET'} ${pathname}`);
  const changes = init.method !== undefined && init.method !== 'GET';
  const response = await realFetch(input, {
    ...init,
    headers: {
      ...(init.headers as Record<string, string>),
      ...(runner.cookie !== undefined && { Cookie: `plansays_session=${runner.cookie}` }),
      ...(changes && { Origin: server.url }),
    },
  });
  if (!network.otherPlan || !changes || response.status !== 200) return response;
  network.otherPlan = false;
  const body = (await response.json()) as object;
  return new Response(JSON.stringify({ ...body, fingerprint: 'another plan' }));
};

beforeEach(async () => {
  server = await startTestServer({ now: NOW });
  runner = await signUpRunner(server, await setUpAdmin(server), RUNNER);
  const key = await connectDevice(server, { ...RUNNER, deviceName: 'iPhone' });
  const realFetch = globalThis.fetch;
  phone = createClient({ address: server.url, key: async () => key, fetch: realFetch });
  location.origin = server.url;
  Object.assign(network, { offline: false, otherPlan: false, requests: [] });
  vi.stubGlobal('window', { location, addEventListener: vi.fn() });
  vi.stubGlobal('localStorage', kept);
  vi.stubGlobal('fetch', browserFetch(realFetch));
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(async () => {
  // Whatever a test did, no page wrote to the browser
  expect(kept.setItem).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  await server.close();
});

type Page = {
  store: TrainingStore;
  sync: Sync;
  track(id: string): Promise<string | undefined>;
  change(op: Operation): void;
};

// What main and App do. Fresh modules, as each tab has its own memory
async function openPage(): Promise<Page> {
  vi.resetModules();
  const { loadTraining } = await import('../../served/launch');
  if (!(await loadTraining())) throw new Error('The page went to the sign-in page');
  const { flushStorage, readWriteStorage, storageHeld, trackStore } = await import('../storage');
  const { createTrainingStore, loadTrainingDocument } = await import('../trainingStore');
  const { loadSyncState } = await import('./state');
  const { createServedSync } = await import('../../served/sync');
  const { doc, fitnessWritable, fitnessStored } = loadTrainingDocument(readWriteStorage, today);
  const store = createTrainingStore(doc, {
    storage: readWriteStorage,
    tracks: trackStore,
    flush: flushStorage,
    fitnessWritable,
    fitnessStored,
    held: storageHeld,
  });
  const state = loadSyncState(readWriteStorage, today);
  if (state === undefined || state === 'unreadable') throw new Error('The page has no sync state');
  const sync = createServedSync(state, store, () => 'hu-HU');
  return {
    store,
    sync,
    track: (id) => trackStore().read(id),
    change(op) {
      store.dispatch(op);
      sync.changed(op);
    },
  };
}

async function upload(doc: TrainingDocument, tracks: ReadonlyMap<string, TrackPoint[]>) {
  const made = await phone.upload(doc, tracks);
  if ('status' in made) throw new Error(`The upload answered ${made.status}`);
}
const trackCopies = () => new Map([...exampleTracks].map(([id, points]) => [id, [...points]]));

async function onServer() {
  const got = await phone.document();
  if ('status' in got) throw new Error(`The server answered ${got.status}`);
  return got;
}

// A change made on the phone, which is up to date
async function phoneChanges(op: Operation): Promise<void> {
  const { doc, generation, ...seen } = await onServer();
  const { version } = seen;
  const expected = fingerprint(applyOperation(doc, op).doc);
  const answer = await phone.send(
    {
      id: crypto.randomUUID(),
      base: version,
      operation: op,
      ...('entry' in op && { expect: expected }),
    },
    generation,
    seen,
  );
  if (answer.status !== 'applied') throw new Error(`The phone's change was ${answer.status}`);
}

async function expectSame(page: Page): Promise<TrainingDocument> {
  const { doc } = await onServer();
  const shown = page.store.doc();
  expect(fingerprint(shown)).toBe(fingerprint(doc));
  expect(shown.unit).toBe(doc.unit);
  expect(shown.runs).toEqual(doc.runs);
  return doc;
}

const goalOf = (doc: TrainingDocument) => {
  const request = doc.chain?.current.plan.request;
  return request?.kind === 'race' ? request.race.goalTimeS : undefined;
};

it('makes an empty document for an account without training', async () => {
  const page = await openPage();
  expect(page.store.doc().chain).toBeUndefined();
  expect((await onServer()).version).toBe(0);
  page.change(unit('mi'));
  await page.sync.syncNow();
  expect((await expectSame(page)).unit).toBe('mi');
});

it('goes to the sign-in page without a session', async () => {
  runner.cookie = undefined;
  await expect(openPage()).rejects.toThrow('sign-in page');
  expect(location.replace).toHaveBeenCalledWith('/signin?next=/');
});

it("loads the phone's training, and a track only when it is read", async () => {
  await upload(example, trackCopies());
  const page = await openPage();
  await page.sync.syncNow();
  await expectSame(page);
  expect(network.requests.some((r) => r.includes('/api/tracks/'))).toBe(false);
  const [id, points] = [...exampleTracks][0] ?? [];
  if (id === undefined) throw new Error('The example has no track');
  expect(JSON.parse((await page.track(id)) ?? 'null')).toEqual(points);
  expect(await page.track('no-such-run')).toBeUndefined();
});

it('saves a change on the server, and shows one from the phone', async () => {
  await upload(example, trackCopies());
  const page = await openPage();
  page.change(goalTime(1500));
  await page.sync.syncNow();
  expect(page.sync.status().kind).toBe('upToDate');
  expect(goalOf(await expectSame(page))).toBe(1500);

  await phoneChanges(unit('km'));
  await page.sync.syncNow();
  expect((await expectSame(page)).unit).toBe('km');
});

it("does not clear the phone's list of runs waiting for their speeds", async () => {
  await upload(example, trackCopies());
  server.db.prepare('UPDATE accounts SET waiting = \'["s1"]\' WHERE name = ?').run(RUNNER.name);
  const page = await openPage();
  page.change(goalTime(1500));
  await page.sync.syncNow();
  const row = server.db.prepare('SELECT waiting FROM accounts WHERE name = ?').get(RUNNER.name);
  expect(row?.['waiting']).toBe('["s1"]');
});

it('asks again about a plan change made on an older plan, then applies it', async () => {
  await upload(example, trackCopies());
  const page = await openPage();
  await phoneChanges(goalTime(1500));
  page.change(goalTime(1400));
  await vi.waitFor(() =>
    expect(page.sync.status()).toEqual({
      kind: 'recheck',
      change: { note: { kind: 'goalTime', timeS: 1400 } },
      behind: 0,
    }),
  );
  await page.sync.applyRecheck();
  expect(page.sync.status().kind).toBe('upToDate');
  expect(goalOf(await expectSame(page))).toBe(1400);
});

it('two tabs at once lose nothing', async () => {
  await upload(example, trackCopies());
  const first = await openPage();
  const second = await openPage();
  first.change(unit('km'));
  second.change(make({ op: 'setHr', args: { setting: { maxHr: 191 } } }));
  await Promise.all([first.sync.syncNow(), second.sync.syncNow()]);
  await Promise.all([first.sync.syncNow(), second.sync.syncNow()]);
  const doc = await expectSame(first);
  await expectSame(second);
  expect(doc.unit).toBe('km');
  expect(doc.hr).toEqual({ maxHr: 191 });
  expect((await onServer()).version).toBe(2);
});

it('knows when the training was replaced elsewhere, and has the new one after a load', async () => {
  await upload(example, trackCopies());
  const page = await openPage();
  expect(await phone.clear()).toBe('cleared');
  await upload(applyOperation(example, unit('km')).doc, trackCopies());
  await page.sync.syncNow();
  expect(page.sync.status().kind).toBe('choose');
  await expectSame(await openPage());
});

it.each([
  ['nothing', 0],
  ['a change', 1],
])('ends with the session while %s waits', async (_, waiting) => {
  await upload(example, trackCopies());
  const page = await openPage();
  network.offline = true;
  if (waiting > 0) page.change(goalTime(1500));
  await page.sync.syncNow();
  expect(page.sync.waiting()).toBe(waiting);
  const { version } = await onServer();

  network.offline = false;
  server.db.prepare('DELETE FROM sessions').run();
  await page.sync.syncNow();
  expect(page.sync.status()).toEqual({ kind: 'disconnected', address: server.url });
  expect((await onServer()).version).toBe(version);
});

it('sends the rest of the queue after a download replaced the training', async () => {
  await upload(example, trackCopies());
  const page = await openPage();
  network.offline = true;
  page.change(goalTime(1500));
  page.change(unit('km'));
  await page.sync.syncNow();
  expect(page.sync.waiting()).toBe(2);

  network.offline = false;
  network.otherPlan = true;
  network.requests.length = 0;
  await page.sync.syncNow();

  expect(network.requests.filter((r) => r !== 'GET /health')).toEqual([
    'GET /api/operations',
    'POST /api/operations',
    'GET /api/document',
    'POST /api/operations',
  ]);
  expect(page.sync.status().kind).toBe('upToDate');
  const doc = await expectSame(page);
  expect([goalOf(doc), doc.unit]).toEqual([1500, 'km']);
});
