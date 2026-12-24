import type {
  ActivityRecord,
  FitnessEntry,
  IsoDate,
  Problem,
  RunRecord,
  RunSummary,
} from '@plansays/engine';
import {
  applyOperation,
  fitnessAfter,
  rebuildNext,
  renamedIn,
  seedFitnessLog,
} from '@plansays/training';
import type {
  ChainState,
  ImportState,
  Operation,
  Outcome,
  TrainingDocument,
} from '@plansays/training';
import { deleteActivities, loadActivities, saveActivities } from './activityStore';
import {
  archivePlan,
  loadArchive,
  loadWholeArchive,
  setArchivedResult,
  unarchivePlan,
} from './archiveStore';
import { loadFitnessLog, saveFitnessLog } from './fitnessLog';
import { loadHrSetting, saveHrSetting } from './hrSetting';
import {
  IMPORT_KEY,
  loadImportState,
  saveImportState,
  withRenamed,
  withoutTreadmillRun,
} from './import/importState';
import { PLAN_KEY, loadPlan, saveChain } from './planStore';
import type { PlanStorage } from './planStore';
import { RUN_SUMMARIES_KEY, loadRuns } from './runStore';
import { requestToDraft } from './setup/draft';
import { loadDraft, saveDraft } from './setup/storage';
import { loadStartTimes, replaceStartTimes } from './startTimeStore';
import type { TrackStore } from './trackStore';
import { UNIT_KEY, loadUnit, saveUnit } from './unit';
import { renameSent } from './watch/sync';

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
  // Resolves once every run save queued by then has ended
  dispatchRuns(op: RunsOperation): Promise<{ outcome: Outcome } & Saved>;
  // Shows a document rebuilt by sync and saves the difference, removals included; tracks: run id →
  // track JSON for the runs it adds
  replace(doc: TrainingDocument, tracks: ReadonlyMap<string, string>): Promise<Saved>;
  // For a run unlinked on another device
  forgetTreadmill(runId: string): void;
  // Writes the keys left unwritten, such as a log seeded at launch
  saveDirty(): Saved;
  saveAll(): Promise<Saved>; // also the runs whose save failed
  // A run record, or the run list, is not on disk yet
  runsUnwritten(): boolean;
  // The past plans still to write: whole, or only a race result
  pendingArchive(): ReadonlyMap<string, 'whole' | 'result'>;
  // Every key but the past plans and the fitness log is on disk
  savedButArchive(): boolean;
  // The import state not on disk yet, newer than the stored one
  unsavedImport(): ImportState | undefined;
};

// What is not on disk yet. Records are kept by id, so a later change to one replaces it
type Dirty = {
  tracks: Map<string, string>; // run id → track JSON
  // Removed after the run list without them is on disk; one that fails stays an orphan file,
  // retried on later saves
  removedTracks: Set<string>;
  runs: Map<string, RunSummary>;
  removedRuns: Set<string>;
  activities: Map<string, ActivityRecord>;
  removedActivities: Set<string>;
  // A whole entry, or only a race result given after the entry was written
  archive: Map<string, 'whole' | 'result'>;
  removedPastPlans: Set<string>;
  importState: ImportState | undefined;
  // Written, but a flush did not get them to the disk; they are written and flushed again before
  // the chain
  unflushed: Set<string>;
  // A chain, unit or start times marked while undefined in the document are removed from disk
  chain: boolean;
  startTimes: boolean;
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

// Run id → track JSON, as the store writes tracks
export const trackJson = (records: readonly RunRecord[]): Map<string, string> =>
  new Map(records.map((r) => [r.id, JSON.stringify(r.track)]));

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
    removedPastPlans: new Set(),
    importState: undefined,
    unflushed: new Set(),
    chain: false,
    startTimes: false,
    // An empty log counts as stored, as there is nothing to write
    fitness: deps.fitnessWritable && !deps.fitnessStored && initial.fitness.length > 0,
    unit: false,
    hr: false,
  };
  // Run saves one at a time; while one runs, the chain waits for it
  let runSaves = 0;
  // A change came during a run save, maybe after that save wrote the keys it changed
  let changedMeanwhile = false;
  let queue: Promise<unknown> = Promise.resolve();
  // The import state last written, to write again when its flush failed
  let importWritten: ImportState | undefined;

  function apply(op: Operation): Outcome {
    const { doc: after, outcome } = applyOperation(doc, op);
    let records: readonly RunRecord[] = [];
    if (outcome.kind === 'import') records = outcome.records;
    else if (op.op === 'recordRuns') records = op.args.records;
    if (outcome.kind === 'import') dirty.importState = outcome.state;
    else if (op.op === 'unlinkRun') forgetTreadmill(op.args.runId);
    show(after, trackJson(records));
    return outcome;
  }

  // The session of an unlinked run is open again, so it no longer waits for that run's speeds
  function forgetTreadmill(runId: string): void {
    const state = dirty.importState ?? loadImportState(storage);
    const treadmill = withoutTreadmillRun(state.treadmill, runId);
    if (treadmill !== state.treadmill) dirty.importState = { ...state, treadmill };
  }

  // The phone's own notes name sessions by planned id, so they follow one that got another
  function followRenamed(after: TrainingDocument): void {
    const renames = renamedIn(doc, after);
    if (renames.length === 0 || after.chain === undefined) return;
    const state = dirty.importState ?? loadImportState(storage);
    const followed = withRenamed(state, after.chain.currentId, renames);
    if (followed !== state) dirty.importState = followed;
    if (!deps.held()) renameSent(storage, renames);
  }

  // Marks what differs from the document shown, then shows `after`
  function show(after: TrainingDocument, tracks: ReadonlyMap<string, string>): void {
    followRenamed(after);
    const before = doc;
    for (const [id, track] of tracks) {
      dirty.tracks.set(id, track);
      dirty.removedTracks.delete(id);
    }
    for (const id of markRecords(before.runs, after.runs, dirty.runs, dirty.removedRuns)) {
      dirty.tracks.delete(id);
      dirty.removedTracks.add(id);
    }
    markRecords(before.activities, after.activities, dirty.activities, dirty.removedActivities);
    if (before.pastPlans !== after.pastPlans) {
      const earlier = new Map(before.pastPlans.map((e) => [e.id, e]));
      const diff = changes(before.pastPlans, after.pastPlans);
      for (const e of diff.changed) {
        const whole = !earlier.has(e.id) || dirty.archive.get(e.id) === 'whole';
        dirty.archive.set(e.id, whole ? 'whole' : 'result');
        dirty.removedPastPlans.delete(e.id);
      }
      for (const id of diff.removed) {
        dirty.archive.delete(id);
        dirty.removedPastPlans.add(id);
      }
    }
    if (before.chain !== after.chain) dirty.chain = true;
    if (before.startTimes !== after.startTimes) dirty.startTimes = true;
    if (before.fitness !== after.fitness && deps.fitnessWritable) dirty.fitness = true;
    if (before.unit !== after.unit) dirty.unit = true;
    if (before.hr !== after.hr) dirty.hr = true;
    doc = after;
    if (after !== before) for (const listener of listeners) listener();
  }

  // removeItem reports nothing, so a removal counts as done unless storage is held
  function remove(key: string): boolean {
    if (deps.held()) return false;
    storage.removeItem(key);
    return true;
  }

  // A summary never points at a track that is not written, so one whose track waits stays dirty
  function saveSummaries(): boolean {
    const ready = [...dirty.runs.values()].filter((s) => !dirty.tracks.has(s.id));
    const rewrite = dirty.unflushed.has(RUN_SUMMARIES_KEY);
    if (ready.length === 0 && dirty.removedRuns.size === 0 && !rewrite) return true;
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
    await flushed(RUN_SUMMARIES_KEY);
    await removeTracks();
    return true;
  }

  async function flushed(key: string): Promise<void> {
    try {
      await deps.flush([key]);
    } catch (e) {
      dirty.unflushed.add(key);
      if (key === IMPORT_KEY) dirty.importState ??= importWritten;
      throw e;
    }
    dirty.unflushed.delete(key);
  }

  // A track that cannot be removed only leaves an orphan file, so it holds nothing back
  async function removeTracks(): Promise<void> {
    for (const id of [...dirty.removedTracks]) {
      try {
        await deps.tracks().remove(id);
        dirty.removedTracks.delete(id);
      } catch (e) {
        console.warn(`Could not remove the track of run ${id}`, e);
      }
    }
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

  // After the chain, as a stored chain can point at a past plan through its race
  function removePastPlans(): void {
    for (const id of [...dirty.removedPastPlans]) {
      if (deps.held() || !unarchivePlan(storage, id)) return;
      dirty.removedPastPlans.delete(id);
    }
  }

  // A plan never goes to disk ahead of a past plan it archived
  const archiveBlocks = () => [...dirty.archive.values()].includes('whole');

  function saveImport(): void {
    if (dirty.importState !== undefined && saveImportState(storage, dirty.importState)) {
      importWritten = dirty.importState;
      dirty.importState = undefined;
    }
  }

  // The start times go with the plan whose sessions they name, as another plan can have the same
  // ids. The log never names a change the stored plan lacks
  function saveChainAndLog(): void {
    if (archiveBlocks()) return;
    if (dirty.chain) {
      if (!(doc.chain === undefined ? remove(PLAN_KEY) : saveChain(storage, doc.chain))) return;
      dirty.chain = false;
    }
    if (dirty.startTimes && !deps.held() && replaceStartTimes(storage, doc.startTimes)) {
      dirty.startTimes = false;
    }
    removePastPlans();
    if (dirty.fitness && saveFitnessLog(storage, doc.fitness)) dirty.fitness = false;
  }

  function saveSettings(): void {
    // A stored chain needs its unit, so the unit is removed only after the chain
    const saveUnitKey = () =>
      doc.unit === undefined ? !dirty.chain && remove(UNIT_KEY) : saveUnit(storage, doc.unit);
    if (dirty.unit && saveUnitKey()) dirty.unit = false;
    if (dirty.hr && saveHrSetting(storage, doc.hr)) dirty.hr = false;
  }

  // waiting: keys a run save in progress writes are not counted as unwritten
  function savedButArchive(waiting: boolean): boolean {
    const chainLeft =
      dirty.importState !== undefined ||
      dirty.unflushed.size > 0 ||
      dirty.chain ||
      dirty.startTimes;
    const left =
      (!waiting && (runsUnwritten() || chainLeft)) ||
      dirty.activities.size > 0 ||
      dirty.removedActivities.size > 0 ||
      dirty.unit ||
      dirty.hr;
    return !left && !deps.held();
  }

  function result(waiting: boolean): Saved {
    return {
      saved:
        savedButArchive(waiting) && dirty.archive.size === 0 && dirty.removedPastPlans.size === 0,
      archiveFailed: dirty.archive.size > 0,
      logUnsaved: !deps.fitnessWritable || (dirty.fitness && !waiting),
    };
  }

  // A record goes to disk before the log that links it, so a run left unwritten holds back the
  // import state and the chain (and the log behind it)
  function runsUnwritten(): boolean {
    return (
      dirty.tracks.size > 0 ||
      dirty.runs.size > 0 ||
      dirty.removedRuns.size > 0 ||
      dirty.unflushed.has(RUN_SUMMARIES_KEY)
    );
  }

  // A key that missed the disk is flushed again only by a run save, so the chain waits for one
  function saveDirty(): Saved {
    const waiting = runSaves > 0;
    changedMeanwhile = waiting;
    // Only removals that failed after their run list reached the disk are retried here
    if (!waiting && !runsUnwritten() && dirty.removedTracks.size > 0) void removeTracks();
    if (!waiting) saveSummaries();
    saveActivityList();
    saveArchive();
    if (!waiting && !runsUnwritten()) {
      saveImport();
      if (dirty.unflushed.size === 0) saveChainAndLog();
    }
    saveSettings();
    return result(waiting);
  }

  async function saveWithRuns(): Promise<void> {
    try {
      const runsSaved = await saveRuns();
      // A run save queued after this one writes the chain, which already has its runs
      const waiting = runSaves > 1;
      saveActivityList();
      saveArchive();
      // The import state goes before the plan
      if (runsSaved && !waiting) {
        saveImport();
        await flushed(IMPORT_KEY);
        saveChainAndLog();
      }
      saveSettings();
    } finally {
      // Before the caller resumes, so a change made then writes the chain itself
      runSaves--;
    }
  }

  // Queues a save with runs, and resolves once it and every save queued after it have ended
  async function saveQueued(): Promise<Saved> {
    runSaves++;
    const saving = queue.then(saveWithRuns);
    queue = saving.catch(() => undefined);
    await saving;
    // A save queued after this one writes its chain and import state, so its result waits too
    let last: Promise<unknown>;
    do {
      last = queue;
      await last;
    } while (last !== queue);
    return changedMeanwhile ? saveDirty() : result(false);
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
    async dispatchRuns(op) {
      const outcome = apply(op);
      return { outcome, ...(await saveQueued()) };
    },
    replace(next, tracks) {
      show(next, tracks);
      return saveQueued();
    },
    forgetTreadmill(runId) {
      const before = dirty.importState;
      forgetTreadmill(runId);
      if (dirty.importState !== before) saveDirty();
    },
    saveDirty,
    saveAll: saveQueued,
    runsUnwritten,
    pendingArchive: () => dirty.archive,
    savedButArchive: () => savedButArchive(runSaves > 0),
    unsavedImport: () => dirty.importState,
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
  readonly linedDropped?: Problem;
  readonly fitnessWritable: boolean;
  readonly fitnessStored: boolean;
  readonly fitnessRebuilt: boolean;
  readonly runsDropped: number;
  // False when the stored run list is unreadable and no run can be saved
  readonly runsReadable: boolean;
  readonly startTimesReadable: boolean;
  // False when the whole list can't be read; one bad record is only left out
  readonly archiveReadable: boolean;
  readonly activitiesReadable: boolean;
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
  const archive = loadWholeArchive(storage);
  const activities = loadActivities(storage);
  const startTimes = loadStartTimes(storage);
  const doc: TrainingDocument = {
    ...(chain !== undefined && { chain }),
    pastPlans: archive.entries,
    fitness: fitness.log,
    runs: runs.runs,
    activities: activities.activities,
    ...(unit !== undefined && { unit }),
    hr: loadHrSetting(storage, today),
    ...(startTimes !== undefined && startTimes !== 'unreadable' && { startTimes }),
  };
  return {
    doc,
    ...plan,
    fitnessWritable: fitness.writable,
    fitnessStored: fitness.stored,
    fitnessRebuilt: fitness.rebuilt,
    runsDropped: runs.dropped,
    runsReadable: runs.indexReadable,
    startTimesReadable: startTimes !== 'unreadable',
    archiveReadable: archive.indexReadable,
    activitiesReadable: activities.readable,
  };
}
