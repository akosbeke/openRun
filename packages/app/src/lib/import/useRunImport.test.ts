import { act, renderHook, waitFor } from '@testing-library/react';
import { changeDays, moveSession, watchWorkout } from '@plansays/engine';
import type { RunRecord, RunSession, RunSummary } from '@plansays/engine';
import { emptyDocument, newChainState } from '@plansays/training';
import type {
  ImportInput,
  ImportOutcome,
  ImportState,
  Operation,
  TrainingDocument,
} from '@plansays/training';
import { afterEach, beforeEach, vi } from 'vitest';
import type { Mock } from 'vitest';
import { fixturePlans } from '../../test/plans';
import { readWriteStorage } from '../storage';
import { SENT_KEY } from '../watch/sync';
import { PLAN_KEY } from '../planStore';
import { ACTIVITIES_KEY } from '../activityStore';
import { RUN_SUMMARIES_KEY } from '../runStore';
import { createTrainingStore } from '../trainingStore';
import type { RunsOperation, TrainingStore } from '../trainingStore';
import type { TrackStore } from '../trackStore';
import { IMPORT_KEY } from './importState';
import { IMPORT_FAILED_KEY } from './importStatus';
import { openPlace } from '../navigation';
import { useRunImport } from './useRunImport';

const plugin = vi.hoisted(() => ({
  status: vi.fn(),
  foundRuns: vi.fn(),
  foundActivities: vi.fn(),
  efforts: vi.fn(),
  notify: vi.fn(),
  markHandled: vi.fn(),
  deletedRuns: vi.fn(),
  confirmDeleted: vi.fn(),
  finished: vi.fn(),
  addListener: vi.fn(),
}));
vi.mock('@plansays/capacitor-watch', () => ({ RunImport: plugin }));
const native = vi.hoisted(() => ({ on: true }));
vi.mock('@capacitor/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@capacitor/core')>();
  return { ...actual, Capacitor: { ...actual.Capacitor, isNativePlatform: () => native.on } };
});
const gatherImport = vi.hoisted(() => vi.fn());
const noticesOf = vi.hoisted(() => vi.fn());
vi.mock('./runImport', () => ({ gatherImport, noticesOf }));
const flushStorage = vi.hoisted(() => vi.fn());
vi.mock('../storage', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../storage')>()),
  flushStorage,
}));

const plan = fixturePlans.benchmark;
const run = plan.weeks.flatMap((w) => w.sessions).find((s) => s.kind === 'run') as RunSession;
const treadmill: ImportState['treadmill'] = [
  { planId: 'p1', plannedId: run.id, date: run.date, effort: 7 },
];
const chain = newChainState(plan, 'p1');
const workout = watchWorkout(run, 'outdoor', 'km');

const record: RunRecord = {
  id: 'w1',
  source: { bundleId: 'com.apple.health.test' },
  start: '2026-11-16T10:00:00.000Z',
  end: '2026-11-16T10:30:00.000Z',
  date: run.date,
  location: 'outdoor',
  distanceM: 5000,
  movingS: 1800,
  elapsedS: 1800,
  track: [],
};

const nativeActivity = {
  workoutId: 'a1',
  start: '2026-11-14T08:00:00.000Z',
  end: '2026-11-14T10:00:00.000Z',
  type: 'hike',
  durationS: 7000,
  source: { bundleId: 'com.apple.health.test', name: 'Workout' },
};

const input: Omit<ImportInput, 'moveEntryId'> = {
  runs: [],
  unreadable: [],
  sent: {},
  recordOnly: false,
  fromWatch: [],
  treadmill: [],
  efforts: [],
};
const notice = {
  id: `run-${run.id}`,
  title: 'How did it feel?',
  body: 'Add it.',
  route: '#/today',
};

const outcome = (over: Partial<ImportOutcome> = {}): ImportOutcome => ({
  kind: 'import',
  moved: [{ sessionId: run.id, fromDate: run.date }],
  imported: [],
  newTreadmill: [],
  unlogged: [],
  logged: [],
  handledWorkoutIds: ['w1'],
  handledPlanIds: ['p1'],
  records: [],
  waiting: false,
  followerChanged: false,
  // A fresh copy each pass, as a pass reads the list back from storage
  state: { fromWatch: [], treadmill: treadmill.map((t) => ({ ...t })) },
  warnings: [],
  ...over,
});

const summaryOf = (id: string) => ({ id }) as RunSummary;

// The store as the hook sees it: each operation changes the document at once, and every save
// reports `saved`. An import returns `imports()` and keeps its records.
type FakeStore = {
  saved: boolean;
  imports: () => ImportOutcome;
  doc: Mock<() => TrainingDocument>;
  dispatch: Mock<TrainingStore['dispatch']>;
  dispatchRuns: Mock<TrainingStore['dispatchRuns']>;
};
function fakeStore(initial: TrainingDocument): FakeStore {
  let doc = initial;
  const fake: FakeStore = {
    saved: true,
    imports: () => outcome(),
    doc: vi.fn(() => doc),
    dispatch: vi.fn<TrainingStore['dispatch']>((op: Operation) => {
      if (op.op === 'recordActivities') {
        doc = { ...doc, activities: [...doc.activities, ...op.args.records] };
      } else if (op.op === 'deleteActivities') {
        doc = { ...doc, activities: doc.activities.filter((a) => !op.args.ids.includes(a.id)) };
      } else {
        throw new Error(`unexpected ${op.op}`);
      }
      return {
        outcome: { kind: 'none' },
        saved: fake.saved,
        archiveFailed: false,
        logUnsaved: false,
      };
    }),
    dispatchRuns: vi.fn<TrainingStore['dispatchRuns']>(async (op: RunsOperation) => {
      if (op.op === 'importRuns') {
        const result = fake.imports();
        const held = new Set(doc.runs.map((r) => r.id));
        const fresh = result.records.filter((r) => !held.has(r.id)).map((r) => summaryOf(r.id));
        doc = { ...doc, runs: [...doc.runs, ...fresh] };
        return { outcome: result, saved: fake.saved, archiveFailed: false, logUnsaved: false };
      }
      if (op.op === 'deleteRuns') {
        doc = { ...doc, runs: doc.runs.filter((r) => !op.args.ids.includes(r.id)) };
        const none = { kind: 'none' } as const;
        return { outcome: none, saved: fake.saved, archiveFailed: false, logUnsaved: false };
      }
      throw new Error(`unexpected ${op.op}`);
    }),
  };
  return fake;
}

const listeners = new Map<string, (data: unknown) => void>();
let store: FakeStore;
let recordOnly: boolean;

beforeEach(() => {
  localStorage.clear();
  listeners.clear();
  store = fakeStore({ ...emptyDocument, chain, unit: 'km' });
  recordOnly = false;
  gatherImport.mockResolvedValue({ input, failed: 0 });
  noticesOf.mockReturnValue([notice]);
  plugin.status.mockResolvedValue({ available: true, asked: true, historyAsked: true });
  flushStorage.mockResolvedValue(undefined);
  plugin.notify.mockResolvedValue(undefined);
  plugin.markHandled.mockResolvedValue(undefined);
  plugin.foundActivities.mockResolvedValue({ activities: [] });
  plugin.deletedRuns.mockResolvedValue({ workoutIds: [], anchor: 'a0' });
  plugin.confirmDeleted.mockResolvedValue(undefined);
  plugin.finished.mockResolvedValue(undefined);
  plugin.addListener.mockImplementation(async (event: string, fn: (data: unknown) => void) => {
    listeners.set(event, fn);
    return { remove: async () => void listeners.delete(event) };
  });
});
afterEach(() => {
  native.on = true;
  vi.resetAllMocks();
  window.location.hash = '';
});

const options = (over: Partial<Parameters<typeof useRunImport>[0]> = {}) => ({
  chain,
  enabled: true,
  recordOnly,
  doc: store.doc,
  dispatch: store.dispatch,
  dispatchRuns: store.dispatchRuns,
  unsavedImport: () => undefined,
  ...over,
});

const mount = (enabled = true, onPassEnd?: () => void) =>
  renderHook(() => useRunImport(options({ enabled, ...(onPassEnd && { onPassEnd }) })));

const importOps = () =>
  store.dispatchRuns.mock.calls.map(([op]) => op).filter((op) => op.op === 'importRuns');
const order = (fn: { mock: { invocationCallOrder: number[] } }, i = 0) =>
  fn.mock.invocationCallOrder[i] ?? Infinity;

describe('useRunImport', () => {
  it('runs a pass on mount and sends the import to the store', async () => {
    localStorage.setItem(
      SENT_KEY,
      JSON.stringify({
        p1: { plannedId: 'a', workout, language: 'en' },
        p2: { plannedId: 'b', workout, language: 'en' },
      }),
    );
    const { result: hook } = mount();
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
    expect(gatherImport).toHaveBeenCalledOnce();
    expect(gatherImport.mock.calls[0]?.[0]).toEqual({ plugin, storage: readWriteStorage });
    expect(gatherImport.mock.calls[0]?.[2]).toBe(false);
    expect(importOps()).toEqual([
      expect.objectContaining({
        op: 'importRuns',
        args: { ...input, moveEntryId: expect.any(String) },
        today: gatherImport.mock.calls[0]?.[1],
        waiting: [],
      }),
    ]);
    expect(Object.keys(JSON.parse(localStorage.getItem(SENT_KEY) ?? '{}'))).toEqual(['p2']);
    expect(plugin.notify).toHaveBeenCalledWith(notice);
    expect(plugin.markHandled).toHaveBeenCalledWith({ workoutIds: ['w1'] });
    await waitFor(() =>
      expect(hook.current.pendingTreadmill).toEqual([{ ...treadmill[0], sessionId: run.id }]),
    );
  });

  it('gives the notices the document before and after the import', async () => {
    const before = store.doc();
    mount();
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
    const [given, after, result, today] = noticesOf.mock.calls[0] ?? [];
    expect(given).toBe(before);
    expect(after).toBe(store.doc.mock.results.at(-1)?.value);
    expect(result).toEqual(outcome());
    expect(today).toBe(gatherImport.mock.calls[0]?.[1]);
  });

  it('passes record-only mode to the import', async () => {
    recordOnly = true;
    mount();
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
    expect(gatherImport.mock.calls[0]?.[2]).toBe(true);
  });

  it('marks runs handled only after saving', async () => {
    mount();
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
    const flushed = flushStorage.mock.invocationCallOrder.at(-1);
    expect(order(store.dispatchRuns)).toBeLessThan(flushed ?? 0);
    expect(flushed).toBeLessThan(order(plugin.notify));
    expect(order(plugin.notify)).toBeLessThan(order(plugin.markHandled));
    expect(order(plugin.markHandled)).toBeLessThan(order(plugin.finished));
  });

  it('acknowledges the runs only once the store has saved them', async () => {
    let release: () => void = () => undefined;
    store.dispatchRuns.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = () =>
            resolve({ outcome: outcome(), saved: true, archiveFailed: false, logUnsaved: false });
        }),
    );
    mount();
    await waitFor(() => expect(store.dispatchRuns).toHaveBeenCalledOnce());
    await act(() => Promise.resolve());
    expect(flushStorage).not.toHaveBeenCalled();
    expect(plugin.markHandled).not.toHaveBeenCalled();
    release();
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
    expect(plugin.markHandled).toHaveBeenCalledOnce();
  });

  it('flushes only the plan and import state before the ack', async () => {
    mount();
    await waitFor(() => expect(plugin.markHandled).toHaveBeenCalledOnce());
    expect(flushStorage).toHaveBeenCalledWith([PLAN_KEY, IMPORT_KEY]);
  });

  it('leaves the runs unhandled when the import cannot be saved', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    store.saved = false;
    mount();
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
    expect(store.dispatchRuns).toHaveBeenCalledOnce();
    expect(error).toHaveBeenCalledOnce();
    expect(plugin.notify).not.toHaveBeenCalled();
    expect(plugin.markHandled).not.toHaveBeenCalled();
  });

  it.each([
    ['acknowledges the runs once an import refused before is saved', true],
    ['keeps the runs unhandled while the store still cannot save', false],
  ])('%s, on the next pass', async (_name, kept) => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    store.saved = false;
    mount();
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
    expect(plugin.markHandled).not.toHaveBeenCalled();

    store.saved = kept;
    await waitFor(() => expect(listeners.has('runsChanged')).toBe(true));
    act(() => listeners.get('runsChanged')?.({}));
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledTimes(2));
    expect(store.dispatchRuns).toHaveBeenCalledTimes(2);
    expect(plugin.markHandled).toHaveBeenCalledTimes(kept ? 1 : 0);
    if (!kept) return;
    expect(order(store.dispatchRuns, 1)).toBeLessThan(order(plugin.markHandled));
  });

  it('leaves the runs unhandled until the saved plan is on disk', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    flushStorage.mockRejectedValue(new Error('disk full'));
    mount();
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
    expect(store.dispatchRuns).toHaveBeenCalledOnce();
    expect(error).toHaveBeenCalledOnce();
    expect(plugin.notify).not.toHaveBeenCalled();
    expect(plugin.markHandled).not.toHaveBeenCalled();
  });

  it('keeps the sent workouts of runs it could not mark handled', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    localStorage.setItem(
      SENT_KEY,
      JSON.stringify({
        p1: { plannedId: 'a', workout, language: 'en' },
        p2: { plannedId: 'b', workout, language: 'en' },
      }),
    );
    plugin.markHandled.mockRejectedValue(new Error('store locked'));
    mount();
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
    expect(error).toHaveBeenCalledOnce();
    expect(Object.keys(JSON.parse(localStorage.getItem(SENT_KEY) ?? '{}'))).toEqual(['p1', 'p2']);
  });

  it('never acknowledges a run while the store refuses every save, even on a later pass', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    store.saved = false;
    mount();
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
    await waitFor(() => expect(listeners.has('runsChanged')).toBe(true));
    act(() => listeners.get('runsChanged')?.({}));
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledTimes(2));
    expect(importOps()).toHaveLength(2);
    expect(error).toHaveBeenCalledTimes(2);
    expect(plugin.markHandled).not.toHaveBeenCalled();
  });

  it('logs the warnings of the import', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    store.imports = () => outcome({ warnings: ['Dropped a step'] });
    mount();
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
    expect(warn).toHaveBeenCalledWith('Dropped a step');
  });

  it('a failed pass records the failure', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    gatherImport.mockRejectedValue(new Error('boom'));
    const { result: hook } = mount();
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
    await waitFor(() => expect(localStorage.getItem(IMPORT_FAILED_KEY)).not.toBeNull());
    await waitFor(() => expect(hook.current.importFailedAt).toBeDefined());
    expect(hook.current.importFailedAt).toBe(
      JSON.parse(localStorage.getItem(IMPORT_FAILED_KEY) ?? '{}').at,
    );
    expect(error).toHaveBeenCalledOnce();
  });

  it('shows a failure that storage cannot keep', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const setItem = vi.spyOn(readWriteStorage, 'setItem').mockReturnValue(false);
    store.saved = false;
    const { result: hook } = mount();
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
    expect(localStorage.getItem(IMPORT_FAILED_KEY)).toBeNull();
    expect(hook.current.importFailedAt).toBeDefined();
    setItem.mockRestore();
  });

  it('a successful pass clears it', async () => {
    localStorage.setItem(IMPORT_FAILED_KEY, JSON.stringify({ at: '2026-12-13T13:02:00.000Z' }));
    const { result: hook } = mount();
    expect(hook.current.importFailedAt).toBe('2026-12-13T13:02:00.000Z');
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
    await waitFor(() => expect(localStorage.getItem(IMPORT_FAILED_KEY)).toBeNull());
    await waitFor(() => expect(hook.current.importFailedAt).toBeUndefined());
  });

  it('a pass that waits on an unreadable sent record records the failure', async () => {
    store.imports = () => outcome({ waiting: true });
    const { result: hook } = mount();
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
    await waitFor(() => expect(localStorage.getItem(IMPORT_FAILED_KEY)).not.toBeNull());
    await waitFor(() => expect(hook.current.importFailedAt).toBeDefined());
  });

  it('a pass that skipped a workout it could not read records the failure and keeps the others', async () => {
    gatherImport.mockResolvedValue({ input, failed: 1 });
    const { result: hook } = mount();
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
    expect(store.dispatchRuns).toHaveBeenCalledOnce();
    expect(plugin.markHandled).toHaveBeenCalledWith({ workoutIds: ['w1'] });
    expect(localStorage.getItem(IMPORT_FAILED_KEY)).not.toBeNull();
    await waitFor(() => expect(hook.current.importFailedAt).toBeDefined());
  });

  it('a pass whose only problem is workouts the watch gave up on clears the failure line', async () => {
    localStorage.setItem(IMPORT_FAILED_KEY, JSON.stringify({ at: '2026-12-13T13:02:00.000Z' }));
    store.imports = () => outcome({ handledWorkoutIds: ['w1', 'w2'] });
    const { result: hook } = mount();
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
    expect(plugin.markHandled).toHaveBeenCalledWith({ workoutIds: ['w1', 'w2'] });
    expect(localStorage.getItem(IMPORT_FAILED_KEY)).toBeNull();
    expect(hook.current.importFailedAt).toBeUndefined();
  });

  it('a locked phone does not count as a failure', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const previous = JSON.stringify({ at: '2026-12-13T13:02:00.000Z' });
    localStorage.setItem(IMPORT_FAILED_KEY, previous);
    gatherImport.mockRejectedValue({ code: 'locked' });
    const { result: hook } = mount();
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
    expect(localStorage.getItem(IMPORT_FAILED_KEY)).toBe(previous);
    expect(hook.current.importFailedAt).toBe('2026-12-13T13:02:00.000Z');
    expect(info).toHaveBeenCalledOnce();
  });

  it('keeps the pending treadmill list when a pass leaves it unchanged', async () => {
    const { result: hook } = mount();
    await waitFor(() =>
      expect(hook.current.pendingTreadmill).toEqual([{ ...treadmill[0], sessionId: run.id }]),
    );
    const first = hook.current.pendingTreadmill;
    await waitFor(() => expect(listeners.has('runsChanged')).toBe(true));
    act(() => listeners.get('runsChanged')?.({}));
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledTimes(2));
    await act(() => Promise.resolve());
    expect(importOps()).toHaveLength(2);
    expect(hook.current.pendingTreadmill).toBe(first);
  });

  it('calls finished after a failing pass', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    gatherImport.mockRejectedValue(new Error('health store'));
    mount();
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
    expect(error).toHaveBeenCalledOnce();
    expect(store.dispatchRuns).not.toHaveBeenCalled();
    expect(plugin.markHandled).not.toHaveBeenCalled();
  });

  it('waits until Health history access was asked', async () => {
    plugin.status.mockResolvedValue({ available: true, asked: false, historyAsked: false });
    const { result: hook } = mount();
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
    expect(gatherImport).not.toHaveBeenCalled();
    expect(store.dispatchRuns).not.toHaveBeenCalled();
    expect(plugin.markHandled).not.toHaveBeenCalled();
    expect(plugin.deletedRuns).not.toHaveBeenCalled();
    expect(hook.current.importFailedAt).toBeUndefined();

    // Answered: the next trigger imports
    plugin.status.mockResolvedValue({ available: true, asked: false, historyAsked: true });
    await waitFor(() => expect(listeners.has('runsChanged')).toBe(true));
    act(() => listeners.get('runsChanged')?.({}));
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledTimes(2));
    expect(gatherImport).toHaveBeenCalledOnce();
    expect(plugin.markHandled).toHaveBeenCalledOnce();
  });

  it('runs no pass while the loop is off', async () => {
    mount(false);
    await waitFor(() => expect(listeners.has('notificationTap')).toBe(true));
    document.dispatchEvent(new Event('visibilitychange'));
    await act(() => Promise.resolve());
    expect(gatherImport).not.toHaveBeenCalled();
    expect(listeners.has('runsChanged')).toBe(false);
  });

  it('hides a stored failure while the loop is off and keeps it stored', async () => {
    const previous = JSON.stringify({ at: '2026-12-13T13:02:00.000Z' });
    localStorage.setItem(IMPORT_FAILED_KEY, previous);
    const { result: hook } = mount(false);
    expect(hook.current.importFailedAt).toBeUndefined();
    expect(localStorage.getItem(IMPORT_FAILED_KEY)).toBe(previous);
  });

  it('runs again when the watch finds runs or the app comes back', async () => {
    mount();
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(listeners.has('runsChanged')).toBe(true));
    act(() => listeners.get('runsChanged')?.({}));
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledTimes(2));
    document.dispatchEvent(new Event('visibilitychange'));
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledTimes(3));
    expect(gatherImport).toHaveBeenCalledTimes(3);
  });

  it('onPassEnd fires after each pass', async () => {
    const onPassEnd = vi.fn();
    mount(true, onPassEnd);
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
    expect(onPassEnd).toHaveBeenCalledOnce();
    expect(order(store.dispatchRuns)).toBeLessThan(order(onPassEnd));
    expect(order(onPassEnd)).toBeLessThan(order(plugin.finished));

    // Also after a pass that failed
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    gatherImport.mockRejectedValue(new Error('health store'));
    await waitFor(() => expect(listeners.has('runsChanged')).toBe(true));
    act(() => listeners.get('runsChanged')?.({}));
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledTimes(2));
    expect(onPassEnd).toHaveBeenCalledTimes(2);
    expect(error).toHaveBeenCalledOnce();
  });

  it('onPassEnd waits while the phone is locked, as a run on the last day may not be read yet', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    gatherImport.mockRejectedValueOnce({ code: 'locked' });
    const onPassEnd = vi.fn();
    mount(true, onPassEnd);
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
    expect(onPassEnd).not.toHaveBeenCalled();

    // Unlocked: the pass reads the runs, then the chain may move on
    await waitFor(() => expect(listeners.has('runsChanged')).toBe(true));
    act(() => listeners.get('runsChanged')?.({}));
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledTimes(2));
    expect(onPassEnd).toHaveBeenCalledOnce();
  });

  it('runs one pass at a time and once more for the requests made meanwhile', async () => {
    let release: () => void = () => undefined;
    gatherImport.mockImplementationOnce(
      () => new Promise((resolve) => (release = () => resolve({ input, failed: 0 }))),
    );
    mount();
    await waitFor(() => expect(listeners.has('runsChanged')).toBe(true));
    await waitFor(() => expect(gatherImport).toHaveBeenCalledTimes(1));
    act(() => listeners.get('runsChanged')?.({}));
    act(() => listeners.get('runsChanged')?.({}));
    expect(gatherImport).toHaveBeenCalledTimes(1);
    release();
    await waitFor(() => expect(plugin.finished).toHaveBeenCalled());
    await act(() => Promise.resolve());
    expect(gatherImport).toHaveBeenCalledTimes(2);
    // The second pass starts once the first one's import is saved
    expect(order(store.dispatchRuns)).toBeLessThan(order(gatherImport, 1));
  });

  it('forgets the treadmill run of an unlinked run', async () => {
    const waiting = { ...treadmill[0], workoutId: 'w1' };
    localStorage.setItem(IMPORT_KEY, JSON.stringify({ fromWatch: [], treadmill: [waiting] }));
    native.on = false;
    const { result: hook } = mount();
    expect(hook.current.pendingTreadmill).toHaveLength(1);
    act(() => hook.current.forgetTreadmill('w2'));
    expect(hook.current.pendingTreadmill).toHaveLength(1);
    act(() => hook.current.forgetTreadmill('w1'));
    expect(hook.current.pendingTreadmill).toEqual([]);
  });

  describe('when a change of days gives a moved treadmill run another planned day', () => {
    const [was, now, held] = ['2026-12-07-run-1', '2026-12-12-run-1', '2026-12-06-run-1'];
    const waiting = (plannedId: string) => ({ planId: 'p1', plannedId, date: '2026-12-06' });
    const before = newChainState(moveSession(plan, was, '2026-12-06').proposed, 'p1');
    const days = {
      availableDays: ['mon', 'tue', 'thu', 'sat'],
      longRunDay: 'sat',
      runsPerWeek: 4,
    } as const;
    const changed = changeDays(before.current.plan, { from: '2026-12-07', days }, '2026-12-01');
    const after = newChainState(changed.proposed, 'p1');

    it('still waits for its speeds, at once', () => {
      localStorage.setItem(
        IMPORT_KEY,
        JSON.stringify({ fromWatch: [], treadmill: [waiting(was)] }),
      );
      native.on = false;
      const { result: hook, rerender } = renderHook(
        (current: typeof before) => useRunImport(options({ chain: current })),
        { initialProps: before },
      );
      expect(hook.current.pendingTreadmill).toEqual([{ ...waiting(was), sessionId: held }]);
      rerender(after);
      expect(hook.current.pendingTreadmill).toEqual([{ ...waiting(now), sessionId: held }]);
    });

    it('is followed by a pass that read the notes before the change', async () => {
      let release: () => void = () => undefined;
      gatherImport.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            const sent = { s1: { plannedId: was, workout } };
            release = () =>
              resolve({ input: { ...input, sent, treadmill: [waiting(was)] }, failed: 0 });
          }),
      );
      let chainNow = before;
      store.doc.mockImplementation(() => ({ ...emptyDocument, chain: chainNow, unit: 'km' }));
      mount();
      await waitFor(() => expect(gatherImport).toHaveBeenCalledOnce());
      chainNow = after;
      release();
      await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
      const [op] = importOps();
      expect(op?.op === 'importRuns' && op.args).toMatchObject({
        sent: { s1: { plannedId: now } },
        treadmill: [waiting(now)],
      });
    });
  });

  it('a pass that read the treadmill run before it was unlinked does not bring it back', async () => {
    const [item] = treadmill;
    if (!item) throw new Error('expected a treadmill run');
    const read = [
      { ...item, workoutId: 'w1' },
      { ...item, plannedId: 'other', workoutId: 'w2' },
    ];
    let release: () => void = () => undefined;
    gatherImport.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = () => resolve({ input: { ...input, treadmill: read }, failed: 0 });
        }),
    );
    const { result: hook } = mount();
    await waitFor(() => expect(gatherImport).toHaveBeenCalledOnce());
    act(() => hook.current.forgetTreadmill('w1'));
    release();
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
    const [op] = importOps();
    expect(op?.op === 'importRuns' && op.args.treadmill).toEqual([read[1]]);
  });

  it('a pass whose import saves while the run is unlinked does not bring it back', async () => {
    const [item] = treadmill;
    if (!item) throw new Error('expected a treadmill run');
    const state = { fromWatch: [], treadmill: [{ ...item, workoutId: 'w1' }] };
    let release: () => void = () => undefined;
    store.dispatchRuns.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = () =>
            resolve({
              outcome: outcome({ state }),
              saved: true,
              archiveFailed: false,
              logUnsaved: false,
            });
        }),
    );
    const { result: hook } = mount();
    await waitFor(() => expect(store.dispatchRuns).toHaveBeenCalledOnce());
    act(() => hook.current.forgetTreadmill('w1'));
    release();
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
    expect(hook.current.pendingTreadmill).toEqual([]);
  });

  it('makes a new undo entry id for each import', async () => {
    mount();
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
    act(() => listeners.get('runsChanged')?.({}));
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledTimes(2));
    const [first, second] = importOps().map((op) =>
      op.op === 'importRuns' ? op.args.moveEntryId : undefined,
    );
    expect(first).toEqual(expect.any(String));
    expect(second).toEqual(expect.any(String));
    expect(first).not.toBe(second);
  });

  it('confirms the deletion anchor only after the records are removed', async () => {
    store = fakeStore({ ...store.doc(), runs: [summaryOf('w2'), summaryOf('w3')] });
    plugin.deletedRuns.mockResolvedValue({ workoutIds: ['w2', 'w9'], anchor: 'a1' });
    mount();
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
    const deleteAt = store.dispatchRuns.mock.calls.findIndex(([op]) => op.op === 'deleteRuns');
    expect(store.dispatchRuns.mock.calls[deleteAt]?.[0]).toMatchObject({
      op: 'deleteRuns',
      args: { ids: ['w2'] },
    });
    expect(plugin.confirmDeleted).toHaveBeenCalledWith({ anchor: 'a1' });
    const removed = order(store.dispatchRuns, deleteAt);
    expect(order(plugin.markHandled)).toBeLessThan(removed);
    expect(removed).toBeLessThan(order(plugin.confirmDeleted));
    expect(flushStorage).toHaveBeenCalledWith([RUN_SUMMARIES_KEY, PLAN_KEY]);
  });

  it('follows the deletion of a run the same pass recorded', async () => {
    store.imports = () => outcome({ records: [record] });
    plugin.deletedRuns.mockResolvedValue({ workoutIds: ['w1'], anchor: 'a1' });
    mount();
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
    expect(store.dispatchRuns).toHaveBeenLastCalledWith(
      expect.objectContaining({ op: 'deleteRuns', args: { ids: ['w1'] } }),
    );
  });

  it('confirms the anchor without removing anything when no deleted run has a record', async () => {
    plugin.deletedRuns.mockResolvedValue({ workoutIds: ['w9'], anchor: 'a1' });
    mount();
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
    expect(store.dispatchRuns.mock.calls.map(([op]) => op.op)).toEqual(['importRuns']);
    expect(plugin.confirmDeleted).toHaveBeenCalledWith({ anchor: 'a1' });
  });

  it('leaves the anchor unconfirmed when the records cannot be removed', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    store = fakeStore({ ...store.doc(), runs: [summaryOf('w2')] });
    store.dispatchRuns.mockImplementation(async (op) => ({
      outcome: op.op === 'importRuns' ? outcome() : { kind: 'none' },
      saved: op.op === 'importRuns',
      archiveFailed: false,
      logUnsaved: false,
    }));
    plugin.deletedRuns.mockResolvedValue({ workoutIds: ['w2'], anchor: 'a1' });
    const { result: hook } = mount();
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
    expect(error).toHaveBeenCalledOnce();
    expect(plugin.confirmDeleted).not.toHaveBeenCalled();
    await waitFor(() => expect(hook.current.importFailedAt).toBeDefined());
  });

  it('leaves the anchor unconfirmed when the deleted runs cannot be read', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    plugin.deletedRuns.mockRejectedValue({ code: 'locked' });
    mount();
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
    expect(info).toHaveBeenCalledOnce();
    expect(plugin.markHandled).toHaveBeenCalledOnce();
    expect(store.dispatchRuns.mock.calls.map(([op]) => op.op)).toEqual(['importRuns']);
    expect(plugin.confirmDeleted).not.toHaveBeenCalled();
  });

  describe('with the store', () => {
    // The first run of the plan, found with the workout the watch was sent
    const found = (): Omit<ImportInput, 'moveEntryId'> => {
      const workout = watchWorkout(run, 'outdoor', 'km');
      return {
        ...input,
        runs: [
          {
            workoutId: 'w1',
            planId: 'plan-w1',
            source: { bundleId: 'com.apple.health', name: 'Health' },
            start: `${run.date}T11:00:00.000Z`,
            end: `${run.date}T12:00:00.000Z`,
            indoor: false,
            distanceM: 5000,
            movingS: 1500,
            elapsedS: 1600,
            steps: [],
            track: [{ t: 60, d: 200 }],
            date: run.date,
          },
        ],
        sent: { 'plan-w1': { plannedId: run.id, workout } },
      };
    };

    // A store on readWriteStorage whose track files live in memory
    const realStore = (
      flush: (keys: readonly string[]) => Promise<void> = () => Promise.resolve(),
    ) => {
      const files = new Map<string, string>();
      const tracks: TrackStore = {
        read: async (id) => files.get(id),
        write: async (id, data) => void files.set(id, data),
        remove: async (id) => void files.delete(id),
        list: async () => [...files.keys()],
      };
      return createTrainingStore(
        { ...emptyDocument, chain, unit: 'km' },
        {
          storage: readWriteStorage,
          tracks: () => tracks,
          flush,
          fitnessWritable: true,
          fitnessStored: true,
          held: () => false,
        },
      );
    };

    beforeEach(async () => {
      const actual = await vi.importActual<typeof import('./runImport')>('./runImport');
      noticesOf.mockImplementation(actual.noticesOf);
      gatherImport.mockResolvedValue({ input: found(), failed: 0 });
    });

    it('acknowledges the run once its record, the import state and the plan are written', async () => {
      const real = realStore();
      const setItem = vi.spyOn(readWriteStorage, 'setItem');
      renderHook(() =>
        useRunImport(
          options({ doc: real.doc, dispatch: real.dispatch, dispatchRuns: real.dispatchRuns }),
        ),
      );
      await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
      const written = (key: string) =>
        order(
          setItem,
          setItem.mock.calls.findIndex(([k]) => k === key),
        );
      expect(written(RUN_SUMMARIES_KEY)).toBeLessThan(written(IMPORT_KEY));
      expect(written(IMPORT_KEY)).toBeLessThan(written(PLAN_KEY));
      expect(written(PLAN_KEY)).toBeLessThan(order(plugin.markHandled));
      expect(plugin.markHandled).toHaveBeenCalledWith({ workoutIds: ['w1'] });
      setItem.mockRestore();
    });

    it('records a run once and acknowledges it on the pass after a failed save', async () => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const real = realStore();
      const setItem = vi.spyOn(readWriteStorage, 'setItem').mockImplementationOnce(() => false);
      renderHook(() =>
        useRunImport(
          options({ doc: real.doc, dispatch: real.dispatch, dispatchRuns: real.dispatchRuns }),
        ),
      );
      await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
      expect(error).toHaveBeenCalledOnce();
      expect(plugin.markHandled).not.toHaveBeenCalled();
      // Kept in memory, not on disk
      expect(real.doc().runs.map((r) => r.id)).toEqual(['w1']);

      // The watch finds the unacknowledged run again
      act(() => listeners.get('runsChanged')?.({}));
      await waitFor(() => expect(plugin.finished).toHaveBeenCalledTimes(2));
      expect(real.doc().runs.map((r) => r.id)).toEqual(['w1']);
      expect(plugin.markHandled).toHaveBeenCalledOnce();
      expect(plugin.markHandled).toHaveBeenCalledWith({ workoutIds: ['w1'] });
      expect(JSON.parse(localStorage.getItem(RUN_SUMMARIES_KEY) ?? '[]')).toEqual([
        expect.objectContaining({ id: 'w1' }),
      ]);
      setItem.mockRestore();
    });

    it('acknowledges no run while its list is not on disk, and does once it is rewritten', async () => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      // As the file storage does: a key whose write failed fails each flush until written again
      const failed = new Set([RUN_SUMMARIES_KEY]);
      const real = realStore(async (keys) => {
        if (keys.some((k) => failed.has(k))) throw new Error('Could not save the run list');
      });
      renderHook(() =>
        useRunImport(
          options({ doc: real.doc, dispatch: real.dispatch, dispatchRuns: real.dispatchRuns }),
        ),
      );
      await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
      expect(error).toHaveBeenCalledOnce();

      act(() => listeners.get('runsChanged')?.({}));
      await waitFor(() => expect(plugin.finished).toHaveBeenCalledTimes(2));
      expect(error).toHaveBeenCalledTimes(2);
      expect(plugin.markHandled).not.toHaveBeenCalled();

      failed.delete(RUN_SUMMARIES_KEY);
      act(() => listeners.get('runsChanged')?.({}));
      await waitFor(() => expect(plugin.finished).toHaveBeenCalledTimes(3));
      expect(plugin.markHandled).toHaveBeenCalledOnce();
      expect(plugin.markHandled).toHaveBeenCalledWith({ workoutIds: ['w1'] });
      expect(real.doc().runs.map((r) => r.id)).toEqual(['w1']);
    });

    it('gathers the next pass from the import state the last pass could not write', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      // The run is recent, so the import state keeps its rating question
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date(`${run.date}T13:00:00`));
      const real = realStore();
      const write = readWriteStorage.setItem.bind(readWriteStorage);
      const setItem = vi
        .spyOn(readWriteStorage, 'setItem')
        .mockImplementation((key, value) => key !== IMPORT_KEY && write(key, value));
      renderHook(() =>
        useRunImport(
          options({
            doc: real.doc,
            dispatch: real.dispatch,
            dispatchRuns: real.dispatchRuns,
            unsavedImport: real.unsavedImport,
          }),
        ),
      );
      await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
      expect(plugin.markHandled).not.toHaveBeenCalled();
      const unsaved = real.unsavedImport();
      expect(unsaved?.fromWatch.map((f) => f.workoutId)).toEqual(['w1']);

      act(() => listeners.get('runsChanged')?.({}));
      await waitFor(() => expect(plugin.finished).toHaveBeenCalledTimes(2));
      expect(gatherImport.mock.calls[1]?.[0]).toMatchObject({ unsaved });
      setItem.mockRestore();
      vi.useRealTimers();
    });
  });

  describe('settled', () => {
    it('is false while the first pass at launch runs and true once it ends', async () => {
      let release: () => void = () => undefined;
      gatherImport.mockImplementationOnce(
        () => new Promise((resolve) => (release = () => resolve({ input, failed: 0 }))),
      );
      const { result: hook } = mount();
      await waitFor(() => expect(gatherImport).toHaveBeenCalledOnce());
      expect(hook.current.settled).toBe(false);
      release();
      await waitFor(() => expect(hook.current.settled).toBe(true));
    });

    it('is true once a pass with nothing to import ends', async () => {
      store.imports = () => outcome({ moved: [], handledWorkoutIds: [], handledPlanIds: [] });
      noticesOf.mockReturnValue([]);
      const { result: hook } = mount();
      await waitFor(() => expect(hook.current.settled).toBe(true));
    });

    it('is true once a failed pass ends', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      gatherImport.mockRejectedValue(new Error('boom'));
      const { result: hook } = mount();
      await waitFor(() => expect(hook.current.settled).toBe(true));
    });

    it('is true once a pass the locked phone stopped ends', async () => {
      vi.spyOn(console, 'info').mockImplementation(() => undefined);
      gatherImport.mockRejectedValue({ code: 'locked' });
      const { result: hook } = mount();
      await waitFor(() => expect(hook.current.settled).toBe(true));
    });

    it('is true once a pass ends without asking Health', async () => {
      plugin.status.mockResolvedValue({ available: true, asked: false });
      const { result: hook } = mount();
      await waitFor(() => expect(hook.current.settled).toBe(true));
      expect(gatherImport).not.toHaveBeenCalled();
    });

    it('is true from the start while the loop is off', () => {
      const { result: hook } = mount(false);
      expect(hook.current.settled).toBe(true);
    });

    it('is true from the start without a plan', async () => {
      store = fakeStore(emptyDocument);
      const { result: hook } = renderHook(() => useRunImport(options({ chain: undefined })));
      expect(hook.current.settled).toBe(true);
      // The pass finds no plan and imports nothing
      await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
      expect(gatherImport).not.toHaveBeenCalled();
    });

    it('is true from the start on the web', () => {
      native.on = false;
      const { result: hook } = mount();
      expect(hook.current.settled).toBe(true);
      expect(gatherImport).not.toHaveBeenCalled();
    });
  });

  it('navigates to the route of a tapped notification', async () => {
    // No pass runs, so none outlives the test
    mount(false);
    await waitFor(() => expect(listeners.has('notificationTap')).toBe(true));
    act(() =>
      listeners.get('notificationTap')?.({ route: `#/workout/${run.id}?date=${run.date}` }),
    );
    expect(window.location.hash).toBe(`#/workout/${run.id}?date=${run.date}`);
  });

  it.each([
    ['replaces another tab', '#/activity', 0],
    ['adds to the history from a page', '#/settings', 1],
  ])('a tapped notification for Plan %s', async (_case, from, added) => {
    window.history.replaceState(null, '', from);
    openPlace();
    mount(false);
    await waitFor(() => expect(listeners.has('notificationTap')).toBe(true));
    const { length } = window.history;
    act(() => listeners.get('notificationTap')?.({ route: `#/plan?date=${run.date}` }));
    expect(window.location.hash).toBe(`#/plan?date=${run.date}`);
    expect(window.history.length).toBe(length + added);
  });

  it.each(['https://example.com/#/plan', 'javascript:alert(1)', '/plan', '#plan', ''])(
    'ignores a tapped notification whose route is not one of the app: %s',
    async (route) => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      window.history.replaceState(null, '', '#/settings');
      openPlace();
      mount(false);
      await waitFor(() => expect(listeners.has('notificationTap')).toBe(true));
      const { length } = window.history;
      act(() => listeners.get('notificationTap')?.({ route }));
      expect(window.location.hash).toBe('#/settings');
      expect(window.history.length).toBe(length);
      expect(error).toHaveBeenCalledOnce();
    },
  );

  describe('activities', () => {
    const activityOps = (kind: string) =>
      store.dispatch.mock.calls.map(([op]) => op).filter((op) => op.op === kind);

    it('saves found activities and acknowledges them after the runs', async () => {
      plugin.foundActivities.mockResolvedValue({ activities: [nativeActivity] });
      mount();
      await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
      expect(activityOps('recordActivities')).toEqual([
        expect.objectContaining({
          args: { records: [expect.objectContaining({ id: 'a1', type: 'hike' })] },
        }),
      ]);
      expect(plugin.markHandled).toHaveBeenCalledOnce();
      expect(plugin.markHandled).toHaveBeenCalledWith({ workoutIds: ['w1', 'a1'] });
      expect(flushStorage).toHaveBeenCalledWith([ACTIVITIES_KEY]);
      expect(order(store.dispatch)).toBeLessThan(order(plugin.markHandled));
    });

    it('does not acknowledge activities when saving them failed', async () => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      plugin.foundActivities.mockResolvedValue({ activities: [nativeActivity] });
      store.dispatch.mockReturnValue({
        outcome: { kind: 'none' },
        saved: false,
        archiveFailed: false,
        logUnsaved: false,
      });
      mount();
      await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
      expect(plugin.markHandled).toHaveBeenCalledWith({ workoutIds: ['w1'] });
      expect(error).toHaveBeenCalledWith('The activities were not saved');
      expect(localStorage.getItem(IMPORT_FAILED_KEY)).not.toBeNull();
    });

    it('an activity already stored is acknowledged without saving again', async () => {
      plugin.foundActivities.mockResolvedValue({ activities: [nativeActivity] });
      mount();
      await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
      act(() => listeners.get('runsChanged')?.({}));
      await waitFor(() => expect(plugin.finished).toHaveBeenCalledTimes(2));
      expect(activityOps('recordActivities')).toHaveLength(1);
      expect(plugin.markHandled).toHaveBeenLastCalledWith({ workoutIds: ['w1', 'a1'] });
    });

    it('acknowledges an activity that cannot be recorded, so it does not come back', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      plugin.foundActivities.mockResolvedValue({
        activities: [{ ...nativeActivity, type: 'bogus' }],
      });
      mount();
      await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
      expect(store.dispatch).not.toHaveBeenCalled();
      expect(plugin.markHandled).toHaveBeenCalledWith({ workoutIds: ['w1', 'a1'] });
      expect(warn).toHaveBeenCalled();
    });

    it('still acknowledges the runs when reading activities failed', async () => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      plugin.foundActivities.mockRejectedValue(new Error('boom'));
      mount();
      await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
      expect(plugin.markHandled).toHaveBeenCalledWith({ workoutIds: ['w1'] });
      expect(error).toHaveBeenCalledWith('Could not read the activities', expect.any(Error));
    });

    it('does not acknowledge an activity whose save never reached the disk', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      plugin.foundActivities.mockResolvedValue({ activities: [nativeActivity] });
      flushStorage.mockImplementation(async (keys?: string[]) => {
        if (keys?.includes(ACTIVITIES_KEY)) throw new Error('disk');
      });
      mount();
      await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
      expect(plugin.markHandled).not.toHaveBeenCalled();
      await waitFor(() => expect(listeners.has('runsChanged')).toBe(true));
      act(() => listeners.get('runsChanged')?.({}));
      await waitFor(() => expect(plugin.finished).toHaveBeenCalledTimes(2));
      expect(activityOps('recordActivities')).toHaveLength(1);
      expect(plugin.markHandled).not.toHaveBeenCalled();
    });

    it('removes an activity saved in the same pass when Health reports it deleted', async () => {
      plugin.foundActivities.mockResolvedValue({ activities: [nativeActivity] });
      plugin.deletedRuns.mockResolvedValue({ workoutIds: ['a1'], anchor: 'a1' });
      mount();
      await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
      expect(activityOps('recordActivities')).toHaveLength(1);
      expect(activityOps('deleteActivities')).toEqual([
        expect.objectContaining({ args: { ids: ['a1'] } }),
      ]);
      expect(plugin.confirmDeleted).toHaveBeenCalledWith({ anchor: 'a1' });
    });

    it('says only the activities failed when the runs were imported', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      plugin.foundActivities.mockRejectedValue(new Error('boom'));
      const { result: hook } = mount();
      await waitFor(() => expect(hook.current.importFailedAt).toBeDefined());
      expect(hook.current.importFailedActivitiesOnly).toBe(true);
      expect(JSON.parse(localStorage.getItem(IMPORT_FAILED_KEY) ?? '{}').activitiesOnly).toBe(true);
    });

    it('says the runs failed when both failed', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      plugin.foundActivities.mockRejectedValue(new Error('boom'));
      gatherImport.mockResolvedValue({ input, failed: 1 });
      const { result: hook } = mount();
      await waitFor(() => expect(hook.current.importFailedAt).toBeDefined());
      expect(hook.current.importFailedActivitiesOnly).toBe(false);
    });

    it('a deletion removes a held activity and unlinks a held run in one pass', async () => {
      store = fakeStore({
        ...store.doc(),
        runs: [summaryOf('r1')],
        activities: [{ id: 'a1' } as TrainingDocument['activities'][number]],
      });
      plugin.deletedRuns.mockResolvedValue({ workoutIds: ['a1', 'r1', 'x9'], anchor: 'a1' });
      mount();
      await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
      expect(activityOps('deleteActivities')).toEqual([
        expect.objectContaining({ args: { ids: ['a1'] } }),
      ]);
      expect(store.dispatchRuns).toHaveBeenLastCalledWith(
        expect.objectContaining({ op: 'deleteRuns', args: { ids: ['r1'] } }),
      );
      expect(plugin.confirmDeleted).toHaveBeenCalledOnce();
      expect(plugin.confirmDeleted).toHaveBeenCalledWith({ anchor: 'a1' });
    });

    it('does not confirm a deletion when removing the activity failed', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      store = fakeStore({
        ...store.doc(),
        activities: [{ id: 'a1' } as TrainingDocument['activities'][number]],
      });
      store.dispatch.mockReturnValue({
        outcome: { kind: 'none' },
        saved: false,
        archiveFailed: false,
        logUnsaved: false,
      });
      plugin.deletedRuns.mockResolvedValue({ workoutIds: ['a1'], anchor: 'a1' });
      mount();
      await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
      expect(plugin.confirmDeleted).not.toHaveBeenCalled();
    });
  });
});
