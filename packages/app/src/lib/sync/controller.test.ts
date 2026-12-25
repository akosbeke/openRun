import { ENGINE_VERSION, logFor } from '@plansays/engine';
import type { IsoDate, RunRecord, TrackPoint } from '@plansays/engine';
import { applyOperation, emptyDocument, fingerprint, makeOperation } from '@plansays/training';
import type { Operation, OperationBody, TrainingDocument } from '@plansays/training';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { chainOf } from '../export/collect';
import type { ExportTraining } from '../export/collect';
import exampleJson from '../export/example-export.json';
import type { PlanStorage } from '../planStore';
import type { Saved } from '../trainingStore';
import type { Client, LogPage, SendAnswer } from './client';
import { createSync } from './controller';
import type { SyncDeps } from './controller';
import { enqueue, rebuild } from './queue';
import { SYNC_KEY } from './state';
import type { SyncState } from './types';

// A bug in the queue's pure steps, as opposed to a change the phone's engine refuses
const fault = vi.hoisted(() => ({ onAnswer: false, applyLog: false }));
vi.mock('./queue', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./queue')>();
  return {
    ...actual,
    onAnswer(...args: Parameters<typeof actual.onAnswer>) {
      if (fault.onAnswer) throw new TypeError('a bug');
      return actual.onAnswer(...args);
    },
    applyLog(...args: Parameters<typeof actual.applyLog>) {
      if (fault.applyLog) throw new TypeError('a bug');
      return actual.applyLog(...args);
    },
  };
});

const today = '2026-12-16' as IsoDate;
const at = '2026-12-16T09:30:00.000Z';
const later = '2026-12-16T10:00:00.000Z';

const doc: TrainingDocument = {
  ...emptyDocument,
  chain: chainOf((exampleJson as unknown as { training: ExportTraining }).training),
  unit: 'mi',
};

const make = (body: OperationBody): Operation => makeOperation(body, { today, at }, []);
const goalTime = (id: string, goalTimeS: number): Operation =>
  make({
    op: 'setGoalTime',
    args: { goalTimeS },
    entry: { id, note: { kind: 'goalTime', timeS: goalTimeS } },
  });
const badMove = (id: string): Operation =>
  make({
    op: 'moveSession',
    args: { sessionId: 'no-such-session', toDate: '2026-12-20' as IsoDate },
    entry: {
      id,
      note: { kind: 'move', session: 'easy', fromDate: '2026-12-19', toDate: '2026-12-20' },
    },
  });
const track: TrackPoint[] = [{ t: 0, lat: 52.5, lon: 13.4 } as unknown as TrackPoint];
const recordOf = (id: string): RunRecord => ({
  id,
  source: { bundleId: 'com.apple.health' },
  start: '2026-12-15T09:00:00.000Z',
  end: '2026-12-15T09:25:00.000Z',
  date: '2026-12-15' as IsoDate,
  location: 'outdoor',
  distanceM: 5000,
  movingS: 1500,
  elapsedS: 1600,
  track,
});
const runsOf = (id: string): Operation =>
  make({ op: 'recordRuns', args: { records: [recordOf(id)] } });

const after = (d: TrainingDocument, ...ops: Operation[]): TrainingDocument =>
  ops.reduce((x, op) => applyOperation(x, op).doc, d);

const empty: SyncState = {
  connection: { address: 'https://run.example.com', account: 'a', generation: 'gen-1' },
  confirmed: { version: 3, doc },
  queue: [],
};
const withQueue = (...ops: Operation[]): SyncState =>
  ops.reduce((s, op, i) => enqueue(s, op, doc, `id-${i}`), empty);

const applied = (version: number, docAfter: TrainingDocument): SendAnswer => ({
  status: 'applied',
  generation: 'gen-1',
  version,
  fingerprint: fingerprint(docAfter),
  outcome: { kind: 'none' },
});

const page = (operations: LogPage['operations'], more = false): ReturnType<Client['operations']> =>
  Promise.resolve({ operations, more });

function memoryStorage() {
  const entries = new Map<string, string>();
  const storage: PlanStorage & { failing: boolean } = {
    failing: false,
    getItem: (k) => entries.get(k) ?? null,
    setItem(k, v) {
      if (storage.failing) return false;
      entries.set(k, v);
      return true;
    },
    removeItem: (k) => void entries.delete(k),
  };
  return storage;
}

const stored = (storage: PlanStorage): SyncState | null => {
  const text = storage.getItem(SYNC_KEY);
  return text === null ? null : (JSON.parse(text) as SyncState);
};

const unused = () => Promise.reject(new Error('not expected'));

function setup(initial: SyncState, client: Partial<Client> = {}, inPlace = false) {
  const fullClient: Client = {
    probe: unused,
    status: unused,
    send: unused,
    operations: () => page([]),
    document: unused,
    track: unused,
    upload: unused,
    clear: unused,
    token: unused,
    ...client,
  };
  const saved: Saved = { saved: true, archiveFailed: false, logUnsaved: false };
  let shown = rebuild(initial).doc;
  const replaced: { doc: TrainingDocument; tracks: ReadonlyMap<string, string> }[] = [];
  const store = {
    doc: () => shown,
    forgetTreadmill: vi.fn<SyncDeps['store']['forgetTreadmill']>(),
    failing: false,
    replace(next: TrainingDocument, tracks: ReadonlyMap<string, string>) {
      if (store.failing) return Promise.reject(new Error('disk full'));
      replaced.push({ doc: next, tracks });
      shown = next;
      return Promise.resolve(saved);
    },
    // What App does before calling changed
    apply(op: Operation) {
      shown = applyOperation(shown, op).doc;
    },
  };
  const storage = memoryStorage();
  const keychain = { deleteKey: vi.fn(() => Promise.resolve()) };
  const replaceAll = vi.fn<Exclude<SyncDeps['replaceAll'], 'inPlace'>>(() => Promise.resolve());
  const onError = vi.fn<SyncDeps['onError']>();
  let ids = 0;
  const sync = createSync(initial, {
    client: fullClient,
    storage,
    store,
    keychain,
    now: () => later,
    newId: () => `new-${ids++}`,
    replaceAll: inPlace ? 'inPlace' : replaceAll,
    onError,
  });
  const change = (op: Operation) => {
    store.apply(op);
    sync.changed(op);
  };
  return { sync, store, replaced, storage, keychain, replaceAll, onError, change };
}

const confirmedAt = (version: number) => expect.objectContaining({ version });

const sentIds = (send: { mock: { calls: Parameters<Client['send']>[] } }) =>
  send.mock.calls.map(([e]) => e.id);

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

describe('sync controller', () => {
  afterEach(() => {
    fault.onAnswer = false;
    fault.applyLog = false;
  });

  it('changes made during a send go after it, in order', async () => {
    const g1 = goalTime('e1', 3000);
    const g2 = goalTime('e2', 3100);
    const first = deferred<SendAnswer>();
    const send = vi
      .fn<Client['send']>()
      .mockReturnValueOnce(first.promise)
      .mockResolvedValueOnce(applied(5, after(doc, g1, g2)));
    const { sync, change, storage } = setup(empty, { send });

    change(g1);
    change(g2);
    expect(sentIds(send)).toEqual(['new-0']);
    first.resolve(applied(4, after(doc, g1)));
    await sync.syncNow();

    expect(sentIds(send)).toEqual(['new-0', 'new-1']);
    expect(send.mock.calls[1]?.[0].base).toBe(3);
    expect(sync.status()).toEqual({ kind: 'upToDate', at: later });
    expect(stored(storage)?.confirmed.version).toBe(5);
    expect(stored(storage)?.queue).toEqual([]);
  });

  it('sync on open catches up before sending', async () => {
    const other = goalTime('o1', 2900);
    const mine = goalTime('e1', 3000);
    const calls: string[] = [];
    const operations = vi.fn<Client['operations']>(() => {
      calls.push('operations');
      return page([{ version: 4, id: 'other-1', operation: other }]);
    });
    const send = vi.fn<Client['send']>((entry) => {
      calls.push(`send ${entry.id}`);
      return Promise.resolve(applied(5, after(doc, other, mine)));
    });
    const { sync, replaced } = setup(withQueue(mine), { operations, send });

    await sync.syncNow();

    expect(calls).toEqual(['operations', 'send id-0']);
    expect(operations).toHaveBeenCalledWith('gen-1', confirmedAt(3));
    expect(fingerprint(replaced[0]?.doc ?? doc)).toBe(fingerprint(after(doc, other, mine)));
    expect(sync.status()).toEqual({ kind: 'upToDate', at: later });
  });

  it('keeps the last change the server names, for state from before the app kept it', async () => {
    const operations = vi.fn<Client['operations']>().mockResolvedValue({
      operations: [],
      more: false,
      last: 'op-3',
    });
    const { sync, storage } = setup(empty, { operations });
    await sync.syncNow();
    expect(stored(storage)?.confirmed).toMatchObject({ version: 3, last: 'op-3' });
    await sync.syncNow();
    expect(operations.mock.lastCall?.[1]).toMatchObject({ version: 3, last: 'op-3' });
  });

  it("another device's run arrives and is saved through replace", async () => {
    const operations = vi
      .fn<Client['operations']>()
      .mockReturnValueOnce(page([{ version: 4, id: 'other-1', operation: runsOf('r1') }], true))
      .mockReturnValueOnce(page([{ version: 5, id: 'other-2', operation: runsOf('r2') }]));
    const { sync, replaced } = setup(empty, { operations });

    await sync.syncNow();

    expect(operations.mock.calls).toEqual([
      ['gen-1', confirmedAt(3)],
      ['gen-1', confirmedAt(4)],
    ]);
    expect(replaced).toHaveLength(1);
    expect(replaced[0]?.doc.runs.map((r) => r.id).sort()).toEqual(['r1', 'r2']);
    expect(replaced[0]?.tracks).toEqual(
      new Map([
        ['r1', JSON.stringify(track)],
        ['r2', JSON.stringify(track)],
      ]),
    );
    expect(sync.connection()).toEqual(empty.connection);
  });

  it('a start time set on another device is shown', async () => {
    const session = doc.chain?.current.plan.weeks
      .flatMap((w) => w.sessions)
      .find((s) => s.date >= today);
    if (session === undefined) throw new Error('no session left');
    const time = make({
      op: 'setStartTime',
      args: { planId: doc.chain?.currentId ?? 'none', plannedId: session.id, time: '18:00' },
    });
    const { sync, replaced } = setup(empty, {
      operations: () => page([{ version: 4, id: 'other-1', operation: time }]),
    });

    await sync.syncNow();

    expect(replaced.map((r) => r.doc.startTimes)).toEqual([{ [session.id]: '18:00' }]);
  });

  it('a run unlinked on another device no longer waits for its treadmill speeds here', async () => {
    const plan = doc.chain?.current.plan;
    const session = plan?.weeks
      .flatMap((w) => w.sessions)
      .find((x) => x.kind === 'run' && logFor(plan, x.id) === undefined);
    if (session === undefined) throw new Error('example has an open run');
    const recorded = after(
      doc,
      make({ op: 'recordRuns', args: { records: [{ ...recordOf('r1'), date: session.date }] } }),
    );
    const { sync, store, replaced } = setup(
      { ...empty, confirmed: { version: 3, doc: recorded } },
      {
        operations: () =>
          page([
            {
              version: 4,
              id: 'other-1',
              operation: make({
                op: 'linkRun',
                args: { runId: 'r1', sessionId: session.id, moveEntryId: 'm1' },
              }),
            },
            {
              version: 5,
              id: 'other-2',
              operation: make({ op: 'unlinkRun', args: { runId: 'r1' } }),
            },
          ]),
      },
    );

    await sync.syncNow();

    expect(sync.status()).toEqual({ kind: 'upToDate', at: later });
    expect(store.forgetTreadmill.mock.calls).toEqual([['r1']]);
    expect(replaced.at(-1)?.doc.chain?.current.plan.log ?? []).toEqual(plan?.log ?? []);
  });

  it('nothing visible changed, nothing is replaced', async () => {
    const { sync, replaced } = setup(withQueue(goalTime('e1', 3000)), {
      send: () => Promise.resolve(applied(4, after(doc, goalTime('e1', 3000)))),
    });

    await sync.syncNow();

    expect(replaced).toEqual([]);
  });

  describe('re-check', () => {
    const o1 = goalTime('o1', 2900);
    const o2 = goalTime('o2', 2800);
    // The server's plan before the held change; its re-check answer carries the plan after it
    const server = after(doc, o1, o2);
    const g1 = goalTime('e1', 3000);
    const g2 = goalTime('e2', 3200);
    const g3 = goalTime('e3', 3300);

    async function held(client: Partial<Client> = {}) {
      const send = vi
        .fn<Client['send']>()
        .mockResolvedValueOnce({ status: 'recheck', version: 5, document: after(server, g1) });
      const operations = vi
        .fn<Client['operations']>()
        .mockReturnValueOnce(page([]))
        .mockReturnValueOnce(
          page([
            { version: 4, id: 'other-1', operation: o1 },
            { version: 5, id: 'other-2', operation: o2 },
          ]),
        )
        .mockReturnValue(page([]));
      const ctx = setup(withQueue(g1, g2, g3), { send, operations, ...client });
      await ctx.sync.syncNow();
      return { ...ctx, send, operations };
    }

    it('a recheck answer stops sending and reports the label and how many wait', async () => {
      const { sync, send } = await held();

      expect(send).toHaveBeenCalledTimes(1);
      expect(sync.status()).toEqual({
        kind: 'recheck',
        change: { note: { kind: 'goalTime', timeS: 3000 } },
        behind: 2,
      });
    });

    it("a recheck answer catches up, so the preview has the server's plan before the change", async () => {
      const { sync, operations } = await held();

      expect(operations.mock.calls).toEqual([
        ['gen-1', confirmedAt(3)],
        ['gen-1', confirmedAt(3)],
      ]);
      const found = sync.recheck();
      expect(found?.entry).toMatchObject({ id: 'id-0', operation: g1 });
      expect(fingerprint(found?.before ?? doc)).toBe(fingerprint(server));
      expect(found?.after).toEqual(after(server, g1));
    });

    it('apply recheck sends again and then the rest', async () => {
      const { sync, send } = await held();
      send
        .mockResolvedValueOnce(applied(6, after(server, g1)))
        .mockResolvedValueOnce(applied(7, after(server, g1, g2)))
        .mockResolvedValueOnce(applied(8, after(server, g1, g2, g3)));

      await sync.applyRecheck();

      expect(sentIds(send)).toEqual(['id-0', 'new-0', 'id-1', 'id-2']);
      expect(send.mock.calls[1]?.[0]).toMatchObject({
        base: 5,
        expect: fingerprint(after(server, g1)),
      });
      expect(sync.status()).toEqual({ kind: 'upToDate', at: later });
    });

    it('drop recheck rebuilds what is shown and sends the rest', async () => {
      const { sync, send, replaced } = await held();
      send
        .mockResolvedValueOnce(applied(6, after(server, g2)))
        .mockResolvedValueOnce(applied(7, after(server, g2, g3)));

      await sync.dropRecheck();

      expect(fingerprint(replaced.at(-1)?.doc ?? doc)).toBe(fingerprint(after(server, g2, g3)));
      expect(sentIds(send)).toEqual(['id-0', 'id-1', 'id-2']);
      expect(sync.recheck()).toBeUndefined();
      expect(sync.status()).toEqual({ kind: 'upToDate', at: later });
    });

    it.each(['updateServer', 'updateApp', 'invalid'] as const)(
      'stays while a catch-up is answered with %s, so its answer is not lost',
      async (status) => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const { sync, send, operations } = await held();
        operations.mockResolvedValueOnce({ status });
        await sync.syncNow();
        expect(sync.status()).toMatchObject({ kind: 'recheck', behind: 2 });
        expect(sync.recheck()?.entry.id).toBe('id-0');

        // The answer to the recheck asks the server again, and only then shows what is wrong with it
        operations.mockResolvedValueOnce({ status });
        await sync.applyRecheck();
        expect(sync.status().kind).toBe(status === 'invalid' ? 'broken' : status);
        expect(sentIds(send)).toEqual(['id-0']);
        expect(sync.waiting()).toBe(3);

        send.mockResolvedValue({ status: 'offline' });
        await sync.syncNow();
        expect(send.mock.calls.at(-1)?.[0]).toMatchObject({
          id: 'new-0',
          expect: fingerprint(after(server, g1)),
        });
        warn.mockRestore();
      },
    );
  });

  it('a refused change is reported once', async () => {
    const g1 = goalTime('e1', 3000);
    const g2 = goalTime('e2', 3200);
    const send = vi
      .fn<Client['send']>()
      .mockResolvedValueOnce({ status: 'refused', error: { name: 'NoPlanError' } })
      .mockResolvedValueOnce(applied(4, after(doc, g2)));
    const { sync, replaced } = setup(withQueue(g1, g2), { send });

    await sync.syncNow();

    expect(sync.refusals()).toEqual([
      {
        change: { note: { kind: 'goalTime', timeS: 3000 } },
        reason: 'notAllowed',
      },
    ]);
    expect(fingerprint(replaced[0]?.doc ?? doc)).toBe(fingerprint(after(doc, g2)));
    expect(sentIds(send)).toEqual(['id-0', 'id-1']);
    sync.dismissRefusals();
    expect(sync.refusals()).toEqual([]);
  });

  it('a refusal with a problem names it', async () => {
    const { sync } = setup(withQueue(goalTime('e1', 3000)), {
      send: () =>
        Promise.resolve({
          status: 'refused',
          error: { name: 'InvalidRequestError', problem: { code: 'move-race' } },
        }),
    });

    await sync.syncNow();

    expect(sync.refusals()).toEqual([
      { change: { note: { kind: 'goalTime', timeS: 3000 } }, reason: { code: 'move-race' } },
    ]);
  });

  it('401 deletes the key, clears the state and reports disconnected', async () => {
    const send = vi.fn<Client['send']>(() => Promise.resolve({ status: 'unauthorized' }));
    const { sync, storage, keychain, change } = setup(empty, { send });

    change(goalTime('e1', 3000));
    expect(stored(storage)).not.toBeNull();
    await sync.syncNow();

    expect(keychain.deleteKey).toHaveBeenCalledTimes(1);
    expect(stored(storage)).toBeNull();
    expect(sync.status()).toEqual({ kind: 'disconnected', address: 'https://run.example.com' });
    expect(sync.connection()).toBeUndefined();
    change(goalTime('e2', 3100));
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('counts the changes that have not reached the server', async () => {
    const { sync } = setup(withQueue(goalTime('e1', 3000), goalTime('e2', 3100)));
    expect(sync.waiting()).toBe(2);
    await sync.disconnect();
    expect(sync.waiting()).toBe(0);
  });

  it('a retired sync saves nothing, sends nothing and keeps the changes it is told of', async () => {
    const send = vi.fn<Client['send']>();
    const { sync, change, storage, store } = setup(empty, { send });
    const before = store.doc();
    sync.retire();
    const g1 = goalTime('e1', 3000);
    change(g1);
    await sync.syncNow();
    expect(send).not.toHaveBeenCalled();
    expect(storage.getItem(SYNC_KEY)).toBeNull();
    expect(sync.retired()).toEqual([{ op: g1, before, after: store.doc() }]);
  });

  it('disconnect deletes the key and the sync state and keeps what is shown', async () => {
    const { sync, storage, keychain, replaced } = setup(withQueue(goalTime('e1', 3000)));

    await sync.disconnect();

    expect(keychain.deleteKey).toHaveBeenCalledTimes(1);
    expect(stored(storage)).toBeNull();
    expect(replaced).toEqual([]);
    expect(sync.connection()).toBeUndefined();
  });

  it('a failed key delete on disconnect still clears the sync state first', async () => {
    const { sync, storage, keychain, change } = setup(empty, {
      send: () => Promise.resolve({ status: 'offline' }),
    });
    change(goalTime('e1', 3000));
    expect(stored(storage)).not.toBeNull();
    keychain.deleteKey.mockRejectedValueOnce(new Error('keychain'));

    await expect(sync.disconnect()).rejects.toThrow('keychain');

    expect(stored(storage)).toBeNull();
    expect(sync.status()).toEqual({ kind: 'disconnected', address: 'https://run.example.com' });
  });

  it('offline reports waiting with the count', async () => {
    const send = vi.fn<Client['send']>(() => Promise.resolve({ status: 'offline' }));
    const operations = vi
      .fn<Client['operations']>()
      .mockResolvedValueOnce({ status: 'offline' })
      .mockReturnValue(page([]));
    const { sync, storage } = setup(withQueue(goalTime('e1', 3000), goalTime('e2', 3100)), {
      send,
      operations,
    });

    await sync.syncNow();
    expect(send).not.toHaveBeenCalled();
    expect(sync.status()).toEqual({ kind: 'waiting', count: 2, offline: true });

    await sync.syncNow();
    expect(send).toHaveBeenCalledTimes(1);
    expect(sync.status()).toEqual({ kind: 'waiting', count: 2, offline: true });
    expect(stored(storage)).toBeNull();
  });

  describe('a server that is too old', () => {
    const old = { status: 'updateServer' } as const;
    const g1 = goalTime('e1', 3000);
    const serverDoc = after(doc, runsOf('r1'), goalTime('o1', 2900));
    const got = () => Promise.resolve({ generation: 'gen-1', version: 5, doc: serverDoc });
    const download = () => Promise.resolve({ status: 'download' } as const);

    it.each<[string, Partial<Client>]>([
      ['sending', { send: () => Promise.resolve(old) }],
      ['catching up', { operations: () => Promise.resolve(old) }],
      ['downloading', { operations: download, document: () => Promise.resolve(old) }],
      [
        'downloading a track',
        { operations: download, document: got, track: () => Promise.resolve(old) },
      ],
    ])('found while %s asks to update it and keeps the changes', async (_, client) => {
      const { sync, storage, replaceAll } = setup(withQueue(g1), client);
      await sync.syncNow();
      expect(sync.status()).toEqual({ kind: 'updateServer', count: 1 });
      expect(stored(storage)?.queue.map((e) => e.id)).toEqual(['id-0']);
      expect(replaceAll).not.toHaveBeenCalled();
    });

    it('syncs again once it is updated', async () => {
      const operations = vi
        .fn<Client['operations']>()
        .mockResolvedValueOnce(old)
        .mockReturnValue(page([]));
      const send = vi.fn<Client['send']>(() => Promise.resolve(applied(4, after(doc, g1))));
      const { sync } = setup(withQueue(g1), { operations, send });
      await sync.syncNow();
      expect(send).not.toHaveBeenCalled();
      await sync.syncNow();
      expect(sync.status()).toEqual({ kind: 'upToDate', at: later });
    });

    it('tries again when the app opens while a change is on its way to it', async () => {
      const first = deferred<SendAnswer>();
      const send = vi
        .fn<Client['send']>()
        .mockReturnValueOnce(first.promise)
        .mockResolvedValue(applied(4, after(doc, g1)));
      const { sync, change } = setup(empty, { send });
      change(g1);
      const opened = sync.syncNow();
      first.resolve(old);
      await opened;
      expect(sentIds(send)).toEqual(['new-0', 'new-0']);
      expect(sync.status()).toEqual({ kind: 'upToDate', at: later });
    });

    it('out of reach after that reads as offline', async () => {
      const operations = vi
        .fn<Client['operations']>()
        .mockResolvedValueOnce(old)
        .mockResolvedValue({ status: 'offline' });
      const { sync } = setup(withQueue(g1), { operations });
      await sync.syncNow();
      await sync.syncNow();
      expect(sync.status()).toEqual({ kind: 'waiting', count: 1, offline: true });
    });
  });

  it("a sync state that can't be saved stays in memory and is saved on the next change", async () => {
    const send = vi.fn<Client['send']>(() => Promise.resolve({ status: 'offline' }));
    const { sync, storage, change } = setup(empty, { send });

    storage.failing = true;
    change(goalTime('e1', 3000));
    await sync.syncNow();
    expect(stored(storage)).toBeNull();
    expect(sync.status()).toMatchObject({ kind: 'waiting', count: 1 });

    storage.failing = false;
    change(goalTime('e2', 3100));
    expect(stored(storage)?.queue.map((e) => e.id)).toEqual(['new-0', 'new-1']);
  });

  it('download replaces everything and keeps the queue on top', async () => {
    const g1 = goalTime('e1', 3000);
    const mine = runsOf('r2');
    const serverDoc = after(doc, runsOf('r1'), g1, goalTime('o1', 2900));
    const serverTrack: TrackPoint[] = [{ t: 5 } as unknown as TrackPoint];
    const document = vi.fn<Client['document']>(() =>
      Promise.resolve({ generation: 'gen-1', version: 5, doc: serverDoc }),
    );
    const trackOf = vi.fn<Client['track']>(() => Promise.resolve(serverTrack));
    const { sync, replaceAll } = setup(withQueue(g1, mine), {
      // The server's plan differs from what the phone has after g1, so it downloads
      send: vi.fn<Client['send']>().mockResolvedValueOnce(applied(4, serverDoc)),
      document,
      track: trackOf,
    });

    await sync.syncNow();

    expect(trackOf.mock.calls).toEqual([['r1']]);
    expect(replaceAll).toHaveBeenCalledTimes(1);
    const [shown, tracks, state] = replaceAll.mock.calls[0] ?? [];
    expect(fingerprint(shown ?? doc)).toBe(fingerprint(serverDoc));
    expect(shown?.runs.map((r) => r.id).sort()).toEqual(['r1', 'r2']);
    expect(tracks).toEqual(
      new Map([
        ['r1', serverTrack],
        ['r2', track],
      ]),
    );
    expect(state?.()).toMatchObject({
      connection: empty.connection,
      confirmed: { version: 5, doc: serverDoc },
      queue: [expect.objectContaining({ id: 'id-1', operation: mine })],
    });
  });

  it('an applied answer that needed a catch-up still downloads when the plans differ', async () => {
    const g1 = goalTime('e1', 3000);
    const other = goalTime('o1', 2900);
    const serverDoc = after(doc, other, g1, goalTime('o2', 2700));
    const document = vi.fn<Client['document']>(() =>
      Promise.resolve({ generation: 'gen-1', version: 5, doc: serverDoc }),
    );
    const { sync, replaceAll } = setup(withQueue(g1), {
      send: () => Promise.resolve(applied(5, serverDoc)),
      operations: vi
        .fn<Client['operations']>()
        .mockReturnValueOnce(page([]))
        .mockReturnValueOnce(
          page([
            { version: 4, id: 'other-1', operation: other },
            { version: 5, id: 'id-0', operation: g1 },
          ]),
        ),
      document,
    });

    await sync.syncNow();

    expect(document).toHaveBeenCalledTimes(1);
    expect(replaceAll).toHaveBeenCalledTimes(1);
  });

  it('an applied answer that needed a catch-up is compared at its own version', async () => {
    const g1 = goalTime('e1', 3000);
    const other = goalTime('o1', 2900);
    const later2 = goalTime('o2', 2700);
    const document = vi.fn<Client['document']>();
    const { sync } = setup(withQueue(g1), {
      send: () => Promise.resolve(applied(5, after(doc, other, g1))),
      operations: vi
        .fn<Client['operations']>()
        .mockReturnValueOnce(page([]))
        .mockReturnValueOnce(
          page([
            { version: 4, id: 'other-1', operation: other },
            { version: 5, id: 'id-0', operation: g1 },
            // Another device changed the plan after it
            { version: 6, id: 'other-2', operation: later2 },
          ]),
        ),
      document,
    });

    await sync.syncNow();

    expect(document).not.toHaveBeenCalled();
    expect(sync.status()).toEqual({ kind: 'upToDate', at: later });
  });

  it('a broken hold keeps its reason in the status', async () => {
    const { sync } = setup(withQueue(goalTime('e1', 3000)), {
      send: () => Promise.resolve({ status: 'idReused' }),
    });

    await sync.syncNow();

    expect(sync.status()).toEqual({ kind: 'broken', reason: 'idReused' });
  });

  describe('an answer this version cannot read', () => {
    const g1 = goalTime('e1', 3000);
    // Each way a document or an operation reaches the phone
    const ways = (status: 'updateApp' | 'invalid'): [string, Partial<Client>][] => {
      const failing = () => Promise.resolve({ status });
      const download = () => Promise.resolve({ status: 'download' as const });
      const got = { generation: 'gen-1', version: 4, doc: after(emptyDocument, runsOf('r9')) };
      return [
        ['a recheck', { send: failing }],
        ['a catch-up', { operations: failing }],
        ['a download', { operations: download, document: failing }],
        ['a track', { operations: download, document: () => Promise.resolve(got), track: failing }],
      ];
    };

    beforeEach(() => void vi.spyOn(console, 'warn').mockImplementation(() => undefined));
    afterEach(() => void vi.mocked(console.warn).mockRestore());

    it.each(ways('updateApp'))('waits for an update of the app: %s', async (_, client) => {
      const { sync, storage } = setup(withQueue(g1), client);
      await sync.syncNow();
      expect(sync.status()).toEqual({ kind: 'updateApp' });
      const held = stored(storage);
      expect(held?.queue).toHaveLength(1);

      // The updated app starts from what is stored, reads the answer and sends the change
      if (held === null) throw new Error('nothing stored');
      const updated = setup(held, { send: () => Promise.resolve(applied(4, after(doc, g1))) });
      await updated.sync.syncNow();
      expect(updated.sync.status()).toEqual({ kind: 'upToDate', at: later });
    });

    it.each(ways('invalid'))('is broken, and tried again by syncNow: %s', async (_, client) => {
      const { sync, storage } = setup(withQueue(g1), client);
      await sync.syncNow();
      expect(sync.status()).toEqual({ kind: 'broken', reason: 'invalid' });
      const held = stored(storage);

      if (held === null) throw new Error('nothing stored');
      const again = setup(held, { send: () => Promise.resolve(applied(4, after(doc, g1))) });
      await again.sync.syncNow();
      expect(again.sync.status()).toEqual({ kind: 'upToDate', at: later });
    });
  });

  it('a new generation asks which training to keep', async () => {
    const serverDoc = after(emptyDocument, runsOf('r9'));
    const send = vi.fn<Client['send']>(() => Promise.resolve({ status: 'download' }));
    const { sync, replaceAll, change } = setup(withQueue(goalTime('e1', 3000)), {
      send,
      document: () => Promise.resolve({ generation: 'gen-2', version: 1, doc: serverDoc }),
      status: () =>
        Promise.resolve({
          account: 'a',
          generation: 'gen-2',
          version: 1,
          updatedAt: '2026-12-19T08:00:00.000Z',
          minimumClient: '0.1.0',
        }),
    });

    await sync.syncNow();

    const chain = doc.chain;
    if (chain === undefined) throw new Error('example has a plan');
    const { request } = chain.current.plan;
    if (request.kind !== 'race') throw new Error('example is a race plan');
    expect(sync.status()).toEqual({
      kind: 'choose',
      phone: {
        plan: { request: { ...request, race: { ...request.race, goalTimeS: 3000 } }, unit: 'mi' },
        race: request.race.date,
        runs: 0,
        training: true,
      },
      server: { runs: 1, training: true, updatedAt: '2026-12-19T08:00:00.000Z' },
    });
    expect(replaceAll).not.toHaveBeenCalled();
    change(goalTime('e2', 3100));
    await sync.syncNow();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('a catch-up operation the phone cannot apply asks to update Plan Says Run', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const send = vi.fn<Client['send']>();
    const { sync, storage } = setup(withQueue(goalTime('e1', 3000)), {
      operations: () => page([{ version: 4, id: 'other-1', operation: badMove('m1') }]),
      send,
    });

    await sync.syncNow();

    expect(sync.status()).toEqual({ kind: 'updateApp' });
    expect(stored(storage)?.hold).toEqual({ kind: 'updateApp' });
    expect(send).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith(expect.any(String), expect.any(String));
    warn.mockRestore();
  });

  it('a bug while handling an answer stops syncing and is reported, not an app update', async () => {
    fault.onAnswer = true;
    const { sync, storage, onError } = setup(withQueue(goalTime('e1', 3000)), {
      send: () => Promise.resolve(applied(4, after(doc, goalTime('e1', 3000)))),
    });

    await expect(sync.syncNow()).rejects.toThrow('a bug');

    expect(sync.status()).toEqual({ kind: 'stopped' });
    expect(onError).toHaveBeenCalledWith(new TypeError('a bug'));
    expect(stored(storage)?.hold).toBeUndefined();
  });

  it('a bug while applying the log stops syncing and is reported, not an app update', async () => {
    fault.applyLog = true;
    const { sync, storage, onError } = setup(empty, {
      operations: () => page([{ version: 4, id: 'other-1', operation: goalTime('o1', 2900) }]),
    });

    await expect(sync.syncNow()).rejects.toThrow('a bug');

    expect(sync.status()).toEqual({ kind: 'stopped' });
    expect(onError).toHaveBeenCalledWith(new TypeError('a bug'));
    expect(stored(storage)?.hold).toBeUndefined();
  });

  it('a log out of order is a bug and throws', async () => {
    const { sync, onError } = setup(empty, {
      operations: () => page([{ version: 9, id: 'other-1', operation: goalTime('o1', 2900) }]),
    });

    await expect(sync.syncNow()).rejects.toThrow(/does not follow/);
    expect(sync.status()).toEqual({ kind: 'stopped' });
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it('a catch-up cut off partway changes nothing, and the retry saves every track', async () => {
    const operations = vi
      .fn<Client['operations']>()
      .mockReturnValueOnce(page([{ version: 4, id: 'other-1', operation: runsOf('r1') }], true))
      .mockResolvedValueOnce({ status: 'offline' })
      .mockReturnValueOnce(page([{ version: 4, id: 'other-1', operation: runsOf('r1') }], true))
      .mockReturnValueOnce(page([{ version: 5, id: 'other-2', operation: runsOf('r2') }]));
    const { sync, replaced, storage } = setup(empty, { operations });

    await sync.syncNow();
    expect(replaced).toEqual([]);
    expect(stored(storage)).toBeNull();
    expect(sync.status()).toEqual({ kind: 'waiting', count: 0, offline: true });

    await sync.syncNow();
    expect(operations.mock.calls.slice(2)).toEqual([
      ['gen-1', confirmedAt(3)],
      ['gen-1', confirmedAt(4)],
    ]);
    expect(replaced).toHaveLength(1);
    expect([...(replaced[0]?.tracks.keys() ?? [])].sort()).toEqual(['r1', 'r2']);
    expect(stored(storage)?.confirmed.version).toBe(5);
  });

  it('a catch-up stopped by an operation it cannot apply keeps the runs before it', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { sync, replaced } = setup(empty, {
      operations: vi
        .fn<Client['operations']>()
        .mockReturnValueOnce(page([{ version: 4, id: 'other-1', operation: runsOf('r1') }], true))
        .mockReturnValueOnce(page([{ version: 5, id: 'other-2', operation: badMove('m1') }])),
    });

    await sync.syncNow();

    expect(sync.status()).toEqual({ kind: 'updateApp' });
    expect([...(replaced[0]?.tracks.keys() ?? [])]).toEqual(['r1']);
    vi.mocked(console.warn).mockRestore();
  });

  it('a change made while the download replaces everything is kept', async () => {
    const g1 = goalTime('e1', 3000);
    const later2 = goalTime('e2', 3100);
    const serverDoc = after(doc, g1, goalTime('o1', 2900));
    const ctx = setup(withQueue(g1), {
      send: vi
        .fn<Client['send']>()
        .mockResolvedValueOnce(applied(4, serverDoc))
        .mockResolvedValue({ status: 'offline' }),
      document: () => Promise.resolve({ generation: 'gen-1', version: 5, doc: serverDoc }),
    });
    let written: SyncState | undefined;
    ctx.replaceAll.mockImplementation(async (_doc, _tracks, state) => {
      ctx.change(later2);
      await Promise.resolve();
      written = state();
    });

    await ctx.sync.syncNow();

    expect(written?.queue.map((e) => e.operation)).toEqual([later2]);
    expect(stored(ctx.storage)?.queue.map((e) => e.id)).toEqual(['new-0']);
    expect(ctx.sync.status()).toMatchObject({ kind: 'waiting', count: 1 });
  });

  it('a failed replacement keeps the confirmed document the phone still holds', async () => {
    const g1 = goalTime('e1', 3000);
    const later2 = goalTime('e2', 3100);
    const serverDoc = after(doc, g1, goalTime('o1', 2900));
    const ctx = setup(withQueue(g1), {
      send: vi.fn<Client['send']>().mockResolvedValueOnce(applied(4, serverDoc)),
      document: () => Promise.resolve({ generation: 'gen-1', version: 5, doc: serverDoc }),
    });
    ctx.replaceAll.mockImplementation(async () => {
      ctx.change(later2);
      await Promise.resolve();
      throw new Error('disk full');
    });

    await expect(ctx.sync.syncNow()).rejects.toThrow('disk full');

    // g1 was applied before the download
    expect(stored(ctx.storage)?.confirmed.version).toBe(4);
    expect(fingerprint(stored(ctx.storage)?.confirmed.doc ?? serverDoc)).toBe(
      fingerprint(after(doc, g1)),
    );
    expect(stored(ctx.storage)?.queue.map((e) => e.operation)).toEqual([later2]);
    expect(stored(ctx.storage)?.hold).toBeUndefined();
    expect(ctx.sync.status()).toEqual({ kind: 'stopped' });
  });

  describe('a download that replaces in place', () => {
    const g1 = goalTime('e1', 3000);
    const mine = runsOf('r2');
    // The server's plan differs from what is shown after g1, so it is downloaded
    const serverDoc = after(doc, runsOf('r1'), g1, goalTime('o1', 2900));
    const document = () =>
      Promise.resolve({ generation: 'gen-1', version: 5, doc: serverDoc } as const);

    it("shows the server's training without its tracks, and sends the rest of the queue", async () => {
      const send = vi
        .fn<Client['send']>()
        .mockResolvedValueOnce(applied(4, serverDoc))
        .mockResolvedValueOnce(applied(6, after(serverDoc, mine)));
      const ctx = setup(withQueue(g1, mine), { send, document }, true);

      await ctx.sync.syncNow();

      expect(send.mock.calls.map(([e]) => e.id)).toEqual(['id-0', 'id-1']);
      expect(ctx.replaced).toHaveLength(1);
      expect(ctx.replaced[0]?.tracks).toEqual(new Map());
      expect(fingerprint(ctx.store.doc())).toBe(fingerprint(serverDoc));
      expect(
        ctx.store
          .doc()
          .runs.map((r) => r.id)
          .sort(),
      ).toEqual(['r1', 'r2']);
      expect(stored(ctx.storage)).toMatchObject({ confirmed: { version: 6 }, queue: [] });
      expect(ctx.sync.status()).toEqual({ kind: 'upToDate', at: later });
    });

    it('is up to date when nothing else was waiting', async () => {
      const operations = vi
        .fn<Client['operations']>()
        .mockResolvedValueOnce({ status: 'download' });
      const ctx = setup(empty, { operations, document }, true);

      await ctx.sync.syncNow();

      expect(fingerprint(ctx.store.doc())).toBe(fingerprint(serverDoc));
      expect(ctx.sync.status()).toEqual({ kind: 'upToDate', at: later });
    });

    it('keeps and sends a change made while the document comes in', async () => {
      const unit = make({ op: 'setUnit', args: { unit: 'km' } });
      const send = vi
        .fn<Client['send']>()
        .mockResolvedValueOnce(applied(4, serverDoc))
        .mockResolvedValueOnce(applied(6, after(serverDoc, unit)));
      const ctx = setup(
        withQueue(g1),
        {
          send,
          document() {
            ctx.change(unit);
            return document();
          },
        },
        true,
      );

      await ctx.sync.syncNow();

      expect(send.mock.calls.map(([e]) => e.operation)).toEqual([g1, unit]);
      expect(ctx.store.doc().unit).toBe('km');
      expect(fingerprint(ctx.store.doc())).toBe(fingerprint(after(serverDoc, unit)));
      expect(ctx.sync.waiting()).toBe(0);
    });

    it('keeps and sends a change made while the training is saved', async () => {
      const unit = make({ op: 'setUnit', args: { unit: 'km' } });
      const send = vi
        .fn<Client['send']>()
        .mockResolvedValueOnce(applied(4, serverDoc))
        .mockResolvedValueOnce(applied(6, after(serverDoc, unit)));
      const ctx = setup(withQueue(g1), { send, document }, true);
      const { replace } = ctx.store;
      ctx.store.replace = async (...args) => {
        const saved = await replace(...args);
        if (send.mock.calls.length === 1) ctx.change(unit);
        return saved;
      };

      await ctx.sync.syncNow();

      expect(send.mock.calls.map(([e]) => e.operation)).toEqual([g1, unit]);
      expect(ctx.store.doc().unit).toBe('km');
      expect(ctx.sync.waiting()).toBe(0);
    });

    it('reports a waiting change that no longer fits', async () => {
      const send = vi.fn<Client['send']>().mockResolvedValueOnce(applied(4, serverDoc));
      const ctx = setup(withQueue(g1, badMove('e2')), { send, document }, true);
      await ctx.sync.syncNow();
      expect(ctx.sync.refusals()).toMatchObject([{ reason: 'noLongerFits' }]);
      expect(send).toHaveBeenCalledOnce();
      expect(ctx.sync.waiting()).toBe(0);
    });
  });

  describe('a log with a change made by an older engine', () => {
    const old = (op: Operation): Operation => ({ ...op, engineVersion: '0.7.0' });
    const g1 = goalTime('e1', 3000);
    const mine = runsOf('r2');
    // What the older engine made of the log is not what this one would
    const serverDoc = after(doc, runsOf('r1'), g1, goalTime('o1', 2900));
    const document = () =>
      Promise.resolve({ generation: 'gen-1', version: 6, last: 'other-2', doc: serverDoc });
    const logOf = (first: Operation) =>
      vi
        .fn<Client['operations']>()
        .mockReturnValueOnce(page([{ version: 4, id: 'other-1', operation: first }], true))
        // The answer to the phone's first change was lost
        .mockReturnValueOnce(
          page([
            { version: 5, id: 'id-0', operation: old(g1) },
            { version: 6, id: 'other-2', operation: goalTime('o1', 2900) },
          ]),
        );

    it.each<[string, Operation]>([
      ['the first', old(runsOf('r1'))],
      ['a later', runsOf('r1')],
      // An edit of a log that only the older engine put there
      ['one this version refuses, the first', old(badMove('m1'))],
    ])('downloads instead of replaying it, and sends what waits: %s', async (_, first) => {
      const send = vi.fn<Client['send']>().mockResolvedValue(applied(7, after(serverDoc, mine)));
      const operations = logOf(first);
      const ctx = setup(withQueue(g1, mine), { operations, document, send }, true);

      await ctx.sync.syncNow();

      expect(operations.mock.calls).toEqual([
        ['gen-1', confirmedAt(3)],
        ['gen-1', expect.objectContaining({ version: 4, last: 'other-1' })],
      ]);
      expect(sentIds(send)).toEqual(['id-1']);
      expect(send.mock.calls[0]?.[2]).toMatchObject({ version: 6, last: 'other-2' });
      expect(fingerprint(ctx.store.doc())).toBe(fingerprint(serverDoc));
      expect(ctx.sync.status()).toEqual({ kind: 'upToDate', at: later });
      expect(ctx.sync.refusals()).toEqual([]);
    });

    it.each([
      ['the same', ENGINE_VERSION],
      // As text it would sort before this version
      ['a newer', '0.10.0'],
      ['a much newer', '1.0.0'],
    ])('replays a change made by %s engine', async (_, engineVersion) => {
      const other = { ...runsOf('r1'), engineVersion };
      const fetched = vi.fn(document);
      const operations = () => page([{ version: 4, id: 'other-1', operation: other }]);
      const ctx = setup(empty, { operations, document: fetched });

      await ctx.sync.syncNow();

      expect(fetched).not.toHaveBeenCalled();
      expect(ctx.replaceAll).not.toHaveBeenCalled();
      expect(ctx.store.doc().runs.map((x) => x.id)).toEqual(['r1']);
      expect(stored(ctx.storage)?.confirmed).toMatchObject({ version: 4, last: 'other-1' });
      expect(ctx.sync.status()).toEqual({ kind: 'upToDate', at: later });
    });

    it.each([true, false])(
      'downloads once and not on the next sync, in place: %s',
      async (inPlace) => {
        const log = [
          { version: 4, id: 'other-1', operation: old(runsOf('r1')) },
          { version: 5, id: 'other-3', operation: old(g1) },
          { version: 6, id: 'other-2', operation: goalTime('o1', 2900) },
        ];
        const operations = vi.fn<Client['operations']>((_, seen) =>
          page(log.filter((e) => e.version > seen.version)),
        );
        const fetched = vi.fn(document);
        const client = { operations, document: fetched, track: () => Promise.resolve(track) };
        const ctx = setup(empty, client, inPlace);
        await ctx.sync.syncNow();
        // Not in place, the app starts again with the state it was given
        const state = ctx.replaceAll.mock.calls[0]?.[2]();
        const next = inPlace ? ctx : setup(state as SyncState, client);

        await next.sync.syncNow();

        expect(operations.mock.calls.map(([, seen]) => seen.version)).toEqual([3, 6]);
        expect(fetched).toHaveBeenCalledTimes(1);
        expect(next.replaceAll).not.toHaveBeenCalled();
        expect(next.sync.status()).toEqual({ kind: 'upToDate', at: later });
      },
    );

    it('keeps what waits when the download restarts the app', async () => {
      const ctx = setup(withQueue(g1, mine), {
        operations: logOf(old(runsOf('r1'))),
        document,
        track: () => Promise.resolve(track),
      });

      await ctx.sync.syncNow();

      const [shown, , state] = ctx.replaceAll.mock.calls[0] ?? [];
      expect(shown?.runs.map((r) => r.id).sort()).toEqual(['r1', 'r2']);
      expect(state?.()).toMatchObject({
        confirmed: { version: 6, doc: serverDoc },
        queue: [{ id: 'id-1' }],
      });
    });

    it.each<[string, Partial<Client>, boolean]>([
      ['the document does not come', { document: async () => ({ status: 'offline' }) }, true],
      ['the training cannot be replaced', { track: async () => track }, false],
    ])('changes nothing when %s', async (_, client, inPlace) => {
      const initial = withQueue(g1, mine);
      const operations = logOf(old(runsOf('r1')));
      const ctx = setup(initial, { operations, document, ...client }, inPlace);
      ctx.replaceAll.mockRejectedValue(new Error('disk full'));
      const { queue, confirmed } = initial;

      await ctx.sync.syncNow().catch(() => undefined);

      expect(ctx.sync.waiting()).toBe(2);
      expect(stored(ctx.storage) ?? initial).toMatchObject({ queue, confirmed });
    });

    it.each([true, false])(
      'a run unlinked on another device waits no longer, in place: %s',
      async (inPlace) => {
        const unlink = old(make({ op: 'unlinkRun', args: { runId: 'r1' } }));
        const operations = () => page([{ version: 4, id: 'other-1', operation: unlink }]);
        const ctx = setup(
          empty,
          { operations, document, track: () => Promise.resolve(track) },
          inPlace,
        );
        await ctx.sync.syncNow();
        expect(ctx.store.forgetTreadmill.mock.calls).toEqual([['r1']]);
      },
    );
  });

  it('a change made after an error is saved in the queue, and Try again sends it', async () => {
    const e2 = goalTime('e2', 3100);
    const send = vi
      .fn<Client['send']>()
      .mockResolvedValueOnce({ status: 'refused', error: { name: 'NoPlanError' } })
      .mockResolvedValueOnce(applied(4, after(doc, e2)));
    const ctx = setup(empty, { send });
    ctx.store.failing = true;
    ctx.change(goalTime('e1', 3000));
    await vi.waitFor(() => expect(ctx.sync.status()).toEqual({ kind: 'stopped' }));

    ctx.change(e2);
    expect(stored(ctx.storage)?.queue.map((e) => e.operation)).toEqual([e2]);
    expect(send).toHaveBeenCalledTimes(1);

    ctx.store.failing = false;
    await ctx.sync.syncNow();
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1]?.[0].operation).toEqual(e2);
    expect(stored(ctx.storage)?.queue).toEqual([]);
    expect(ctx.sync.status()).toEqual({ kind: 'upToDate', at: later });
  });

  it('an error in a run started by a change stops syncing until Try again, and is reported', async () => {
    const operations = vi.fn<Client['operations']>(() => page([]));
    const ctx = setup(empty, {
      operations,
      send: vi
        .fn<Client['send']>()
        .mockResolvedValueOnce({ status: 'refused', error: { name: 'NoPlanError' } })
        .mockResolvedValueOnce(applied(4, after(doc, goalTime('e2', 3100)))),
    });
    ctx.store.failing = true;

    ctx.change(goalTime('e1', 3000));
    await vi.waitFor(() => expect(ctx.onError).toHaveBeenCalledTimes(1));

    expect(ctx.onError.mock.calls[0]?.[0]).toEqual(new Error('disk full'));
    expect(ctx.sync.status()).toEqual({ kind: 'stopped' });
    // Only for this run of the app: nothing is kept
    expect(stored(ctx.storage)?.hold).toBeUndefined();
    expect(setup(stored(ctx.storage) ?? empty).sync.status()).toEqual({ kind: 'upToDate' });

    // A change meanwhile is queued, not sent
    ctx.change(goalTime('e2', 3100));
    await Promise.resolve();
    expect(operations).toHaveBeenCalledTimes(0);

    ctx.store.failing = false;
    await ctx.sync.syncNow();
    expect(operations).toHaveBeenCalledTimes(1);
    expect(ctx.sync.status()).toEqual({ kind: 'upToDate', at: later });
  });
});
