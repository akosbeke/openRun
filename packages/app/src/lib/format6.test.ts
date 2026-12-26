import type { IsoDate } from '@plansays/engine';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import exportText from '../../../training/src/fixtures/format6/export.json?raw';
import savedPhone from '../../../training/src/fixtures/format6/phone.json';
import { movedPhone } from '../test/oldPhone';
import type { ExportSnapshot } from './export/collect';
import { PLAN_KEY, PLAN_VERSION, loadPlan } from './planStore';
import { mergeRestore } from './restore/merge';
import { readRestoreFile } from './restore/read';
import { START_TIMES_KEY } from './startTimeStore';
import { SYNC_KEY, loadSyncState } from './sync/state';
import { FORMAT_KEY, checkStoredFormat } from './storedFormat';
import { loadTrainingDocument } from './trainingStore';

// Files with what app 0.4.0 added to format 5 (see packages/training/src/format6.test.ts)
const today = '2026-12-14' as IsoDate;
const phone = movedPhone(savedPhone);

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
  const setItem = vi.fn(() => true);
  expect(checkStoredFormat({ ...storage, setItem })).toBe('ok');
  expect(setItem.mock.calls).toEqual([['plansays.format', '7']]);
  expect(loadTrainingDocument(storage, today).doc.startTimes).toEqual(
    JSON.parse(phone[START_TIMES_KEY] ?? ''),
  );
});

it('a plan on a phone is read as it is, with the one after it', () => {
  const { training } = JSON.parse(exportText) as ExportSnapshot;
  if (!training?.next) throw new Error('the export has no plan with a next one');
  const { id: currentId, plan, history, fallback, goalDismissed } = training;
  const { linedUp: lined, ...next } = training.next;
  const current = { plan, history };
  const rest = { currentId, fallback, goalDismissed, next: { ...next, lined } };
  const storage = storageOf({
    [FORMAT_KEY]: '6',
    [PLAN_KEY]: JSON.stringify({ version: PLAN_VERSION, ...current, ...rest }),
  });
  expect(checkStoredFormat({ ...storage, setItem: () => true })).toBe('ok');
  expect(loadPlan(storage)).toEqual({ status: 'ok', current, ...rest });
});

it('a phone keeps the start times of its server and one that waits to be sent', () => {
  const state = loadSyncState(storageOf(phone), today);
  expect(state).toEqual(JSON.parse(phone[SYNC_KEY] ?? ''));
  if (typeof state !== 'object') throw new Error('expected the state of the sync');
  const waiting = state.queue.map(({ operation }) => {
    if (operation.op !== 'setStartTime') throw new Error(`unexpected ${operation.op}`);
    return [operation.args.plannedId, operation.args.time];
  });
  expect(waiting).toHaveLength(1);
  expect({ ...state.confirmed.doc.startTimes, ...Object.fromEntries(waiting) }).toEqual(
    JSON.parse(phone[START_TIMES_KEY] ?? ''),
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
