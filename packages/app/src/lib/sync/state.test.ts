import type { IsoDate } from '@plansays/engine';
import { emptyDocument, makeOperation } from '@plansays/training';
import type { Operation, TrainingDocument } from '@plansays/training';
import { describe, expect, it } from 'vitest';
import { chainOf } from '../export/collect';
import type { ExportTraining } from '../export/collect';
import exampleJson from '../export/example-export.json';
import { SYNC_KEY, clearSyncState, loadSyncState, saveSyncState } from './state';
import type { Hold, SyncState } from './types';

const today = '2026-12-16' as IsoDate;
const now = { today, at: '2026-12-16T09:30:00.000Z' };

const doc: TrainingDocument = {
  ...emptyDocument,
  chain: chainOf((exampleJson as unknown as { training: ExportTraining }).training),
  unit: 'mi',
};

const operation: Operation = makeOperation(
  { op: 'easeBackIn', args: {}, entry: { id: 'entry-1', note: { kind: 'easeBackIn' } } },
  now,
  [],
);

const state: SyncState = {
  connection: { address: 'https://run.example.com', account: 'account-1', generation: 'gen-1' },
  confirmed: { version: 3, last: 'op-3', doc },
  queue: [{ id: '6f1c2f7e-0000-4000-8000-000000000001', base: 3, operation, expect: 'abc123' }],
  hold: { kind: 'recheck', id: '6f1c2f7e-0000-4000-8000-000000000001', version: 4, document: doc },
  syncedAt: '2026-12-16T09:00:00.000Z',
};

const memoryStorage = () => {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => (data.set(k, v), true),
    removeItem: (k: string) => void data.delete(k),
  };
};

const storedWith = (change: (raw: Record<string, unknown>) => void) => {
  const storage = memoryStorage();
  const raw = JSON.parse(JSON.stringify(state)) as Record<string, unknown>;
  change(raw);
  storage.data.set(SYNC_KEY, JSON.stringify(raw));
  return storage;
};

describe('sync state', () => {
  it('a saved state loads back equal', () => {
    const storage = memoryStorage();
    expect(saveSyncState(storage, state)).toBe(true);
    expect(loadSyncState(storage, today)).toEqual(state);
  });

  it('a state saved before the phone kept the id of the last change still loads', () => {
    const storage = storedWith((raw) => delete (raw.confirmed as { last?: string }).last);
    expect(loadSyncState(storage, today)).toEqual({ ...state, confirmed: { version: 3, doc } });
  });

  it('nothing stored loads undefined', () => {
    expect(loadSyncState(memoryStorage(), today)).toBeUndefined();
  });

  it('a cleared state loads undefined', () => {
    const storage = memoryStorage();
    saveSyncState(storage, state);
    clearSyncState(storage);
    expect(loadSyncState(storage, today)).toBeUndefined();
  });

  it('a stored queue entry with an operation that fails parseOperation makes the state unreadable', () => {
    const storage = storedWith((raw) => {
      raw.queue = [{ ...state.queue[0], operation: { ...operation, op: 'nonsense' } }];
    });
    expect(loadSyncState(storage, today)).toBe('unreadable');
  });

  it('a confirmed document that fails checkDocument makes the state unreadable', () => {
    const storage = storedWith((raw) => {
      (raw.confirmed as { doc: unknown }).doc = { pastPlans: 'no' };
    });
    expect(loadSyncState(storage, today)).toBe('unreadable');
  });

  it('a hold of an unknown kind makes the state unreadable', () => {
    const storage = storedWith((raw) => {
      raw.hold = { kind: 'melted' };
    });
    expect(loadSyncState(storage, today)).toBe('unreadable');
  });

  it('text that is not JSON makes the state unreadable', () => {
    const storage = memoryStorage();
    storage.data.set(SYNC_KEY, '{');
    expect(loadSyncState(storage, today)).toBe('unreadable');
  });

  it('a connection address with a trailing slash makes the state unreadable', () => {
    const storage = storedWith((raw) => {
      (raw.connection as { address: string }).address = 'https://run.example.com/';
    });
    expect(loadSyncState(storage, today)).toBe('unreadable');
  });

  it('a state without a hold or a sync time loads without them', () => {
    const storage = memoryStorage();
    const bare: SyncState = { connection: state.connection, confirmed: state.confirmed, queue: [] };
    saveSyncState(storage, bare);
    expect(loadSyncState(storage, today)).toEqual(bare);
  });

  it('a stored operation dated more than a day after today makes the state unreadable', () => {
    const storage = storedWith((raw) => {
      raw.queue = [{ ...state.queue[0], operation: { ...operation, today: '2026-12-18' } }];
    });
    expect(loadSyncState(storage, today)).toBe('unreadable');
  });

  it('a queue with an id twice makes the state unreadable', () => {
    const storage = storedWith((raw) => {
      raw.queue = [state.queue[0], state.queue[0]];
    });
    expect(loadSyncState(storage, today)).toBe('unreadable');
  });

  it('a recheck hold on a change not in the queue makes the state unreadable', () => {
    const storage = storedWith((raw) => {
      raw.hold = { ...state.hold, id: 'op-gone' };
    });
    expect(loadSyncState(storage, today)).toBe('unreadable');
  });

  it('a plan change without expect makes the state unreadable', () => {
    const storage = storedWith((raw) => {
      raw.queue = [{ ...state.queue[0], expect: undefined }];
    });
    expect(loadSyncState(storage, today)).toBe('unreadable');
  });

  it('expect on a change that needs none makes the state unreadable', () => {
    const unit = makeOperation({ op: 'setUnit', args: { unit: 'km' } }, now, []);
    const storage = storedWith((raw) => {
      raw.queue = [{ id: 'q1', base: 3, operation: unit, expect: 'abc123' }];
      delete raw.hold;
    });
    expect(loadSyncState(storage, today)).toBe('unreadable');
  });

  it('a queue that is not a list makes the state unreadable', () => {
    const storage = storedWith((raw) => {
      raw.queue = {};
    });
    expect(loadSyncState(storage, today)).toBe('unreadable');
  });

  it.each<Hold>([
    { kind: 'updateServer' },
    { kind: 'updateApp' },
    { kind: 'tooLarge' },
    { kind: 'broken', reason: 'idReused' },
    { kind: 'broken', reason: 'invalid' },
  ])('a $kind hold loads back equal', (hold) => {
    const storage = memoryStorage();
    saveSyncState(storage, { ...state, hold });
    expect(loadSyncState(storage, today)).toEqual({ ...state, hold });
  });
});
