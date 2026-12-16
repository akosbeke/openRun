import { InvalidRequestError, checkRunSummary, checkTrack, summarize } from '@openrun/engine';
import type { RunRecord, RunSummary, TrackPoint } from '@openrun/engine';
import { describeError } from './planStore';
import type { PlanStorage } from './planStore';
import type { TrackStore } from './trackStore';

export const RUN_SUMMARIES_KEY = 'openrun.runSummaries'; // JSON array of run summaries
// A copy of a list that was not readable whole, kept when a restore replaces it
export const RUNS_REJECTED_KEY = 'openrun.runSummaries.rejected';

type Read = Pick<PlanStorage, 'getItem'>;

// undefined when the list exists but cannot be read; writes must then leave it alone
function readList(storage: Read): unknown[] | undefined {
  const stored = storage.getItem(RUN_SUMMARIES_KEY);
  if (stored === null) return [];
  try {
    const parsed: unknown = JSON.parse(stored);
    if (Array.isArray(parsed)) return parsed;
    console.warn('Ignoring the saved run list: not a list');
  } catch (e) {
    if (!(e instanceof SyntaxError)) throw e;
    console.warn(`Ignoring the saved run list: ${describeError(e)}`);
  }
  return undefined;
}

// Newest end first
function sortNewest(summaries: RunSummary[]): RunSummary[] {
  return summaries.sort((a, b) => Date.parse(b.end) - Date.parse(a.end));
}

// Newest end first
export function loadRuns(storage: Read): {
  runs: RunSummary[];
  dropped: number;
  indexReadable: boolean;
} {
  const list = readList(storage);
  if (list === undefined) return { runs: [], dropped: 0, indexReadable: false };
  const runs = list.flatMap((item): RunSummary[] => {
    try {
      return [checkRunSummary(item)];
    } catch (e) {
      if (!(e instanceof InvalidRequestError)) throw e;
      console.warn(`Dropping a saved run: ${describeError(e)}`);
      return [];
    }
  });
  return { runs: sortNewest(runs), dropped: list.length - runs.length, indexReadable: true };
}

// Merges by id; false when the list is unreadable or not written
export function saveSummaries(storage: PlanStorage, summaries: readonly RunSummary[]): boolean {
  const { runs, indexReadable } = loadRuns(storage);
  if (!indexReadable) return false;
  const merged = new Map(runs.map((s) => [s.id, s]));
  for (const summary of summaries) merged.set(summary.id, summary);
  return storage.setItem(RUN_SUMMARIES_KEY, JSON.stringify(sortNewest([...merged.values()])));
}

// Tracks first, so a summary never points at a track that was not written
export async function saveRuns(
  storage: PlanStorage,
  tracks: TrackStore,
  records: readonly RunRecord[],
): Promise<boolean> {
  if (readList(storage) === undefined) return false;
  try {
    for (const record of records) await tracks.write(record.id, JSON.stringify(record.track));
  } catch (e) {
    console.warn('Could not save a run track', e);
    return false;
  }
  return saveSummaries(storage, records.map(summarize));
}

// Summaries first, so an interrupted delete leaves an orphan track rather than a dangling summary.
// False when a track stays behind: it holds heart-rate data the runner asked to remove.
export async function deleteRuns(
  storage: PlanStorage,
  tracks: TrackStore,
  ids: readonly string[],
): Promise<boolean> {
  const { runs, indexReadable } = loadRuns(storage);
  if (!indexReadable) return false;
  const gone = new Set(ids);
  const kept = runs.filter((s) => !gone.has(s.id));
  if (!storage.setItem(RUN_SUMMARIES_KEY, JSON.stringify(kept))) return false;
  let removed = true;
  for (const id of gone) {
    try {
      await tracks.remove(id);
    } catch (e) {
      console.warn(`Could not remove the track of run ${id}`, e);
      removed = false;
    }
  }
  return removed;
}

// Removes tracks no summary points at, such as one written before the app was killed. Does nothing
// unless every stored file loaded, every summary in the list is valid and no list is set aside.
// Returns how many were removed.
export async function sweepTracks(
  storage: Read & { loaded(): boolean },
  tracks: TrackStore,
): Promise<number> {
  let orphans: string[];
  try {
    if (!storage.loaded()) {
      console.warn('Leaving the saved tracks alone: stored files could not be read');
      return 0;
    }
    // A list set aside still owns its tracks
    if (storage.getItem(RUNS_REJECTED_KEY) !== null) return 0;
    const { runs, dropped, indexReadable } = loadRuns(storage);
    if (!indexReadable || dropped > 0) return 0;
    const kept = new Set(runs.map((r) => r.id));
    orphans = (await tracks.list()).filter((id) => !kept.has(id));
  } catch (e) {
    // Launch goes on; the app reads the run list again and shows any error there
    console.warn('Could not check the saved tracks', e);
    return 0;
  }
  let removed = 0;
  for (const id of orphans) {
    try {
      await tracks.remove(id);
      removed++;
    } catch (e) {
      console.warn(`Could not remove the track ${id} left without a run`, e);
    }
  }
  return removed;
}

// undefined when the track is missing or invalid
export async function loadTrack(
  tracks: Pick<TrackStore, 'read'>,
  id: string,
): Promise<TrackPoint[] | undefined> {
  const stored = await tracks.read(id);
  if (stored === undefined) return undefined;
  try {
    return checkTrack(JSON.parse(stored), `track ${id}`);
  } catch (e) {
    if (e instanceof InvalidRequestError || e instanceof SyntaxError) {
      console.warn(`Ignoring the saved track of run ${id}`);
      return undefined;
    }
    throw e;
  }
}
