import { cutPlanAt } from '@plansays/engine';
import type { RaceResult } from '@plansays/engine';
import { describeError, readArchived } from '@plansays/training';
import type { ArchivedPlan } from '@plansays/training';
import { warnHistoryDropped } from './planStore';
import type { PlanStorage } from './planStore';

export const ARCHIVE_KEY = 'plansays.archive'; // JSON array of archived plan ids
export const archiveKey = (id: string) => `${ARCHIVE_KEY}.${id}`;
// A copy of an unreadable index, kept when a fresh one replaces it
export const ARCHIVE_REJECTED_KEY = 'plansays.archive-rejected';

// undefined when the index exists but cannot be read
function loadIds(storage: Pick<PlanStorage, 'getItem'>): string[] | undefined {
  const stored = storage.getItem(ARCHIVE_KEY);
  if (stored === null) return [];
  try {
    const parsed: unknown = JSON.parse(stored);
    if (Array.isArray(parsed) && parsed.every((id) => typeof id === 'string')) return parsed;
    console.warn('Ignoring the saved archive list: not a list of ids');
  } catch (e) {
    if (!(e instanceof SyntaxError)) throw e;
    console.warn(`Ignoring the saved archive list: ${describeError(e)}`);
  }
  return undefined;
}

// The plan whole, with its end beside it; a string says why it is unreadable
function parseWhole(json: string): ArchivedPlan | string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch (e) {
    if (e instanceof SyntaxError) return describeError(e);
    throw e;
  }
  const read = readArchived(parsed);
  if (typeof read === 'string') return read;
  warnHistoryDropped({ ...read, logDropped: read.planLogDropped + read.logDropped });
  if (read.resultDropped) {
    console.warn(`Dropping the race result of the archived plan ${read.entry.id}: not a race plan`);
  }
  return read.entry;
}

function parseEntry(json: string): ArchivedPlan | string {
  const whole = parseWhole(json);
  if (typeof whole === 'string' || whole.end === undefined) return whole;
  const shown = cutPlanAt(whole.plan, whole.end);
  return shown === undefined ? 'it ends before it starts' : { ...whole, plan: shown };
}

function readEntry(
  storage: Pick<PlanStorage, 'getItem'>,
  id: string,
  parse: (json: string) => ArchivedPlan | string = parseEntry,
): ArchivedPlan | undefined {
  const stored = storage.getItem(archiveKey(id));
  if (stored === null) {
    console.warn(`Dropping the archived plan ${id}: it is missing`);
    return undefined;
  }
  const entry = parse(stored);
  if (typeof entry === 'string') {
    console.warn(`Dropping the archived plan ${id}: ${entry}`);
    return undefined;
  }
  if (entry.id !== id) {
    console.warn(`Dropping the archived plan ${id}: it has another id`);
    return undefined;
  }
  return entry;
}

// indexReadable false: the list of past plans could not be read
export type ArchiveList = {
  readonly entries: readonly ArchivedPlan[];
  readonly dropped: number;
  readonly indexReadable: boolean;
};

export function loadArchive(storage: Pick<PlanStorage, 'getItem'>): ArchiveList {
  const ids = loadIds(storage);
  if (ids === undefined) return { entries: [], dropped: 0, indexReadable: false };
  const entries = ids.flatMap((id) => readEntry(storage, id) ?? []);
  entries.sort((a, b) => Date.parse(b.archivedAt) - Date.parse(a.archivedAt));
  return { entries, dropped: ids.length - entries.length, indexReadable: true };
}

// Newest first, each plan whole with its end, for an export that leaves nothing cut off
export function loadWholeArchive(storage: Pick<PlanStorage, 'getItem'>): {
  entries: ArchivedPlan[];
  droppedIds: string[];
  indexReadable: boolean;
} {
  const ids = loadIds(storage);
  if (ids === undefined) return { entries: [], droppedIds: [], indexReadable: false };
  const entries: ArchivedPlan[] = [];
  const droppedIds: string[] = [];
  for (const id of ids) {
    const entry = readEntry(storage, id, parseWhole);
    if (entry === undefined) droppedIds.push(id);
    else entries.push(entry);
  }
  entries.sort((a, b) => Date.parse(b.archivedAt) - Date.parse(a.archivedAt));
  return { entries, droppedIds, indexReadable: true };
}

export function loadArchived(
  storage: Pick<PlanStorage, 'getItem'>,
  id: string,
): { kind: 'ok'; entry: ArchivedPlan } | { kind: 'missing' } | { kind: 'unreadable' } {
  if (storage.getItem(archiveKey(id)) === null) return { kind: 'missing' };
  const entry = readEntry(storage, id);
  return entry === undefined ? { kind: 'unreadable' } : { kind: 'ok', entry };
}

// An unreadable index must not stall the chain, so it is copied aside and a fresh one started;
// the entries it listed stay on disk, unlisted
function writableIds(storage: PlanStorage): string[] | undefined {
  const ids = loadIds(storage);
  if (ids !== undefined) return ids;
  const stored = storage.getItem(ARCHIVE_KEY);
  if (stored === null || !storage.setItem(ARCHIVE_REJECTED_KEY, stored)) return undefined;
  console.warn(`Started a new archive list; the unreadable one is kept as ${ARCHIVE_REJECTED_KEY}`);
  return [];
}

// Entry first, then the index, so an index entry never points at an unwritten plan
export function archivePlan(storage: PlanStorage, entry: ArchivedPlan): boolean {
  const ids = writableIds(storage);
  if (ids === undefined) return false;
  if (!storage.setItem(archiveKey(entry.id), JSON.stringify(entry))) return false;
  if (ids.includes(entry.id)) return true;
  return storage.setItem(ARCHIVE_KEY, JSON.stringify([entry.id, ...ids]));
}

// A goal-race result given after its race plan was archived; the stored plan is left as it is
export function setArchivedResult(storage: PlanStorage, id: string, result: RaceResult): boolean {
  const stored = storage.getItem(archiveKey(id));
  if (stored === null || readEntry(storage, id)?.plan.request.kind !== 'race') return false;
  const raw = JSON.parse(stored) as Record<string, unknown>;
  return storage.setItem(archiveKey(id), JSON.stringify({ ...raw, raceResult: result }));
}

// Index first, then the entry, so the index never points at a missing plan; false when the index
// could not be written
export function unarchivePlan(storage: PlanStorage, id: string): boolean {
  const ids = writableIds(storage);
  if (ids === undefined) return false;
  if (
    ids.includes(id) &&
    !storage.setItem(ARCHIVE_KEY, JSON.stringify(ids.filter((i) => i !== id)))
  )
    return false;
  storage.removeItem(archiveKey(id));
  return true;
}
