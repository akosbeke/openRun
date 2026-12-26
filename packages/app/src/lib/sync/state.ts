import type { IsoDate } from '@plansays/engine';
import {
  InvalidDocumentError,
  InvalidOperationError,
  checkDocument,
  needsExpect,
  parseOperation,
} from '@plansays/training';
import type { PlanStorage } from '../planStore';
import type { Connection, Hold, QueueEntry, SyncState } from './types';

export const SYNC_KEY = 'plansays.sync';

class InvalidSyncStateError extends Error {
  override readonly name = 'InvalidSyncStateError';
}

const fail = (what: string): never => {
  throw new InvalidSyncStateError(`${what} is not valid`);
};

const object = (v: unknown, what: string): Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : fail(what);

const text = (v: unknown, what: string): string =>
  typeof v === 'string' && v !== '' ? v : fail(what);

const version = (v: unknown, what: string): number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : fail(what);

const instant = (v: unknown, what: string): string =>
  typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? v : fail(what);

// URL.canParse is missing in older WebViews
function originOf(address: string): string | undefined {
  try {
    return new URL(address).origin;
  } catch (e) {
    if (e instanceof TypeError) return undefined;
    throw e;
  }
}

function checkConnection(v: unknown): Connection {
  const o = object(v, 'connection');
  const address = text(o.address, 'connection address');
  if (originOf(address) !== address) fail('connection address');
  return {
    address,
    account: text(o.account, 'connection account'),
    generation: text(o.generation, 'connection generation'),
  };
}

function checkEntry(v: unknown, today: IsoDate): QueueEntry {
  const o = object(v, 'queue entry');
  const operation = parseOperation(o.operation, today);
  if ((o.expect !== undefined) !== needsExpect(operation)) fail('queue entry expect');
  return {
    id: text(o.id, 'queue entry id'),
    base: version(o.base, 'queue entry base'),
    operation,
    ...(o.expect !== undefined && { expect: text(o.expect, 'queue entry expect') }),
  };
}

function checkHold(v: unknown): Hold {
  const o = object(v, 'hold');
  switch (o.kind) {
    case 'recheck':
      return {
        kind: 'recheck',
        id: text(o.id, 'hold id'),
        version: version(o.version, 'hold version'),
        document: checkDocument(o.document),
      };
    case 'updateServer':
    case 'updateApp':
    case 'tooLarge':
      return { kind: o.kind };
    case 'broken':
      return o.reason === 'idReused' || o.reason === 'invalid'
        ? { kind: 'broken', reason: o.reason }
        : fail('hold reason');
    default:
      return fail('hold kind');
  }
}

function checkState(v: unknown, today: IsoDate): SyncState {
  const o = object(v, 'sync state');
  const confirmed = object(o.confirmed, 'confirmed');
  if (!Array.isArray(o.queue)) fail('queue');
  const queue = (o.queue as unknown[]).map((e) => checkEntry(e, today));
  const ids = new Set(queue.map((e) => e.id));
  if (ids.size !== queue.length) fail('queue ids');
  const hold = o.hold === undefined ? undefined : checkHold(o.hold);
  if (hold?.kind === 'recheck' && !ids.has(hold.id)) fail('hold id');
  return {
    connection: checkConnection(o.connection),
    confirmed: {
      version: version(confirmed.version, 'confirmed version'),
      ...(confirmed.last !== undefined && { last: text(confirmed.last, 'confirmed last') }),
      doc: checkDocument(confirmed.doc),
    },
    queue,
    ...(hold !== undefined && { hold }),
    ...(o.syncedAt !== undefined && { syncedAt: instant(o.syncedAt, 'syncedAt') }),
  };
}

// A stored operation can be older than today but never newer, so it is checked against the phone's today
export function loadSyncState(
  storage: Pick<PlanStorage, 'getItem'>,
  today: IsoDate,
): SyncState | undefined | 'unreadable' {
  const stored = storage.getItem(SYNC_KEY);
  if (stored === null) return undefined;
  try {
    return checkState(JSON.parse(stored), today);
  } catch (e) {
    if (
      e instanceof InvalidSyncStateError ||
      e instanceof InvalidOperationError ||
      e instanceof InvalidDocumentError ||
      e instanceof SyntaxError
    )
      return 'unreadable';
    throw e;
  }
}

export function saveSyncState(storage: Pick<PlanStorage, 'setItem'>, state: SyncState): boolean {
  return storage.setItem(SYNC_KEY, JSON.stringify(state));
}

export function clearSyncState(storage: Pick<PlanStorage, 'removeItem'>): void {
  storage.removeItem(SYNC_KEY);
}
