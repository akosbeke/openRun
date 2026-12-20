import type { ActivityRecord, FitnessEntry, IsoDate, RunRecord, RunSummary } from '@openrun/engine';
import { applyOperation, fitnessAfter, rebuildNext, seedFitnessLog } from '@openrun/training';
import type {
  ChainState,
  ImportState,
  Operation,
  Outcome,
  TrainingDocument,
} from '@openrun/training';
import { deleteActivities, loadActivities, saveActivities } from './activityStore';
import { archivePlan, loadArchive, loadWholeArchive, setArchivedResult } from './archiveStore';
import { loadFitnessLog, saveFitnessLog } from './fitnessLog';
import { loadHrSetting, saveHrSetting } from './hrSetting';
import { IMPORT_KEY, saveImportState } from './import/importState';
import { loadPlan, saveChain } from './planStore';
import type { PlanStorage } from './planStore';
import { RUN_SUMMARIES_KEY, loadRuns } from './runStore';
import { requestToDraft } from './setup/draft';
import { loadDraft, saveDraft } from './setup/storage';
import type { TrackStore } from './trackStore';
import { loadUnit, saveUnit } from './unit';

// saved: every key but the fitness log is on disk
// archiveFailed: a past plan could not be written, so neither could the chain nor the log
// logUnsaved: the fitness log is not on disk, or never may be
export type Saved = {
  readonly saved: boolean;
  readonly archiveFailed: boolean;
  readonly logUnsaved: boolean;
};

export type StoreDeps = {
  readonly storage: PlanStorage;
  readonly tracks: () => TrackStore;
  // Resolves once the given keys are on disk
  readonly flush: (keys: readonly string[]) => Promise<void>;
  // From loadTrainingDocument
  readonly fitnessWritable: boolean;
  readonly fitnessStored: boolean;
  // A restore or delete is in progress, so nothing is saved
  readonly held: () => boolean;
};

export type RunsOperation = Extract<Operation, { op: 'recordRuns' | 'deleteRuns' | 'importRuns' }>;

export type TrainingStore = {
  doc(): TrainingDocument;
  subscribe(listener: () => void): () => void;
  // Every operation without tracks
  dispatch(op: Operation): { outcome: Outcome } & Saved;
  dispatchRuns(op: RunsOperation): Promise<{ outcome: Outcome } & Saved>;
  // Writes the keys left unwritten, such as a log seeded at launch
  saveDirty(): Saved;
};

// What is not on disk yet. Records are kept by id, so a later change to one replaces it
type Dirty = {
  tracks: Map<string, string>; // run id → track JSON
  removedTracks: Set<string>;
  runs: Map<string, RunSummary>;
  removedRuns: Set<string>;
  activities: Map<string, ActivityRecord>;
  removedActivities: Set<string>;
  // A whole entry, or only a race result given after the entry was written
  archive: Map<string, 'whole' | 'result'>;
  importState: ImportState | undefined;
  chain: boolean;
  fitness: boolean;
  unit: boolean;
  hr: boolean;
};

// Entries of `after` not in `before` by reference, and ids of `before` gone from `after`
function changes<T extends { id: string }>(before: readonly T[], after: readonly T[]) {
  const kept = new Set(before);
  const ids = new Set(after.map((e) => e.id));
  return {
    changed: after.filter((e) => !kept.has(e)),
    removed: before.filter((e) => !ids.has(e.id)).map((e) => e.id),
  };
}

// Returns the ids removed by this change
function markRecords<T extends { id: string }>(
  before: readonly T[],
  after: readonly T[],
  changed: Map<string, T>,
  removed: Set<string>,
): readonly string[] {
  if (before === after) return [];
  const diff = changes(before, after);
  for (const e of diff.changed) {
    changed.set(e.id, e);
    removed.delete(e.id);
  }
  for (const id of diff.removed) {
    changed.delete(id);
    removed.add(id);
  }
  return diff.removed;
}

const newestEndFirst = (runs: RunSummary[]) =>
  runs.sort((a, b) => Date.parse(b.end) - Date.parse(a.end));

// One write for both; false when the stored list is unreadable or not written
function writeSummaries(
  storage: PlanStorage,
  changed: readonly RunSummary[],
  removed: ReadonlySet<string>,
): boolean {
  const { runs, indexReadable } = loadRuns(storage);
  if (!indexReadable) return false;
  const merged = new Map(runs.map((s) => [s.id, s]));
  for (const id of removed) merged.delete(id);
  for (const summary of changed) merged.set(summary.id, summary);
  return storage.setItem(RUN_SUMMARIES_KEY, JSON.stringify(newestEndFirst([...merged.values()])));
}

export function createTrainingStore(initial: TrainingDocument, deps: StoreDeps): TrainingStore {
  const { storage } = deps;
  let doc = initial;
  const listeners = new Set<() => void>();
  const dirty: Dirty = {
    tracks: new Map(),
    removedTracks: new Set(),
    runs: new Map(),
    removedRuns: new Set(),
    activities: new Map(),
    removedActivities: new Set(),
    archive: new Map(),
    importState: undefined,
    chain: false,
    // An empty log counts as stored, as there is nothing to write
    fitness: deps.fitnessWritable && !deps.fitnessStored && initial.fitness.length > 0,
    unit: false,
    hr: false,
  };
  // Run saves one at a time; while one runs, the chain waits for it
  let runSaves = 0;
  let queue: Promise<unknown> = Promise.resolve();

  function apply(op: Operation): Outcome {
    const before = doc;
    const { doc: after, outcome } = applyOperation(before, op);
    let records: readonly RunRecord[] = [];
    if (outcome.kind === 'import') records = outcome.records;
    else if (op.op === 'recordRuns') records = op.args.records;
    for (const r of records) {
      dirty.tracks.set(r.id, JSON.stringify(r.track));
      dirty.removedTracks.delete(r.id);
    }
    for (const id of markRecords(before.runs, after.runs, dirty.runs, dirty.removedRuns)) {
      dirty.tracks.delete(id);
      dirty.removedTracks.add(id);
    }
    markRecords(before.activities, after.activities, dirty.activities, dirty.removedActivities);
    if (before.pastPlans !== after.pastPlans) {
      const earlier = new Map(before.pastPlans.map((e) => [e.id, e]));
      for (const e of changes(before.pastPlans, after.pastPlans).changed) {
        const whole = !earlier.has(e.id) || dirty.archive.get(e.id) === 'whole';
        dirty.archive.set(e.id, whole ? 'whole' : 'result');
      }
    }
    if (outcome.kind === 'import') dirty.importState = outcome.state;
    if (before.chain !== after.chain) dirty.chain = true;
    if (before.fitness !== after.fitness && deps.fitnessWritable) dirty.fitness = true;
    if (before.unit !== after.unit && after.unit !== undefined) dirty.unit = true;
    if (before.hr !== after.hr) dirty.hr = true;
    doc = after;
    if (after !== before) for (const listener of listeners) listener();
    return outcome;
  }

  // A summary never points at a track that is not written, so one whose track waits stays dirty
  function saveSummaries(): boolean {
    const ready = [...dirty.runs.values()].filter((s) => !dirty.tracks.has(s.id));
    if (ready.length === 0 && dirty.removedRuns.size === 0) return true;
    if (!writeSummaries(storage, ready, dirty.removedRuns)) return false;
    for (const s of ready) if (dirty.runs.get(s.id) === s) dirty.runs.delete(s.id);
    dirty.removedRuns.clear();
    return true;
  }

  // Tracks, then summaries; on a delete, summaries, then tracks
  async function saveRuns(): Promise<boolean> {
    const tracks = deps.tracks();
    for (const [id, track] of [...dirty.tracks]) {
      try {
        await tracks.write(id, track);
      } catch (e) {
        console.warn('Could not save a run track', e);
        return false;
      }
      if (dirty.tracks.get(id) === track) dirty.tracks.delete(id);
    }
    if (!saveSummaries()) return false;
    await deps.flush([RUN_SUMMARIES_KEY]);
    let removed = true;
    for (const id of [...dirty.removedTracks]) {
      try {
        await tracks.remove(id);
        dirty.removedTracks.delete(id);
      } catch (e) {
        console.warn(`Could not remove the track of run ${id}`, e);
        removed = false;
      }
    }
    return removed;
  }

  function saveActivityList(): void {
    if (
      dirty.removedActivities.size > 0 &&
      deleteActivities(storage, [...dirty.removedActivities])
    ) {
      dirty.removedActivities.clear();
    }
    if (dirty.activities.size > 0 && saveActivities(storage, [...dirty.activities.values()])) {
      dirty.activities.clear();
    }
  }

  // Oldest first, as each new id goes to the front of the index; stops at the first failure
  function saveArchive(): void {
    const pending = doc.pastPlans.filter((e) => dirty.archive.has(e.id)).reverse();
    for (const entry of pending) {
      const result = dirty.archive.get(entry.id) === 'result' ? entry.raceResult : undefined;
      const written =
        result === undefined
          ? archivePlan(storage, entry)
          : setArchivedResult(storage, entry.id, result);
      if (!written) return;
      dirty.archive.delete(entry.id);
    }
  }

  // A plan never goes to disk ahead of a past plan it archived
  const archiveBlocks = () => [...dirty.archive.values()].includes('whole');

  function saveImport(): void {
    if (dirty.importState !== undefined && saveImportState(storage, dirty.importState)) {
      dirty.importState = undefined;
    }
  }

  // The log never names a change the stored plan lacks
  function saveChainAndLog(): void {
    if (archiveBlocks()) return;
    if (dirty.chain && doc.chain !== undefined) {
      if (!saveChain(storage, doc.chain)) return;
      dirty.chain = false;
    }
    if (dirty.fitness && saveFitnessLog(storage, doc.fitness)) dirty.fitness = false;
  }

  function saveSettings(): void {
    if (dirty.unit && doc.unit !== undefined && saveUnit(storage, doc.unit)) dirty.unit = false;
    if (dirty.hr && saveHrSetting(storage, doc.hr)) dirty.hr = false;
  }

  // waiting: keys a run save in progress writes are not counted as unwritten
  function result(waiting: boolean): Saved {
    const runsLeft =
      dirty.tracks.size > 0 ||
      dirty.removedTracks.size > 0 ||
      dirty.runs.size > 0 ||
      dirty.removedRuns.size > 0;
    const chainLeft = dirty.importState !== undefined || dirty.chain;
    const left =
      (!waiting && (runsLeft || chainLeft)) ||
      dirty.activities.size > 0 ||
      dirty.removedActivities.size > 0 ||
      dirty.archive.size > 0 ||
      dirty.unit ||
      dirty.hr;
    return {
      saved: !left && !deps.held(),
      archiveFailed: dirty.archive.size > 0,
      logUnsaved: !deps.fitnessWritable || (dirty.fitness && !waiting),
    };
  }

  // A record goes to disk before the log that links it, so a run left unwritten holds back the
  // import state and the chain (and the log behind it)
  const runsUnwritten = () =>
    dirty.tracks.size > 0 || dirty.runs.size > 0 || dirty.removedRuns.size > 0;

  function saveDirty(): Saved {
    const waiting = runSaves > 0;
    if (!waiting) saveSummaries();
    saveActivityList();
    saveArchive();
    if (!waiting && !runsUnwritten()) {
      saveImport();
      saveChainAndLog();
    }
    saveSettings();
    return result(waiting);
  }

  async function saveWithRuns(): Promise<Saved> {
    try {
      const runsSaved = await saveRuns();
      // A run save queued after this one writes the chain, which already has its runs
      const waiting = runSaves > 1;
      saveActivityList();
      saveArchive();
      // The import state goes before the plan
      if (runsSaved && !waiting) {
        saveImport();
        await deps.flush([IMPORT_KEY]);
        saveChainAndLog();
      }
      saveSettings();
      return result(waiting);
    } finally {
      // Before the caller resumes, so a change made then writes the chain itself
      runSaves--;
    }
  }

  return {
    doc: () => doc,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    dispatch(op) {
      const outcome = apply(op);
      return { outcome, ...saveDirty() };
    },
    dispatchRuns(op) {
      const outcome = apply(op);
      runSaves++;
      const saving = queue.then(saveWithRuns);
      queue = saving.catch(() => undefined);
      return saving.then((saved) => ({ outcome, ...saved }));
    },
    saveDirty,
  };
}

// fitnessStored: false when the log was seeded or brought up to the plan, so it is still to be
// written. fitnessWritable: false when an unreadable log could not be copied aside, so it is never
// overwritten. fitnessRebuilt: the stored log was unreadable and was seeded again
export type LoadedTraining = {
  readonly doc: TrainingDocument;
  // The stored plan could not be read; setup starts from its request unless a draft is in progress
  readonly invalid: boolean;
  // Why a stored lined-up request was dropped, so another follower was built
  readonly linedDropped?: string;
  readonly fitnessWritable: boolean;
  readonly fitnessStored: boolean;
  readonly fitnessRebuilt: boolean;
  readonly runsDropped: number;
  // False when the stored run list is unreadable and no run can be saved
  readonly runsReadable: boolean;
};

const sameLog = (a: readonly FitnessEntry[], b: readonly FitnessEntry[]) =>
  a.length === b.length && a.every((e, i) => e === b[i]);

function loadChain(
  storage: PlanStorage,
): Pick<LoadedTraining, 'invalid' | 'linedDropped'> & Pick<TrainingDocument, 'chain' | 'unit'> {
  const stored = loadUnit(storage);
  const loaded = loadPlan(storage);
  if (loaded.status === 'ok') {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { status, linedDropped, ...chain } = loaded;
    const unit = stored ?? 'km';
    // The follower is built again, as a stored one may have been dropped as unreadable
    return {
      chain: rebuildNext(chain, unit),
      invalid: false,
      unit,
      ...(linedDropped !== undefined && { linedDropped }),
    };
  }
  if (loaded.status === 'invalid' && loaded.request && loadDraft(storage) === undefined) {
    saveDraft(storage, requestToDraft(loaded.request));
  }
  return { invalid: loaded.status === 'invalid', ...(stored !== undefined && { unit: stored }) };
}

function loadFitness(
  storage: PlanStorage,
  chain: ChainState | undefined,
  today: IsoDate,
): { log: FitnessEntry[]; stored: boolean; writable: boolean; rebuilt: boolean } {
  const loaded = loadFitnessLog(storage);
  if (loaded.kind === 'ok') {
    if (chain === undefined)
      return { log: loaded.log, stored: true, writable: true, rebuilt: false };
    const { plan } = chain.current;
    const log = fitnessAfter(
      loaded.log,
      plan,
      { kind: 'plan', planKind: plan.request.kind },
      today,
    );
    return { log, stored: sameLog(log, loaded.log), writable: true, rebuilt: false };
  }
  return {
    log: seedFitnessLog(loadArchive(storage).entries, chain?.current.plan),
    stored: false,
    writable: loaded.kind === 'none' || loaded.kept,
    rebuilt: loaded.kind === 'rejected',
  };
}

// The launch reads, with their repairs: unreadable values copied aside, the follower rebuilt in
// memory and the fitness log seeded
export function loadTrainingDocument(storage: PlanStorage, today: IsoDate): LoadedTraining {
  const { chain, unit, ...plan } = loadChain(storage);
  const fitness = loadFitness(storage, chain, today);
  const runs = loadRuns(storage);
  const doc: TrainingDocument = {
    ...(chain !== undefined && { chain }),
    pastPlans: loadWholeArchive(storage).entries,
    fitness: fitness.log,
    runs: runs.runs,
    activities: loadActivities(storage).activities,
    ...(unit !== undefined && { unit }),
    hr: loadHrSetting(storage, today),
  };
  return {
    doc,
    ...plan,
    fitnessWritable: fitness.writable,
    fitnessStored: fitness.stored,
    fitnessRebuilt: fitness.rebuilt,
    runsDropped: runs.dropped,
    runsReadable: runs.indexReadable,
  };
}
