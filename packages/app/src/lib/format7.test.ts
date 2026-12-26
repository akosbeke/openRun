import type { IsoDate, Plan } from '@plansays/engine';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import exportText from '../../../training/src/fixtures/format7/export.json?raw';
import savedPhone from '../../../training/src/fixtures/format7/phone.json';
import { movedPhone } from '../test/oldPhone';
import type { ExportSnapshot } from './export/collect';
import { PLAN_KEY, loadPlan } from './planStore';
import { mergeRestore } from './restore/merge';
import { readRestoreFile } from './restore/read';
import { checkStoredFormat } from './storedFormat';
import { SYNC_KEY, loadSyncState } from './sync/state';

// Files with what app 0.5.0 added to format 6 (see packages/training/src/format7.test.ts)
const today = '2026-12-08' as IsoDate;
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

it('a plan with sessions in another week is read as it is', () => {
  const storage = storageOf(phone);
  expect(checkStoredFormat(storage)).toBe('ok');
  const { plan, history } = JSON.parse(phone[PLAN_KEY] ?? '') as { plan: Plan; history: unknown[] };
  expect(history).toHaveLength(3);
  expect(loadPlan(storage)).toMatchObject({ status: 'ok', current: { plan, history } });
});

it('a phone keeps the plan of its server and a move to another week that waits to be sent', () => {
  const state = loadSyncState(storageOf(phone), today);
  expect(state).toEqual(JSON.parse(phone[SYNC_KEY] ?? ''));
  if (typeof state !== 'object') throw new Error('expected the state of the sync');
  expect(state.queue.map(({ operation }) => operation.op)).toEqual(['moveSession']);
});

it('an export of version 7 restores with its sessions in another week', () => {
  const file = readRestoreFile(exportText, today);
  if (typeof file === 'string') throw new Error(`refused: ${file}`);
  const { training } = JSON.parse(exportText) as ExportSnapshot;
  expect(file).toMatchObject({ planState: 'ok', unreadable: [], incomplete: false });
  expect(file.snapshot.training).toEqual(training);
  const here = { storage: storageOf({}), trackIds: [] };
  const { set } = mergeRestore(file, here, new Date(2026, 11, 8, 12)).changes;
  expect(JSON.parse(set.get(PLAN_KEY) ?? '')).toMatchObject({ plan: training?.plan });
});
