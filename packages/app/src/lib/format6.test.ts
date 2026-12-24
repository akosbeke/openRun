import type { IsoDate } from '@plansays/engine';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import exportText from '../../../training/src/fixtures/format6/export.json?raw';
import phone from '../../../training/src/fixtures/format6/phone.json';
import type { ExportSnapshot } from './export/collect';
import { mergeRestore } from './restore/merge';
import { readRestoreFile } from './restore/read';
import { START_TIMES_KEY } from './startTimeStore';
import { SYNC_KEY, loadSyncState } from './sync/state';
import { checkStoredFormat } from './storedFormat';
import { loadTrainingDocument } from './trainingStore';

// Files with what app 0.4.0 added to format 5 (see packages/training/src/format6.test.ts)
const today = '2026-12-14' as IsoDate;

const storageOf = (values: Record<string, string>) => ({
  getItem: (key: string) => values[key] ?? null,
  setItem: (key: string): boolean => {
    throw new Error(`reading repairs nothing, but wrote ${key}`);
  },
  removeItem: (key: string) => {
    throw new Error(`reading removes nothing, but removed ${key}`);
  },
  loaded: () => true,
});

beforeEach(() => void vi.spyOn(console, 'warn'));
afterEach(() => {
  // A reader says so when it drops something
  expect(console.warn).not.toHaveBeenCalled();
  vi.restoreAllMocks();
});

it('the start times on a phone are read as they are', () => {
  const storage = storageOf(phone);
  expect(checkStoredFormat(storage)).toBe('ok');
  expect(loadTrainingDocument(storage, today).doc.startTimes).toEqual(
    JSON.parse(phone[START_TIMES_KEY]),
  );
});

it('a phone keeps the start times of its server and one that waits to be sent', () => {
  const state = loadSyncState(storageOf(phone), today);
  expect(state).toEqual(JSON.parse(phone[SYNC_KEY]));
  if (typeof state !== 'object') throw new Error('expected the state of the sync');
  const waiting = state.queue.map(({ operation }) => {
    if (operation.op !== 'setStartTime') throw new Error(`unexpected ${operation.op}`);
    return [operation.args.plannedId, operation.args.time];
  });
  expect(waiting).toHaveLength(1);
  expect({ ...state.confirmed.doc.startTimes, ...Object.fromEntries(waiting) }).toEqual(
    JSON.parse(phone[START_TIMES_KEY]),
  );
});

it('an export of version 6 restores with its start times', () => {
  const file = readRestoreFile(exportText, today);
  if (typeof file === 'string') throw new Error(`refused: ${file}`);
  const { settings, training, pastPlans, fitness, startTimes, runs, activities, missing } =
    JSON.parse(exportText) as ExportSnapshot;
  expect(file).toMatchObject({ planState: 'ok', unreadable: [], incomplete: false });
  expect(file.snapshot).toEqual({
    settings,
    training,
    pastPlans,
    fitness,
    startTimes,
    runs,
    activities,
    missing,
  });
  const here = { storage: storageOf({}), trackIds: [] };
  const { set } = mergeRestore(file, here, new Date(2026, 11, 14, 12)).changes;
  expect(JSON.parse(set.get(START_TIMES_KEY) ?? '')).toEqual(startTimes);
});
