import { generatePlan, watchWorkout } from '@plansays/engine';
import type { IsoDate, RunRecord, RunSession } from '@plansays/engine';
import {
  applyOperation,
  emptyDocument,
  makeOperation,
  rebuildNext,
  newChainState,
} from '@plansays/training';
import type { ImportInput, OperationBody, SentEntry, TrainingDocument } from '@plansays/training';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fixturePlans } from '../test/plans';
import { ACTIVITIES_KEY } from './activityStore';
import { ARCHIVE_KEY, archiveKey } from './archiveStore';
import { FITNESS_KEY, FITNESS_REJECTED_KEY } from './fitnessLog';
import { HR_KEY } from './hrSetting';
import { IMPORT_KEY } from './import/importState';
import { PLAN_KEY, saveChain } from './planStore';
import { RUN_SUMMARIES_KEY } from './runStore';
import { flushStorage, holdStorage, readWriteStorage, storageHeld, trackStore } from './storage';
import { START_TIMES_KEY, START_TIMES_REJECTED_KEY } from './startTimeStore';
import type { TrackStore } from './trackStore';
import { createTrainingStore, loadTrainingDocument } from './trainingStore';
import type { RunsOperation } from './trainingStore';
import { UNIT_KEY } from './unit';
import { SENT_KEY } from './watch/sync';

// Records every write, in order; a key in `failing` is refused as a full disk refuses it
const memoryStorage = (entries: Record<string, string> = {}) => {
  const data = new Map(Object.entries(entries));
  const writes: string[] = [];
  const failing = new Set<string>();
  return {
    data,
    writes,
    failing,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (failing.has(k)) return false;
      writes.push(k);
      data.set(k, v);
      return true;
    },
    removeItem: (k: string) => void data.delete(k),
  };
};

type Memory = ReturnType<typeof memoryStorage>;

// Writes go into the storage's write list as `track:<id>`; a track in `failing` can be neither
// written nor removed
const memoryTracks = (storage: Memory) => {
  const files = new Map<string, string>();
  const failing = new Set<string>();
  const tracks: TrackStore = {
    read: async (id) => files.get(id),
    async write(id, data) {
      await Promise.resolve();
      if (failing.has(id)) throw new Error(`Could not write the track ${id}`);
      storage.writes.push(`track:${id}`);
      files.set(id, data);
    },
    async remove(id) {
      await Promise.resolve();
      if (failing.has(id)) throw new Error(`Could not remove the track ${id}`);
      storage.writes.push(`remove:${id}`);
      files.delete(id);
    },
    list: async () => [...files.keys()],
  };
  return { files, failing, tracks };
};

const race = fixturePlans.benchmark;
const START = race.request.startDate;
const AFTER_RACE: IsoDate = '2027-01-25';
const AT = '2026-12-20T08:00:00.000Z';

const op = (body: OperationBody, today: IsoDate = START) =>
  makeOperation(body, { today, at: AT }, []);
const runsOp = (body: Extract<OperationBody, { op: RunsOperation['op'] }>) =>
  op(body) as RunsOperation;
const startPlan = op({ op: 'startPlan', args: { request: race.request, id: 'c1', unit: 'km' } });
const advance = op({ op: 'advance', args: {} }, AFTER_RACE);
const session = race.weeks.flatMap((w) => w.sessions)[0];
if (session === undefined) throw new Error('the plan has no sessions');
const timeOp = (time?: string) =>
  op({
    op: 'setStartTime',
    args: { planId: 'c1', plannedId: session.id, ...(time !== undefined && { time }) },
  });
const setHr = op({ op: 'setHr', args: { setting: { maxHr: 190 } } });

function setUp(
  initial: TrainingDocument = emptyDocument,
  fitnessWritable = true,
  flush: (keys: readonly string[]) => Promise<void> = () => Promise.resolve(),
) {
  const storage = memoryStorage();
  const tracks = memoryTracks(storage);
  const store = createTrainingStore(initial, {
    storage,
    tracks: () => tracks.tracks,
    flush,
    fitnessWritable,
    fitnessStored: true,
    held: () => false,
  });
  return { storage, tracks, store };
}

// A store whose plan is saved, with the writes so far cleared
function started(flush?: (keys: readonly string[]) => Promise<void>) {
  const s = setUp(emptyDocument, true, flush);
  s.store.dispatch(startPlan);
  s.storage.writes.length = 0;
  return s;
}

const before = (writes: readonly string[], a: string, b: string) => {
  expect(writes).toContain(a);
  expect(writes).toContain(b);
  expect(writes.indexOf(a)).toBeLessThan(writes.indexOf(b));
};

const runRecord = (id: string, end: string): RunRecord => ({
  id,
  source: { bundleId: 'com.apple.health' },
  start: end,
  end,
  date: end.slice(0, 10),
  location: 'outdoor',
  distanceM: 5000,
  movingS: 1500,
  elapsedS: 1600,
  track: [{ t: 60, d: 200 }],
});

// The first run of the plan, run on its day and found with the watch's workout
function importOfFirstRun(): ImportInput {
  const session = race.weeks
    .flatMap((w) => w.sessions)
    .find((s): s is RunSession => s.kind === 'run') as RunSession;
  const workout = watchWorkout(session, 'outdoor', 'km');
  return {
    runs: [
      {
        workoutId: 'w1',
        planId: 'plan-w1',
        source: { bundleId: 'com.apple.health', name: 'Health' },
        start: `${session.date}T11:00:00.000Z`,
        end: `${session.date}T12:00:00.000Z`,
        indoor: false,
        distanceM: 5000,
        movingS: 1500,
        elapsedS: 1600,
        steps: [],
        track: [{ t: 60, d: 200 }],
        date: session.date,
      },
    ],
    unreadable: [],
    sent: { 'plan-w1': { plannedId: session.id, workout } },
    recordOnly: false,
    fromWatch: [],
    treadmill: [],
    efforts: [],
    moveEntryId: 'm1',
  };
}

describe('createTrainingStore', () => {
  it('saves the chain and the fitness log after a plan change', () => {
    const { storage, store } = setUp();
    const result = store.dispatch(startPlan);
    expect(result).toEqual({
      outcome: { kind: 'none' },
      saved: true,
      archiveFailed: false,
      logUnsaved: false,
    });
    expect(storage.writes).toEqual([PLAN_KEY, FITNESS_KEY, UNIT_KEY]);
    expect(JSON.parse(storage.data.get(FITNESS_KEY) ?? '')).toEqual(store.doc().fitness);
    expect(store.doc().chain?.currentId).toBe('c1');
  });

  it('publishes the new document to its listeners', () => {
    const { store } = setUp();
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);
    store.dispatch(startPlan);
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
    store.dispatch(setHr);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.doc().hr).toEqual({ maxHr: 190 });
  });

  it('writes archive entries before the chain on advance', () => {
    const { storage, store } = started();
    const result = store.dispatch(advance);
    expect(result.saved).toBe(true);
    expect(storage.writes).toEqual([archiveKey('c1'), ARCHIVE_KEY, PLAN_KEY, FITNESS_KEY]);
  });

  it('when an archive write fails, keeps the advanced document, leaves the stored chain as it was, reports archiveFailed', () => {
    const { storage, store } = started();
    const stored = storage.data.get(PLAN_KEY);
    storage.failing.add(archiveKey('c1'));
    const result = store.dispatch(advance);
    expect(result).toMatchObject({ saved: false, archiveFailed: true, logUnsaved: true });
    expect(store.doc().chain?.current.plan.request.kind).toBe('recovery');
    expect(store.doc().pastPlans.map((e) => e.id)).toEqual(['c1']);
    expect(storage.data.get(PLAN_KEY)).toBe(stored);
    expect(storage.writes).toEqual([]);
  });

  it('retries the dirty keys at the next dispatch', () => {
    const { storage, store } = started();
    storage.failing.add(archiveKey('c1'));
    store.dispatch(advance);
    storage.failing.clear();
    const result = store.dispatch(setHr);
    expect(result).toMatchObject({ saved: true, archiveFailed: false, logUnsaved: false });
    expect(storage.writes).toEqual([archiveKey('c1'), ARCHIVE_KEY, PLAN_KEY, FITNESS_KEY, HR_KEY]);
    expect(JSON.parse(storage.data.get(PLAN_KEY) ?? '').currentId).toBe(
      store.doc().chain?.currentId,
    );
  });

  it('does not write the fitness log when the chain failed', () => {
    const { storage, store } = setUp();
    storage.failing.add(PLAN_KEY);
    const result = store.dispatch(startPlan);
    expect(result).toMatchObject({ saved: false, archiveFailed: false, logUnsaved: true });
    expect(storage.writes).toEqual([UNIT_KEY]);
  });

  it('reports a fitness log it could not write only as logUnsaved', () => {
    const { storage, store } = setUp();
    storage.failing.add(FITNESS_KEY);
    const result = store.dispatch(startPlan);
    expect(result).toMatchObject({ saved: true, archiveFailed: false, logUnsaved: true });
    expect(storage.writes).toEqual([PLAN_KEY, UNIT_KEY]);
  });

  it('never writes a log that is not writable, and reports it unsaved', () => {
    const { storage, store } = setUp(emptyDocument, false);
    const result = store.dispatch(startPlan);
    expect(result).toMatchObject({ saved: true, logUnsaved: true });
    expect(storage.writes).toEqual([PLAN_KEY, UNIT_KEY]);
  });

  it('writes tracks before summaries, and the import state before the chain', async () => {
    const { storage, store } = started();
    const result = await store.dispatchRuns(runsOp({ op: 'importRuns', args: importOfFirstRun() }));
    expect(result.outcome.kind).toBe('import');
    expect(result.saved).toBe(true);
    const { writes } = storage;
    before(writes, 'track:w1', RUN_SUMMARIES_KEY);
    before(writes, RUN_SUMMARIES_KEY, IMPORT_KEY);
    before(writes, IMPORT_KEY, PLAN_KEY);
    expect(store.doc().runs.map((r) => r.id)).toEqual(['w1']);
  });

  it('when a track cannot be written, writes neither its summary nor the chain, and retries them', async () => {
    const { storage, tracks, store } = started();
    tracks.failing.add('w1');
    const result = await store.dispatchRuns(runsOp({ op: 'importRuns', args: importOfFirstRun() }));
    expect(result.saved).toBe(false);
    expect(storage.writes).toEqual([]);
    expect(store.doc().runs.map((r) => r.id)).toEqual(['w1']);
    tracks.failing.clear();
    const retried = await store.dispatchRuns(runsOp({ op: 'recordRuns', args: { records: [] } }));
    expect(retried.saved).toBe(true);
    expect(storage.writes).toEqual([
      'track:w1',
      RUN_SUMMARIES_KEY,
      IMPORT_KEY,
      PLAN_KEY,
      FITNESS_KEY,
    ]);
  });

  it('after a failed track write, a later change writes neither the import state nor the chain', async () => {
    const { storage, tracks, store } = started();
    tracks.failing.add('w1');
    await store.dispatchRuns(runsOp({ op: 'importRuns', args: importOfFirstRun() }));
    const during = store.dispatch(setHr);
    expect(during.saved).toBe(false);
    expect(storage.writes).toEqual([HR_KEY]);
    tracks.failing.clear();
    storage.writes.length = 0;
    const retried = await store.dispatchRuns(runsOp({ op: 'recordRuns', args: { records: [] } }));
    expect(retried.saved).toBe(true);
    expect(storage.writes).toEqual([
      'track:w1',
      RUN_SUMMARIES_KEY,
      IMPORT_KEY,
      PLAN_KEY,
      FITNESS_KEY,
    ]);
  });

  it('a change made while a track cannot be written leaves the plan unwritten', async () => {
    const { storage, tracks, store } = started();
    tracks.failing.add('w1');
    const saving = store.dispatchRuns(runsOp({ op: 'importRuns', args: importOfFirstRun() }));
    store.dispatch(op({ op: 'dismissGoal', args: {} }));
    expect((await saving).saved).toBe(false);
    expect(storage.writes).toEqual([]);
  });

  it.each([RUN_SUMMARIES_KEY, IMPORT_KEY])(
    'a change made while %s misses the disk leaves the plan unwritten',
    async (key) => {
      const { storage, store } = started(async (keys) => {
        if (keys.includes(key)) throw new Error('Could not save');
      });
      const saving = store.dispatchRuns(runsOp({ op: 'importRuns', args: importOfFirstRun() }));
      store.dispatch(op({ op: 'dismissGoal', args: {} }));
      await expect(saving).rejects.toThrow('Could not save');
      expect(store.dispatch(setHr).saved).toBe(false);
      expect(storage.writes).not.toContain(PLAN_KEY);
    },
  );

  it('a change made as a run save finishes writes the chain itself', async () => {
    const { storage, store } = started();
    let during: ReturnType<typeof store.dispatch> | undefined;
    const saving = store
      .dispatchRuns(runsOp({ op: 'recordRuns', args: { records: [] } }))
      .then((r) => r);
    void saving.then(() => {
      during = store.dispatch(op({ op: 'dismissGoal', args: {} }));
    });
    await saving;
    await Promise.resolve();
    expect(during?.saved).toBe(true);
    expect(JSON.parse(storage.data.get(PLAN_KEY) ?? '').goalDismissed).toBe(true);
  });

  it('removes the summaries of deleted runs before their tracks', async () => {
    const { storage, tracks, store } = started();
    await store.dispatchRuns(
      runsOp({
        op: 'recordRuns',
        args: { records: [runRecord('r1', '2026-12-01T08:00:00.000Z')] },
      }),
    );
    expect(tracks.files.has('r1')).toBe(true);
    storage.writes.length = 0;
    const result = await store.dispatchRuns(runsOp({ op: 'deleteRuns', args: { ids: ['r1'] } }));
    expect(result.saved).toBe(true);
    before(storage.writes, RUN_SUMMARIES_KEY, 'remove:r1');
    expect(JSON.parse(storage.data.get(RUN_SUMMARIES_KEY) ?? '')).toEqual([]);
    expect(tracks.files.has('r1')).toBe(false);
  });

  it('a change made while runs are being saved waits for them before the chain', async () => {
    const { storage, store } = started();
    const saving = store.dispatchRuns(runsOp({ op: 'importRuns', args: importOfFirstRun() }));
    const during = store.dispatch(op({ op: 'dismissGoal', args: {} }));
    expect(during.saved).toBe(true);
    expect(storage.writes).not.toContain(PLAN_KEY);
    await saving;
    before(storage.writes, RUN_SUMMARIES_KEY, PLAN_KEY);
    expect(JSON.parse(storage.data.get(PLAN_KEY) ?? '').goalDismissed).toBe(true);
  });

  it('reports overlapping run saves unsaved when a later one fails', async () => {
    const { tracks, store } = started();
    tracks.failing.add('r2');
    const first = store.dispatchRuns(runsOp({ op: 'importRuns', args: importOfFirstRun() }));
    const second = store.dispatchRuns(
      runsOp({
        op: 'recordRuns',
        args: { records: [runRecord('r2', '2026-12-01T08:00:00.000Z')] },
      }),
    );
    expect((await first).saved).toBe(false);
    expect((await second).saved).toBe(false);
  });

  it('resolves overlapping run saves once the import state and the chain are written', async () => {
    const { storage, store } = started();
    const writtenBy = (saving: Promise<{ saved: boolean }>) =>
      saving.then(({ saved }) => ({ saved, writes: [...storage.writes] }));
    const [first, second] = await Promise.all([
      writtenBy(store.dispatchRuns(runsOp({ op: 'importRuns', args: importOfFirstRun() }))),
      writtenBy(
        store.dispatchRuns(
          runsOp({
            op: 'recordRuns',
            args: { records: [runRecord('r2', '2026-12-01T08:00:00.000Z')] },
          }),
        ),
      ),
    ]);
    for (const { saved, writes } of [first, second]) {
      expect(saved).toBe(true);
      expect(writes).toContain(IMPORT_KEY);
      expect(writes).toContain(PLAN_KEY);
    }
  });

  it.each([RUN_SUMMARIES_KEY, IMPORT_KEY])(
    'holds the chain back while %s did not reach the disk, and writes it first on the retry',
    async (key) => {
      let failing = true;
      const { storage, store } = started(async (keys) => {
        if (failing && keys.includes(key)) throw new Error(`Could not save ${key}`);
      });
      await expect(
        store.dispatchRuns(runsOp({ op: 'importRuns', args: importOfFirstRun() })),
      ).rejects.toThrow(key);
      storage.writes.length = 0;
      expect(store.dispatch(op({ op: 'dismissGoal', args: {} })).saved).toBe(false);
      expect(storage.writes).not.toContain(PLAN_KEY);

      failing = false;
      const retried = await store.dispatchRuns(runsOp({ op: 'recordRuns', args: { records: [] } }));
      expect(retried.saved).toBe(true);
      before(storage.writes, key, PLAN_KEY);
      expect(JSON.parse(storage.data.get(PLAN_KEY) ?? '').goalDismissed).toBe(true);
    },
  );

  it('leaves a track it could not remove behind, holds nothing back and removes it later', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { tracks, store } = started();
    await store.dispatchRuns(
      runsOp({
        op: 'recordRuns',
        args: { records: [runRecord('r1', '2026-12-01T08:00:00.000Z')] },
      }),
    );
    tracks.failing.add('r1');
    const deleted = await store.dispatchRuns(runsOp({ op: 'deleteRuns', args: { ids: ['r1'] } }));
    expect(deleted.saved).toBe(true);
    expect(warn).toHaveBeenCalledWith('Could not remove the track of run r1', expect.any(Error));
    expect(tracks.files.has('r1')).toBe(true);
    expect(store.dispatch(setHr).saved).toBe(true);

    tracks.failing.clear();
    expect(store.dispatch(op({ op: 'dismissGoal', args: {} })).saved).toBe(true);
    await vi.waitFor(() => expect(tracks.files.has('r1')).toBe(false));
  });

  describe('unlinking a run that waited for its treadmill speeds', () => {
    const { runs, sent } = importOfFirstRun();
    const [found] = runs;
    if (!found || sent === 'unreadable') throw new Error('expected a found run');
    const waiting = (workoutId: string) => ({
      planId: 'c1',
      plannedId: `planned-${workoutId}`,
      date: found.date,
      workoutId,
    });
    const both = JSON.stringify({ fromWatch: [], treadmill: [waiting('w1'), waiting('w2')] });
    const unlink = op({ op: 'unlinkRun', args: { runId: 'w1' } }, found.date);
    const stored = (storage: Memory) =>
      JSON.parse(storage.data.get(IMPORT_KEY) ?? 'null').treadmill;

    it('drops it from the stored import state, before the plan', async () => {
      const { storage, store } = started();
      await store.dispatchRuns(runsOp({ op: 'importRuns', args: importOfFirstRun() }));
      storage.data.set(IMPORT_KEY, both);
      storage.writes.length = 0;
      expect(store.dispatch(unlink).saved).toBe(true);
      expect(stored(storage)).toEqual([waiting('w2')]);
      before(storage.writes, IMPORT_KEY, PLAN_KEY);
    });

    it('drops it when another device unlinked it', async () => {
      const { storage, store } = started();
      storage.data.set(IMPORT_KEY, both);
      store.forgetTreadmill('w1');
      expect(stored(storage)).toEqual([waiting('w2')]);
      storage.writes.length = 0;
      store.forgetTreadmill('w1');
      expect(storage.writes).toEqual([]);
    });

    it('writes no import state for a run that did not wait', async () => {
      const { storage, store } = started();
      await store.dispatchRuns(runsOp({ op: 'importRuns', args: importOfFirstRun() }));
      storage.writes.length = 0;
      store.dispatch(unlink);
      expect(storage.writes).not.toContain(IMPORT_KEY);
    });

    it('is saved when it is unlinked while an import state reaches the disk', async () => {
      let unlinkNow: (() => void) | undefined;
      const { storage, store } = started(async (keys) => {
        if (keys.includes(IMPORT_KEY)) unlinkNow?.();
      });
      await store.dispatchRuns(runsOp({ op: 'importRuns', args: importOfFirstRun() }));
      unlinkNow = () => {
        unlinkNow = undefined;
        store.dispatch(unlink);
      };
      const args = {
        ...importOfFirstRun(),
        runs: [],
        sent: {},
        treadmill: [waiting('w1'), waiting('w2')],
      };
      const result = await store.dispatchRuns(runsOp({ op: 'importRuns', args }));
      expect(result.saved).toBe(true);
      expect(stored(storage)).toEqual([waiting('w2')]);
      expect(store.unsavedImport()).toBeUndefined();
      expect(JSON.parse(storage.data.get(PLAN_KEY) ?? '').plan).not.toHaveProperty('log');
    });
  });

  describe('a moved run that a change of days gives another planned day', () => {
    const today = '2026-12-01';
    const [was, now] = ['2026-12-07-run-1', '2026-12-12-run-1'];
    const entry = (id: string) => ({ id, note: { kind: 'easeBackIn' } }) as const;
    const move = op(
      {
        op: 'moveSession',
        args: { sessionId: was, toDate: '2026-12-06' },
        entry: entry('e1'),
      },
      today,
    );
    const days = {
      availableDays: ['mon', 'tue', 'thu', 'sat'],
      longRunDay: 'sat',
      runsPerWeek: 4,
    } as const;
    const change = op(
      {
        op: 'changeDays',
        args: { change: { from: '2026-12-07', days } },
        entry: entry('e2'),
      },
      today,
    );
    const { workout } = (importOfFirstRun().sent as Record<string, SentEntry>)[
      'plan-w1'
    ] as SentEntry;
    const item = (plannedId: string) => ({ plannedId, workoutId: 'w1', date: '2026-12-06' });
    const entryOf = { sessionId: '2026-12-06-run-1', date: '2026-12-06', status: 'done' };
    const notes = (id: string) => ({
      fromWatch: [{ ...item(id), entry: entryOf }],
      treadmill: [
        { ...item(id), planId: 'c1' },
        { ...item(was), planId: 'other' },
      ],
    });
    const sent = (id: string) => ({
      a: { plannedId: id, workout, language: 'en' },
      b: { plannedId: '2026-12-08-run-1', workout, language: 'en' },
    });
    const read = (storage: Memory, key: string) => JSON.parse(storage.data.get(key) ?? 'null');

    it('takes its import notes and sent workouts with it, and back on undo', () => {
      const { storage, store } = started();
      store.dispatch(move);
      storage.data.set(IMPORT_KEY, JSON.stringify(notes(was)));
      storage.data.set(SENT_KEY, JSON.stringify(sent(was)));
      store.dispatch(change);
      expect(read(storage, IMPORT_KEY)).toEqual(notes(now));
      expect(read(storage, SENT_KEY)).toEqual(sent(now));
      store.dispatch(op({ op: 'undo', args: { entryId: 'e2' } }, today));
      expect(read(storage, IMPORT_KEY)).toEqual(notes(was));
      expect(read(storage, SENT_KEY)).toEqual(sent(was));
    });

    it('takes them with it when the change comes from another device', async () => {
      const { storage, store } = started();
      store.dispatch(move);
      storage.data.set(IMPORT_KEY, JSON.stringify(notes(was)));
      storage.data.set(SENT_KEY, JSON.stringify(sent(was)));
      await store.replace(applyOperation(store.doc(), change).doc, new Map());
      expect(read(storage, IMPORT_KEY)).toEqual(notes(now));
      expect(read(storage, SENT_KEY)).toEqual(sent(now));
    });

    it('writes neither after a move', () => {
      const { storage, store } = started();
      storage.data.set(IMPORT_KEY, JSON.stringify(notes(was)));
      storage.data.set(SENT_KEY, JSON.stringify(sent(was)));
      storage.writes.length = 0;
      store.dispatch(move);
      expect(storage.writes).not.toContain(IMPORT_KEY);
      expect(storage.writes).not.toContain(SENT_KEY);
    });
  });

  it('writes a log seeded at launch when asked to save what is left', () => {
    const loaded = loadTrainingDocument(
      memoryStorage({
        [PLAN_KEY]: JSON.stringify({
          version: 3,
          currentId: 'c1',
          fallback: false,
          goalDismissed: false,
          plan: race,
          history: [],
        }),
      }),
      START,
    );
    const { storage, store } = setUp(loaded.doc);
    const seeded = createTrainingStore(loaded.doc, {
      storage,
      tracks: () => memoryTracks(storage).tracks,
      flush: () => Promise.resolve(),
      fitnessWritable: loaded.fitnessWritable,
      fitnessStored: loaded.fitnessStored,
      held: () => false,
    });
    expect(store.saveDirty().saved).toBe(true);
    expect(storage.writes).toEqual([]);
    expect(seeded.saveDirty()).toEqual({ saved: true, archiveFailed: false, logUnsaved: false });
    expect(storage.writes).toEqual([FITNESS_KEY]);
  });

  it('puts a race result given in the recovery on its past plan, without holding the chain back', () => {
    const { storage, store } = started();
    store.dispatch(advance);
    storage.writes.length = 0;
    storage.failing.add(archiveKey('c1'));
    const raceDay = race.request.kind === 'race' ? race.request.race.date : START;
    const result = { distanceM: 10000, timeS: 3000, date: raceDay };
    const setResult = op({ op: 'setRaceResult', args: { result } }, AFTER_RACE);
    const failed = store.dispatch(setResult);
    expect(failed).toMatchObject({ saved: false, archiveFailed: true });
    expect(storage.writes).toContain(PLAN_KEY);
    storage.failing.clear();
    storage.writes.length = 0;
    expect(store.dispatch(setHr).saved).toBe(true);
    expect(storage.writes).toEqual([archiveKey('c1'), HR_KEY]);
    expect(JSON.parse(storage.data.get(archiveKey('c1')) ?? '').raceResult.date).toBe(raceDay);
  });

  it('saves recorded and deleted activities', () => {
    const { storage, store } = started();
    const hike = {
      id: 'a1',
      source: { bundleId: 'com.apple.health' },
      start: '2026-12-01T08:00:00.000Z',
      end: '2026-12-01T09:00:00.000Z',
      date: '2026-12-01',
      type: 'hike' as const,
      durationS: 3600,
    };
    expect(store.dispatch(op({ op: 'recordActivities', args: { records: [hike] } })).saved).toBe(
      true,
    );
    expect(JSON.parse(storage.data.get(ACTIVITIES_KEY) ?? '')).toEqual([hike]);
    store.dispatch(op({ op: 'deleteActivities', args: { ids: ['a1'] } }));
    expect(JSON.parse(storage.data.get(ACTIVITIES_KEY) ?? '')).toEqual([]);
  });

  it('saves a start time, which a reload has, and removes the key with the last one', () => {
    const { storage, store } = started();
    expect(store.dispatch(timeOp('18:00')).saved).toBe(true);
    expect(storage.writes).toEqual([START_TIMES_KEY]);
    expect(loadTrainingDocument(storage, START).doc.startTimes).toEqual({ [session.id]: '18:00' });
    expect(store.dispatch(timeOp()).saved).toBe(true);
    expect(storage.data.has(START_TIMES_KEY)).toBe(false);
    expect(loadTrainingDocument(storage, START).doc).not.toHaveProperty('startTimes');
  });

  it('reports a start time it could not write, and writes it with the next change', () => {
    const { storage, store } = started();
    storage.failing.add(START_TIMES_KEY);
    expect(store.dispatch(timeOp('18:00')).saved).toBe(false);
    expect(store.savedButArchive()).toBe(false);
    storage.failing.clear();
    expect(store.dispatch(setHr).saved).toBe(true);
    expect(JSON.parse(storage.data.get(START_TIMES_KEY) ?? '')).toEqual({ [session.id]: '18:00' });
  });

  it('keeps the stored start times as long as the stored plan is the one they belong to', () => {
    const { storage, store } = started();
    store.dispatch(timeOp('18:00'));
    storage.failing.add(archiveKey('c1'));
    const other = op({ op: 'startPlan', args: { request: race.request, id: 'c2', unit: 'km' } });
    expect(store.dispatch(other).saved).toBe(false);
    expect(store.doc()).not.toHaveProperty('startTimes');
    expect(storage.data.has(START_TIMES_KEY)).toBe(true);
    storage.failing.clear();
    expect(store.saveDirty().saved).toBe(true);
    expect(storage.data.has(START_TIMES_KEY)).toBe(false);
  });

  it('copies start times it cannot read aside before the first new one replaces them', () => {
    const { storage, store } = started();
    storage.data.set(START_TIMES_KEY, 'not json');
    store.dispatch(setHr);
    expect(storage.data.get(START_TIMES_KEY)).toBe('not json');
    expect(store.dispatch(timeOp('18:00')).saved).toBe(true);
    expect(storage.data.get(START_TIMES_REJECTED_KEY)).toBe('not json');
    expect(JSON.parse(storage.data.get(START_TIMES_KEY) ?? '')).toEqual({ [session.id]: '18:00' });
  });

  it('never overwrites start times it could not copy aside, and reports the new one unsaved', () => {
    const { storage, store } = started();
    storage.data.set(START_TIMES_KEY, 'not json');
    storage.failing.add(START_TIMES_REJECTED_KEY);
    expect(store.dispatch(timeOp('18:00')).saved).toBe(false);
    expect(store.dispatch(timeOp()).saved).toBe(false);
    expect(storage.data.get(START_TIMES_KEY)).toBe('not json');
    storage.failing.clear();
    expect(store.dispatch(timeOp('18:00')).saved).toBe(true);
    expect(storage.data.get(START_TIMES_REJECTED_KEY)).toBe('not json');
  });

  it('replace saves the start times of the new document', async () => {
    const { storage, store } = started();
    const next = applyOperation(store.doc(), timeOp('18:00')).doc;
    expect((await store.replace(next, new Map())).saved).toBe(true);
    expect(JSON.parse(storage.data.get(START_TIMES_KEY) ?? '')).toEqual(next.startTimes);
  });

  it('replace saves a run added by catch-up with its track', async () => {
    const { storage, tracks, store } = started();
    const record = runRecord('r1', '2026-12-01T08:00:00.000Z');
    const next = applyOperation(
      store.doc(),
      runsOp({ op: 'recordRuns', args: { records: [record] } }),
    ).doc;
    const result = await store.replace(next, new Map([['r1', JSON.stringify(record.track)]]));
    expect(result.saved).toBe(true);
    before(storage.writes, 'track:r1', RUN_SUMMARIES_KEY);
    expect(tracks.files.get('r1')).toBe(JSON.stringify(record.track));
    expect(JSON.parse(storage.data.get(RUN_SUMMARIES_KEY) ?? '')).toEqual(next.runs);
    expect(store.doc()).toBe(next);
  });

  it('replace removes a run deleted on the server and its track', async () => {
    const { storage, tracks, store } = started();
    await store.dispatchRuns(
      runsOp({
        op: 'recordRuns',
        args: { records: [runRecord('r1', '2026-12-01T08:00:00.000Z')] },
      }),
    );
    storage.writes.length = 0;
    const next = applyOperation(store.doc(), op({ op: 'deleteRuns', args: { ids: ['r1'] } })).doc;
    const result = await store.replace(next, new Map());
    expect(result.saved).toBe(true);
    before(storage.writes, RUN_SUMMARIES_KEY, 'remove:r1');
    expect(JSON.parse(storage.data.get(RUN_SUMMARIES_KEY) ?? '')).toEqual([]);
    expect(tracks.files.has('r1')).toBe(false);
  });

  it("replace saves a changed plan and fitness log in today's order", async () => {
    const { storage, store } = started();
    const listener = vi.fn();
    store.subscribe(listener);
    const next = applyOperation(store.doc(), advance).doc;
    const result = await store.replace(next, new Map());
    expect(result).toEqual({ saved: true, archiveFailed: false, logUnsaved: false });
    expect(storage.writes).toEqual([archiveKey('c1'), ARCHIVE_KEY, PLAN_KEY, FITNESS_KEY]);
    expect(JSON.parse(storage.data.get(FITNESS_KEY) ?? '')).toEqual(next.fitness);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('replace removes the plan, the unit and a past plan the new document lacks', async () => {
    const { storage, store } = started();
    store.dispatch(advance);
    expect(storage.data.has(archiveKey('c1'))).toBe(true);
    const result = await store.replace(emptyDocument, new Map());
    expect(result).toEqual({ saved: true, archiveFailed: false, logUnsaved: false });
    expect(storage.data.has(PLAN_KEY)).toBe(false);
    expect(storage.data.has(UNIT_KEY)).toBe(false);
    expect(storage.data.has(archiveKey('c1'))).toBe(false);
    expect(JSON.parse(storage.data.get(ARCHIVE_KEY) ?? '')).toEqual([]);
    expect(loadTrainingDocument(storage, AFTER_RACE).doc).toMatchObject({
      pastPlans: [],
      fitness: [],
    });
    expect(loadTrainingDocument(storage, AFTER_RACE).doc.chain).toBeUndefined();
  });

  it('replace removes a past plan and the unit only after the plan', async () => {
    const { storage, store } = started();
    store.dispatch(advance);
    await store.dispatchRuns(
      runsOp({ op: 'recordRuns', args: { records: [runRecord('r1', AT)] } }),
    );
    // The run list can't be written, so neither can the plan be removed
    storage.failing.add(RUN_SUMMARIES_KEY);
    const result = await store.replace(emptyDocument, new Map());
    expect(result.saved).toBe(false);
    expect(storage.data.has(PLAN_KEY)).toBe(true);
    expect(storage.data.has(UNIT_KEY)).toBe(true);
    expect(storage.data.has(archiveKey('c1'))).toBe(true);
    expect(JSON.parse(storage.data.get(ARCHIVE_KEY) ?? '')).toEqual(['c1']);
    storage.failing.delete(RUN_SUMMARIES_KEY);
    expect(store.saveDirty().saved).toBe(true);
    expect(storage.data.has(PLAN_KEY)).toBe(false);
    expect(storage.data.has(UNIT_KEY)).toBe(false);
    expect(storage.data.has(archiveKey('c1'))).toBe(false);
  });

  it('replace with the same document writes nothing', async () => {
    const { storage, store } = started();
    const result = await store.replace({ ...store.doc() }, new Map());
    expect(result).toEqual({ saved: true, archiveFailed: false, logUnsaved: false });
    expect(storage.writes).toEqual([]);
  });

  describe('while storage is held', () => {
    afterEach(() => localStorage.clear());

    it('saves nothing while storage is held', () => {
      const store = createTrainingStore(emptyDocument, {
        storage: readWriteStorage,
        tracks: trackStore,
        flush: flushStorage,
        fitnessWritable: true,
        fitnessStored: true,
        held: storageHeld,
      });
      const hold = holdStorage();
      try {
        expect(store.dispatch(startPlan).saved).toBe(false);
        expect(localStorage.length).toBe(0);
        expect(store.doc().chain?.currentId).toBe('c1');
      } finally {
        hold.release();
      }
    });

    it('reports nothing saved while held, also for a change that writes no key', async () => {
      const store = createTrainingStore(emptyDocument, {
        storage: readWriteStorage,
        tracks: trackStore,
        flush: flushStorage,
        fitnessWritable: true,
        fitnessStored: true,
        held: storageHeld,
      });
      const hold = holdStorage();
      try {
        expect(store.dispatch(op({ op: 'deleteActivities', args: { ids: [] } })).saved).toBe(false);
        const runs = await store.dispatchRuns(
          runsOp({ op: 'recordRuns', args: { records: [runRecord('r1', AT)] } }),
        );
        expect(runs.saved).toBe(false);
        expect(localStorage.length).toBe(0);
      } finally {
        hold.release();
      }
    });

    it('replace removes nothing while storage is held', async () => {
      const store = createTrainingStore(emptyDocument, {
        storage: readWriteStorage,
        tracks: trackStore,
        flush: flushStorage,
        fitnessWritable: true,
        fitnessStored: true,
        held: storageHeld,
      });
      store.dispatch(startPlan);
      const hold = holdStorage();
      try {
        expect((await store.replace(emptyDocument, new Map())).saved).toBe(false);
        expect(localStorage.getItem(PLAN_KEY)).not.toBeNull();
        expect(localStorage.getItem(UNIT_KEY)).not.toBeNull();
      } finally {
        hold.release();
      }
    });
  });
});

describe('loadTrainingDocument', () => {
  const today: IsoDate = START;

  it('is empty without stored data, and leaves the unit undecided', () => {
    const loaded = loadTrainingDocument(memoryStorage(), today);
    expect(loaded.doc).toEqual(emptyDocument);
    // An empty seeded log is not stored, and the store has nothing to write for it
    expect(loaded).toMatchObject({
      invalid: false,
      fitnessWritable: true,
      fitnessStored: false,
      fitnessRebuilt: false,
      runsDropped: 0,
      runsReadable: true,
      archiveReadable: true,
      activitiesReadable: true,
    });
  });

  it('reads a stored plan in km when no unit is stored, rebuilds its follower and seeds the log', () => {
    const storage = memoryStorage();
    saveChain(storage, newChainState(race, 'c1'));
    const loaded = loadTrainingDocument(storage, today);
    const { chain } = loaded.doc;
    expect(loaded.doc.unit).toBe('km');
    expect(chain?.current.plan).toEqual(race);
    expect(chain?.next?.plan.request.kind).toBe('recovery');
    expect(chain).toEqual(rebuildNext(newChainState(race, 'c1'), 'km'));
    expect(loaded.doc.fitness.length).toBeGreaterThan(0);
    expect(loaded.fitnessStored).toBe(false);
  });

  it('keeps an unreadable log aside and reports it rebuilt', () => {
    const storage = memoryStorage({ [FITNESS_KEY]: 'not json' });
    const loaded = loadTrainingDocument(storage, today);
    expect(loaded).toMatchObject({ fitnessWritable: true, fitnessRebuilt: true });
    expect(storage.data.get(FITNESS_REJECTED_KEY)).toBe('not json');
  });

  it('reports start times it cannot read and leaves them where they are', () => {
    const storage = memoryStorage({ [START_TIMES_KEY]: 'not json' });
    const loaded = loadTrainingDocument(storage, today);
    expect(loaded.startTimesReadable).toBe(false);
    expect(loaded.doc).not.toHaveProperty('startTimes');
    expect(storage.data.get(START_TIMES_KEY)).toBe('not json');
    expect(loadTrainingDocument(memoryStorage(), today).startTimesReadable).toBe(true);
  });

  it('reports an invalid plan and the unreadable run list', () => {
    const storage = memoryStorage({ [PLAN_KEY]: '{}', [RUN_SUMMARIES_KEY]: 'nope' });
    const loaded = loadTrainingDocument(storage, today);
    expect(loaded).toMatchObject({ invalid: true, runsReadable: false });
    expect(loaded.doc.chain).toBeUndefined();
  });

  it.each([
    [ARCHIVE_KEY, 'archiveReadable'],
    [ACTIVITIES_KEY, 'activitiesReadable'],
  ] as const)('reports that %s could not be read, but not one bad record', (key, readable) => {
    const load = (stored: string) => loadTrainingDocument(memoryStorage({ [key]: stored }), today);
    expect(load('garbage')[readable]).toBe(false);
    expect(load('["gone"]')[readable]).toBe(true);
  });

  it('reads the whole archive, newest first', () => {
    const { store, storage } = setUp();
    store.dispatch(startPlan);
    store.dispatch(advance);
    const loaded = loadTrainingDocument(storage, AFTER_RACE);
    expect(loaded.doc.pastPlans.map((e) => e.id)).toEqual(['c1']);
    expect(loaded.doc.pastPlans[0]?.plan).toEqual(generatePlan(race.request));
  });
});
