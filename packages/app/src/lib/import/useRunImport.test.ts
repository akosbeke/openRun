import { act, renderHook, waitFor } from '@testing-library/react';
import type { ActivityRecord, Plan, RunRecord, RunSession } from '@openrun/engine';
import { afterEach, beforeEach, vi } from 'vitest';
import { fixturePlans, raceChain } from '../../test/plans';
import { readWriteStorage } from '../storage';
import { SENT_KEY } from '../watch/sync';
import { PLAN_KEY } from '../planStore';
import { ACTIVITIES_KEY } from '../activityStore';
import { RUN_SUMMARIES_KEY } from '../runStore';
import { IMPORT_KEY } from './importState';
import { IMPORT_FAILED_KEY } from './importStatus';
import type { ImportState } from '@openrun/training';
import type { PassResult } from './runImport';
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
vi.mock('@openrun/capacitor-watch', () => ({ RunImport: plugin }));
const native = vi.hoisted(() => ({ on: true }));
vi.mock('@capacitor/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@capacitor/core')>();
  return { ...actual, Capacitor: { ...actual.Capacitor, isNativePlatform: () => native.on } };
});
const importPass = vi.hoisted(() => vi.fn());
vi.mock('./runImport', () => ({ importPass }));
const flushStorage = vi.hoisted(() => vi.fn());
vi.mock('../storage', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../storage')>()),
  flushStorage,
}));

const plan = fixturePlans.benchmark;
const run = plan.weeks.flatMap((w) => w.sessions).find((s) => s.kind === 'run') as RunSession;
const imported: Plan = { ...plan, warnings: [...plan.warnings] };
const treadmill: ImportState['treadmill'] = [
  { planId: 'p1', plannedId: run.id, date: run.date, effort: 7 },
];

const ids = { current: 'p1', next: 'p2' };

const record: RunRecord = {
  id: 'w1',
  source: { bundleId: 'com.apple.health.test', app: 'Workout' },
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

const result = (over: Partial<PassResult> = {}): PassResult => ({
  plan: imported,
  moved: [{ sessionId: run.id }],
  notices: [{ id: `run-${run.id}`, title: 'How did it feel?', body: 'Add it.', route: '#/today' }],
  handledWorkoutIds: ['w1'],
  handledPlanIds: ['p1'],
  waiting: false,
  failed: 0,
  records: [],
  // A fresh copy each pass, as a pass reads the list back from storage
  state: { fromWatch: [], treadmill: treadmill.map((t) => ({ ...t })) },
  ...over,
});

const listeners = new Map<string, (data: unknown) => void>();
let runs: {
  recordOnly: boolean;
  runIds: string[];
  activityIds: ReadonlySet<string>;
  saveActivities: ReturnType<typeof vi.fn<(records: ActivityRecord[]) => boolean>>;
  removeActivities: ReturnType<typeof vi.fn<(ids: string[]) => boolean>>;
  saveRuns: ReturnType<typeof vi.fn<(records: readonly RunRecord[]) => Promise<boolean>>>;
  removeRuns: ReturnType<typeof vi.fn<(ids: readonly string[], plan: Plan) => Promise<boolean>>>;
};

beforeEach(() => {
  localStorage.clear();
  listeners.clear();
  importPass.mockResolvedValue(result());
  plugin.status.mockResolvedValue({ available: true, asked: true, historyAsked: true });
  flushStorage.mockResolvedValue(undefined);
  plugin.notify.mockResolvedValue(undefined);
  plugin.markHandled.mockResolvedValue(undefined);
  plugin.foundActivities.mockResolvedValue({ activities: [] });
  plugin.deletedRuns.mockResolvedValue({ workoutIds: [], anchor: 'a0' });
  plugin.confirmDeleted.mockResolvedValue(undefined);
  runs = {
    recordOnly: false,
    runIds: [],
    activityIds: new Set(),
    saveActivities: vi.fn(() => true),
    removeActivities: vi.fn(() => true),
    saveRuns: vi.fn(async () => true),
    removeRuns: vi.fn(async () => true),
  };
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

const mount = (enabled = true, onPassEnd?: () => void) => {
  const save = vi.fn(() => true);
  const hook = renderHook(() =>
    useRunImport({ plan, ids, enabled, save, ...runs, ...(onPassEnd && { onPassEnd }) }),
  );
  return { save, ...hook };
};

describe('useRunImport', () => {
  it('runs a pass on mount and saves the plan', async () => {
    localStorage.setItem(
      SENT_KEY,
      JSON.stringify({ p1: { plannedId: 'a' }, p2: { plannedId: 'b' } }),
    );
    const { save, result: hook } = mount();
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
    expect(importPass).toHaveBeenCalledOnce();
    expect(importPass.mock.calls[0]?.[1]).toEqual({ current: plan });
    expect(importPass.mock.calls[0]?.[2]).toEqual(ids);
    expect(importPass.mock.calls[0]?.[4]).toEqual({ recordOnly: false, storedIds: new Set() });
    expect(save).toHaveBeenCalledWith(imported, undefined, result().moved);
    expect(JSON.parse(localStorage.getItem(IMPORT_KEY) ?? 'null')).toEqual({
      fromWatch: [],
      treadmill,
    });
    expect(Object.keys(JSON.parse(localStorage.getItem(SENT_KEY) ?? '{}'))).toEqual(['p2']);
    expect(plugin.notify).toHaveBeenCalledWith(result().notices[0]);
    expect(plugin.markHandled).toHaveBeenCalledWith({ workoutIds: ['w1'] });
    await waitFor(() =>
      expect(hook.current.pendingTreadmill).toEqual([{ ...treadmill[0], sessionId: run.id }]),
    );
  });

  it('passes record-only mode to the import', async () => {
    runs.recordOnly = true;
    mount();
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
    expect(importPass.mock.calls[0]?.[4]).toEqual({ recordOnly: true, storedIds: new Set() });
  });

  it('marks runs handled only after saving', async () => {
    const { save } = mount();
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
    const [saved, notified, handled, finished] = [
      save,
      plugin.notify,
      plugin.markHandled,
      plugin.finished,
    ].map((fn) => fn.mock.invocationCallOrder[0] ?? Infinity);
    const flushed = flushStorage.mock.invocationCallOrder.at(-1);
    expect(saved).toBeLessThan(flushed ?? 0);
    expect(flushed).toBeLessThan(notified ?? 0);
    expect(notified).toBeLessThan(handled ?? 0);
    expect(handled).toBeLessThan(finished ?? 0);
  });

  it('saves the import state before the plan', async () => {
    const setItem = vi.spyOn(readWriteStorage, 'setItem');
    const save = vi.fn(() => readWriteStorage.setItem(PLAN_KEY, '{}'));
    renderHook(() => useRunImport({ plan, ids, enabled: true, save, ...runs }));
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
    const keys = setItem.mock.calls.map(([key]) => key);
    expect(keys.indexOf(IMPORT_KEY)).toBeGreaterThanOrEqual(0);
    expect(keys.indexOf(IMPORT_KEY)).toBeLessThan(keys.indexOf(PLAN_KEY));
    setItem.mockRestore();
  });

  it('has the import state on disk before it saves the plan', async () => {
    const { save } = mount();
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
    const importFlush = flushStorage.mock.calls.findIndex(([keys]) => keys?.length === 1);
    expect(flushStorage.mock.calls[importFlush]?.[0]).toEqual([IMPORT_KEY]);
    expect(flushStorage.mock.invocationCallOrder[importFlush]).toBeLessThan(
      save.mock.invocationCallOrder[0] ?? 0,
    );
  });

  it('flushes only the plan and import state before the ack', async () => {
    mount();
    await waitFor(() => expect(plugin.markHandled).toHaveBeenCalledOnce());
    expect(flushStorage).toHaveBeenCalledWith([PLAN_KEY, IMPORT_KEY]);
  });

  it('leaves the runs unhandled when the plan cannot be saved', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const save = vi.fn(() => false);
    renderHook(() => useRunImport({ plan, ids, enabled: true, save, ...runs }));
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
    expect(save).toHaveBeenCalledOnce();
    expect(error).toHaveBeenCalledOnce();
    expect(localStorage.getItem(IMPORT_KEY)).not.toBeNull();
    expect(plugin.markHandled).not.toHaveBeenCalled();
  });

  it.each([
    ['acknowledges the runs once a plan refused before is saved', true],
    ['keeps the runs unhandled while a plan refused before is refused again', false],
  ])('%s, though the next pass changes nothing', async (_name, kept) => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const save = vi.fn(() => kept).mockReturnValueOnce(false);
    const { rerender } = renderHook((props) => useRunImport({ ...props, ids, save, ...runs }), {
      initialProps: { plan, enabled: true },
    });
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
    expect(plugin.markHandled).not.toHaveBeenCalled();

    // The app shows the plan it could not save, and the runs are already logged in it
    rerender({ plan: imported, enabled: true });
    importPass.mockResolvedValue(result({ moved: [] }));
    await waitFor(() => expect(listeners.has('runsChanged')).toBe(true));
    act(() => listeners.get('runsChanged')?.({}));
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledTimes(2));
    expect(save).toHaveBeenCalledTimes(2);
    expect(save).toHaveBeenLastCalledWith(imported, undefined, []);
    expect(plugin.markHandled).toHaveBeenCalledTimes(kept ? 1 : 0);
    if (!kept) return;
    expect(save.mock.invocationCallOrder[1]).toBeLessThan(
      plugin.markHandled.mock.invocationCallOrder[0] ?? 0,
    );

    // Saved now, so a pass that changes nothing saves nothing
    act(() => listeners.get('runsChanged')?.({}));
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledTimes(3));
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('leaves the runs unhandled until the saved plan is on disk', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    flushStorage.mockResolvedValueOnce(undefined).mockRejectedValue(new Error('disk full'));
    const { save } = mount();
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
    expect(save).toHaveBeenCalledOnce();
    expect(error).toHaveBeenCalledOnce();
    expect(plugin.notify).not.toHaveBeenCalled();
    expect(plugin.markHandled).not.toHaveBeenCalled();
  });

  it('keeps the sent workouts of runs it could not mark handled', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    localStorage.setItem(
      SENT_KEY,
      JSON.stringify({ p1: { plannedId: 'a' }, p2: { plannedId: 'b' } }),
    );
    plugin.markHandled.mockRejectedValue(new Error('store locked'));
    mount();
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
    expect(error).toHaveBeenCalledOnce();
    expect(Object.keys(JSON.parse(localStorage.getItem(SENT_KEY) ?? '{}'))).toEqual(['p1', 'p2']);
  });

  it('never acknowledges a run while storage refuses every save, even on a later pass', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    // As file storage does once a stored file could not be read
    vi.spyOn(readWriteStorage, 'setItem').mockReturnValue(false);
    const save = vi.fn(() => false);
    renderHook(() => useRunImport({ plan, ids, enabled: true, save, ...runs }));
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
    await waitFor(() => expect(listeners.has('runsChanged')).toBe(true));
    act(() => listeners.get('runsChanged')?.({}));
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledTimes(2));
    expect(importPass).toHaveBeenCalledTimes(2);
    expect(importPass.mock.calls[1]?.[1].current).toBe(plan);
    expect(save).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledTimes(2);
    expect(plugin.markHandled).not.toHaveBeenCalled();
  });

  it('a failed pass records the failure', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    importPass.mockRejectedValue(new Error('boom'));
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
    importPass.mockResolvedValue(result({ waiting: true }));
    const { result: hook } = mount();
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
    await waitFor(() => expect(localStorage.getItem(IMPORT_FAILED_KEY)).not.toBeNull());
    await waitFor(() => expect(hook.current.importFailedAt).toBeDefined());
  });

  it('a pass that skipped a workout it could not read records the failure and keeps the others', async () => {
    importPass.mockResolvedValue(result({ failed: 1 }));
    const { save, result: hook } = mount();
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
    expect(save).toHaveBeenCalledWith(imported, undefined, result().moved);
    expect(plugin.markHandled).toHaveBeenCalledWith({ workoutIds: ['w1'] });
    expect(localStorage.getItem(IMPORT_FAILED_KEY)).not.toBeNull();
    await waitFor(() => expect(hook.current.importFailedAt).toBeDefined());
  });

  it('a pass whose only problem is workouts the watch gave up on clears the failure line', async () => {
    localStorage.setItem(IMPORT_FAILED_KEY, JSON.stringify({ at: '2026-12-13T13:02:00.000Z' }));
    importPass.mockResolvedValue(result({ handledWorkoutIds: ['w1', 'w2'] }));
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
    importPass.mockRejectedValue({ code: 'locked' });
    const { result: hook } = mount();
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
    expect(localStorage.getItem(IMPORT_FAILED_KEY)).toBe(previous);
    expect(hook.current.importFailedAt).toBe('2026-12-13T13:02:00.000Z');
    expect(info).toHaveBeenCalledOnce();
  });

  it('saves no plan when the pass logged nothing, but still acknowledges the runs', async () => {
    importPass.mockImplementation(async (_deps: unknown, start: { current: Plan }) =>
      result({
        plan: start.current,
        moved: [],
        notices: [],
        state: { fromWatch: [], treadmill: [] },
      }),
    );
    const { save } = mount();
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
    expect(save).not.toHaveBeenCalled();
    expect(localStorage.getItem(IMPORT_KEY)).not.toBeNull();
    expect(plugin.markHandled).toHaveBeenCalledWith({ workoutIds: ['w1'] });
  });

  it('keeps the pending treadmill list when a pass leaves it unchanged', async () => {
    importPass.mockImplementation(async () => result());
    const { result: hook } = mount();
    await waitFor(() =>
      expect(hook.current.pendingTreadmill).toEqual([{ ...treadmill[0], sessionId: run.id }]),
    );
    const first = hook.current.pendingTreadmill;
    await waitFor(() => expect(listeners.has('runsChanged')).toBe(true));
    act(() => listeners.get('runsChanged')?.({}));
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledTimes(2));
    await act(() => Promise.resolve());
    expect(importPass).toHaveBeenCalledTimes(2);
    expect(hook.current.pendingTreadmill).toBe(first);
  });

  it('drops a pass whose plan the runner changed meanwhile and passes again from the new plan', async () => {
    let release: () => void = () => undefined;
    importPass.mockImplementationOnce(
      () => new Promise((resolve) => (release = () => resolve(result()))),
    );
    const save = vi.fn(() => true);
    const edited: Plan = { ...plan, warnings: [...plan.warnings] };
    const { rerender } = renderHook(
      ({ p, id }: { p: Plan; id: string }) =>
        useRunImport({ plan: p, ids: { current: id }, enabled: true, save, ...runs }),
      { initialProps: { p: plan, id: 'p1' } },
    );
    await waitFor(() => expect(importPass).toHaveBeenCalledTimes(1));
    rerender({ p: edited, id: 'p2' });
    release();
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
    expect(importPass).toHaveBeenCalledTimes(2);
    expect(importPass.mock.calls[1]?.[1].current).toBe(edited);
    expect(importPass.mock.calls[1]?.[2]).toEqual({ current: 'p2' });
    expect(save).toHaveBeenCalledOnce();
    expect(plugin.markHandled).toHaveBeenCalledOnce();
  });

  it('passes the follower to the import and saves the follower it changed', async () => {
    const { race, recovery } = raceChain();
    const changed: Plan = { ...recovery, warnings: [...recovery.warnings] };
    importPass.mockImplementation(async (_deps: unknown, start: { current: Plan }) =>
      result({ plan: start.current, next: changed, moved: [] }),
    );
    const save = vi.fn(() => true);
    renderHook(() =>
      useRunImport({ plan: race, ids, next: recovery, enabled: true, save, ...runs }),
    );
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
    expect(importPass.mock.calls[0]?.[1]).toEqual({ current: race, next: recovery });
    expect(save).toHaveBeenCalledWith(race, changed, []);
  });

  it('drops a pass whose follower changed meanwhile and passes again from the new one', async () => {
    const { race, recovery } = raceChain();
    let release: () => void = () => undefined;
    importPass.mockImplementationOnce(
      () =>
        new Promise((resolve) => (release = () => resolve(result({ plan: race, next: recovery })))),
    );
    const save = vi.fn(() => true);
    const rebuilt: Plan = { ...recovery, warnings: [...recovery.warnings] };
    const { rerender } = renderHook(
      ({ n }: { n: Plan }) =>
        useRunImport({ plan: race, ids, next: n, enabled: true, save, ...runs }),
      { initialProps: { n: recovery } },
    );
    await waitFor(() => expect(importPass).toHaveBeenCalledTimes(1));
    rerender({ n: rebuilt });
    release();
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
    expect(importPass).toHaveBeenCalledTimes(2);
    expect(importPass.mock.calls[1]?.[1].next).toBe(rebuilt);
  });

  it('calls finished after a failing pass', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    importPass.mockRejectedValue(new Error('health store'));
    const { save } = mount();
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
    expect(error).toHaveBeenCalledOnce();
    expect(save).not.toHaveBeenCalled();
    expect(plugin.markHandled).not.toHaveBeenCalled();
  });

  it('waits until Health history access was asked', async () => {
    plugin.status.mockResolvedValue({ available: true, asked: false, historyAsked: false });
    const { save, result: hook } = mount();
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
    expect(importPass).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
    expect(plugin.markHandled).not.toHaveBeenCalled();
    expect(plugin.deletedRuns).not.toHaveBeenCalled();
    expect(hook.current.importFailedAt).toBeUndefined();

    // Answered: the next trigger imports
    plugin.status.mockResolvedValue({ available: true, asked: false, historyAsked: true });
    await waitFor(() => expect(listeners.has('runsChanged')).toBe(true));
    act(() => listeners.get('runsChanged')?.({}));
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledTimes(2));
    expect(importPass).toHaveBeenCalledOnce();
    expect(plugin.markHandled).toHaveBeenCalledOnce();
  });

  it('runs no pass while the loop is off', async () => {
    mount(false);
    await waitFor(() => expect(listeners.has('notificationTap')).toBe(true));
    document.dispatchEvent(new Event('visibilitychange'));
    await act(() => Promise.resolve());
    expect(importPass).not.toHaveBeenCalled();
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
    expect(importPass).toHaveBeenCalledTimes(3);
  });

  it('onPassEnd fires after each pass', async () => {
    const onPassEnd = vi.fn();
    const { save } = mount(true, onPassEnd);
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
    expect(onPassEnd).toHaveBeenCalledOnce();
    const [saved, ended, finished] = [save, onPassEnd, plugin.finished].map(
      (fn) => fn.mock.invocationCallOrder[0] ?? Infinity,
    );
    expect(saved).toBeLessThan(ended ?? 0);
    expect(ended).toBeLessThan(finished ?? 0);

    // Also after a pass that failed
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    importPass.mockRejectedValue(new Error('health store'));
    await waitFor(() => expect(listeners.has('runsChanged')).toBe(true));
    act(() => listeners.get('runsChanged')?.({}));
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledTimes(2));
    expect(onPassEnd).toHaveBeenCalledTimes(2);
    expect(error).toHaveBeenCalledOnce();
  });

  it('onPassEnd waits while the phone is locked, as a run on the last day may not be read yet', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    importPass.mockRejectedValueOnce({ code: 'locked' });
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
    importPass.mockImplementationOnce(
      () => new Promise((resolve) => (release = () => resolve(result()))),
    );
    mount();
    await waitFor(() => expect(listeners.has('runsChanged')).toBe(true));
    await waitFor(() => expect(importPass).toHaveBeenCalledTimes(1));
    act(() => listeners.get('runsChanged')?.({}));
    act(() => listeners.get('runsChanged')?.({}));
    expect(importPass).toHaveBeenCalledTimes(1);
    release();
    await waitFor(() => expect(plugin.finished).toHaveBeenCalled());
    await act(() => Promise.resolve());
    expect(importPass).toHaveBeenCalledTimes(2);
    // The second pass starts from the plan the first one saved
    expect(importPass.mock.calls[1]?.[1].current).toBe(imported);
  });

  it('saves the run records before the plan and acknowledges after both', async () => {
    importPass.mockResolvedValue(result({ records: [record] }));
    const setItem = vi.spyOn(readWriteStorage, 'setItem');
    const { save } = mount();
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
    expect(runs.saveRuns).toHaveBeenCalledWith([record]);
    const order = (fn: { mock: { invocationCallOrder: number[] } }, i = 0) =>
      fn.mock.invocationCallOrder[i] ?? Infinity;
    const runFlush = flushStorage.mock.calls.findIndex(([keys]) =>
      keys?.includes(RUN_SUMMARIES_KEY),
    );
    expect(flushStorage.mock.calls[runFlush]?.[0]).toEqual([RUN_SUMMARIES_KEY]);
    const stateWrite = setItem.mock.calls.findIndex(([key]) => key === IMPORT_KEY);
    expect(order(runs.saveRuns)).toBeLessThan(order(flushStorage, runFlush));
    expect(order(flushStorage, runFlush)).toBeLessThan(order(setItem, stateWrite));
    expect(order(setItem, stateWrite)).toBeLessThan(order(save));
    expect(order(save)).toBeLessThan(order(plugin.markHandled));
    setItem.mockRestore();
  });

  it('leaves the runs unhandled when the run records cannot be saved', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    importPass.mockResolvedValue(result({ records: [record] }));
    runs.saveRuns.mockResolvedValue(false);
    const { save } = mount();
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
    expect(error).toHaveBeenCalledOnce();
    expect(save).not.toHaveBeenCalled();
    expect(plugin.markHandled).not.toHaveBeenCalled();
  });

  it('saves no records when the pass made none', async () => {
    mount();
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
    expect(runs.saveRuns).not.toHaveBeenCalled();
    expect(plugin.markHandled).toHaveBeenCalledOnce();
  });

  it('confirms the deletion anchor only after the records are removed', async () => {
    runs.runIds = ['w2', 'w3'];
    plugin.deletedRuns.mockResolvedValue({ workoutIds: ['w2', 'w9'], anchor: 'a1' });
    mount();
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
    expect(runs.removeRuns).toHaveBeenCalledWith(['w2'], imported);
    expect(plugin.confirmDeleted).toHaveBeenCalledWith({ anchor: 'a1' });
    const removed = runs.removeRuns.mock.invocationCallOrder[0] ?? Infinity;
    expect(plugin.markHandled.mock.invocationCallOrder[0]).toBeLessThan(removed);
    expect(removed).toBeLessThan(plugin.confirmDeleted.mock.invocationCallOrder[0] ?? 0);
    expect(flushStorage).toHaveBeenCalledWith([RUN_SUMMARIES_KEY, PLAN_KEY]);
  });

  it('gives the import the stored ids and the ids of runs an earlier pass recorded and acknowledged', async () => {
    runs.runIds = ['w2'];
    importPass.mockResolvedValueOnce(result({ records: [record] }));
    mount();
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
    expect(importPass.mock.calls[0]?.[4].storedIds).toEqual(new Set(['w2']));
    listeners.get('runsChanged')?.({});
    await waitFor(() => expect(importPass).toHaveBeenCalledTimes(2));
    expect(importPass.mock.calls[1]?.[4].storedIds).toEqual(new Set(['w2', 'w1']));
  });

  it('does not count a record as stored until its run is acknowledged', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    importPass.mockResolvedValue(result({ records: [record] }));
    flushStorage.mockRejectedValueOnce(new Error('disk full'));
    const save = vi.fn(() => true);
    const { rerender } = renderHook(
      (props: { runIds: string[] }) =>
        useRunImport({ plan, ids, enabled: true, save, ...runs, ...props }),
      { initialProps: { runIds: [] as string[] } },
    );
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
    expect(plugin.markHandled).not.toHaveBeenCalled();
    // The app re-rendered with the record it believes it saved
    rerender({ runIds: ['w1'] });
    act(() => listeners.get('runsChanged')?.({}));
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledTimes(2));
    expect(importPass.mock.calls[1]?.[4].storedIds).toEqual(new Set());
    expect(runs.saveRuns).toHaveBeenCalledTimes(2);
    expect(plugin.markHandled).toHaveBeenCalledOnce();
    expect(error).toHaveBeenCalledOnce();
  });

  it('keeps a record stored before the session as stored when a pass records it again', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    runs.runIds = ['w1'];
    importPass.mockResolvedValue(result({ records: [record] }));
    flushStorage.mockRejectedValueOnce(new Error('disk full'));
    mount();
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
    act(() => listeners.get('runsChanged')?.({}));
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledTimes(2));
    expect(importPass.mock.calls[1]?.[4].storedIds).toEqual(new Set(['w1']));
    expect(error).toHaveBeenCalledOnce();
  });

  it('follows the deletion of a run the same pass recorded', async () => {
    importPass.mockResolvedValue(result({ records: [record] }));
    plugin.deletedRuns.mockResolvedValue({ workoutIds: ['w1'], anchor: 'a1' });
    mount();
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
    expect(runs.removeRuns).toHaveBeenCalledWith(['w1'], imported);
  });

  it('confirms the anchor without removing anything when no deleted run has a record', async () => {
    plugin.deletedRuns.mockResolvedValue({ workoutIds: ['w9'], anchor: 'a1' });
    mount();
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
    expect(runs.removeRuns).not.toHaveBeenCalled();
    expect(plugin.confirmDeleted).toHaveBeenCalledWith({ anchor: 'a1' });
  });

  it('leaves the anchor unconfirmed when the records cannot be removed', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    runs.runIds = ['w2'];
    runs.removeRuns.mockResolvedValue(false);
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
    expect(runs.removeRuns).not.toHaveBeenCalled();
    expect(plugin.confirmDeleted).not.toHaveBeenCalled();
  });

  describe('settled', () => {
    it('is false while the first pass at launch runs and true once it ends', async () => {
      let release: () => void = () => undefined;
      importPass.mockImplementationOnce(
        () => new Promise((resolve) => (release = () => resolve(result()))),
      );
      const { result: hook } = mount();
      await waitFor(() => expect(importPass).toHaveBeenCalledOnce());
      expect(hook.current.settled).toBe(false);
      release();
      await waitFor(() => expect(hook.current.settled).toBe(true));
    });

    it('is true once a pass with nothing to import ends', async () => {
      importPass.mockResolvedValue(
        result({ plan, moved: [], notices: [], handledWorkoutIds: [], handledPlanIds: [] }),
      );
      const { result: hook } = mount();
      await waitFor(() => expect(hook.current.settled).toBe(true));
    });

    it('is true once a failed pass ends', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      importPass.mockRejectedValue(new Error('boom'));
      const { result: hook } = mount();
      await waitFor(() => expect(hook.current.settled).toBe(true));
    });

    it('is true once a pass the locked phone stopped ends', async () => {
      vi.spyOn(console, 'info').mockImplementation(() => undefined);
      importPass.mockRejectedValue({ code: 'locked' });
      const { result: hook } = mount();
      await waitFor(() => expect(hook.current.settled).toBe(true));
    });

    it('is true once a pass ends without asking Health', async () => {
      plugin.status.mockResolvedValue({ available: true, asked: false });
      const { result: hook } = mount();
      await waitFor(() => expect(hook.current.settled).toBe(true));
      expect(importPass).not.toHaveBeenCalled();
    });

    it('is true from the start while the loop is off', () => {
      const { result: hook } = mount(false);
      expect(hook.current.settled).toBe(true);
    });

    it('is true from the start without a plan', () => {
      const { result: hook } = renderHook(() =>
        useRunImport({
          plan: undefined,
          ids: undefined,
          enabled: true,
          save: vi.fn(() => true),
          ...runs,
        }),
      );
      expect(hook.current.settled).toBe(true);
    });

    it('is true from the start on the web', () => {
      native.on = false;
      const { result: hook } = mount();
      expect(hook.current.settled).toBe(true);
      expect(importPass).not.toHaveBeenCalled();
    });
  });

  it('navigates to the route of a tapped notification', async () => {
    mount();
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
    mount();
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
      mount();
      await waitFor(() => expect(listeners.has('notificationTap')).toBe(true));
      const { length } = window.history;
      act(() => listeners.get('notificationTap')?.({ route }));
      expect(window.location.hash).toBe('#/settings');
      expect(window.history.length).toBe(length);
      expect(error).toHaveBeenCalledOnce();
    },
  );

  describe('activities', () => {
    it('saves found activities and acknowledges them after the runs', async () => {
      plugin.foundActivities.mockResolvedValue({ activities: [nativeActivity] });
      mount();
      await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
      expect(runs.saveActivities).toHaveBeenCalledWith([
        expect.objectContaining({ id: 'a1', type: 'hike' }),
      ]);
      expect(plugin.markHandled).toHaveBeenCalledOnce();
      expect(plugin.markHandled).toHaveBeenCalledWith({ workoutIds: ['w1', 'a1'] });
      expect(flushStorage).toHaveBeenCalledWith([ACTIVITIES_KEY]);
      expect(runs.saveActivities.mock.invocationCallOrder[0]).toBeLessThan(
        plugin.markHandled.mock.invocationCallOrder[0] ?? 0,
      );
    });

    it('does not acknowledge activities when saving them failed', async () => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      plugin.foundActivities.mockResolvedValue({ activities: [nativeActivity] });
      runs.saveActivities.mockReturnValue(false);
      mount();
      await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
      expect(plugin.markHandled).toHaveBeenCalledWith({ workoutIds: ['w1'] });
      expect(error).toHaveBeenCalledWith('The activities were not saved');
      expect(localStorage.getItem(IMPORT_FAILED_KEY)).not.toBeNull();
    });

    it('an activity already stored is acknowledged without saving again', async () => {
      plugin.foundActivities.mockResolvedValue({ activities: [nativeActivity] });
      runs.activityIds = new Set(['a1']);
      mount();
      await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
      expect(runs.saveActivities).not.toHaveBeenCalled();
      expect(plugin.markHandled).toHaveBeenCalledWith({ workoutIds: ['w1', 'a1'] });
    });

    it('acknowledges an activity that cannot be recorded, so it does not come back', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      plugin.foundActivities.mockResolvedValue({
        activities: [{ ...nativeActivity, type: 'bogus' }],
      });
      mount();
      await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
      expect(runs.saveActivities).not.toHaveBeenCalled();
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
      expect(runs.saveActivities).toHaveBeenCalledOnce();
      expect(plugin.markHandled).not.toHaveBeenCalled();
    });

    it('removes an activity saved in the same pass when Health reports it deleted', async () => {
      plugin.foundActivities.mockResolvedValue({ activities: [nativeActivity] });
      plugin.deletedRuns.mockResolvedValue({ workoutIds: ['a1'], anchor: 'a1' });
      mount();
      await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
      expect(runs.saveActivities).toHaveBeenCalledOnce();
      expect(runs.removeActivities).toHaveBeenCalledWith(['a1']);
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
      importPass.mockResolvedValue(result({ failed: 1 }));
      const { result: hook } = mount();
      await waitFor(() => expect(hook.current.importFailedAt).toBeDefined());
      expect(hook.current.importFailedActivitiesOnly).toBe(false);
    });

    it('a deletion removes a held activity and unlinks a held run in one pass', async () => {
      runs.runIds = ['r1'];
      runs.activityIds = new Set(['a1']);
      plugin.deletedRuns.mockResolvedValue({ workoutIds: ['a1', 'r1', 'x9'], anchor: 'a1' });
      mount();
      await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
      expect(runs.removeActivities).toHaveBeenCalledWith(['a1']);
      expect(runs.removeRuns).toHaveBeenCalledWith(['r1'], imported);
      expect(plugin.confirmDeleted).toHaveBeenCalledOnce();
      expect(plugin.confirmDeleted).toHaveBeenCalledWith({ anchor: 'a1' });
    });

    it('does not confirm a deletion when removing the activity failed', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      runs.activityIds = new Set(['a1']);
      runs.removeActivities.mockReturnValue(false);
      plugin.deletedRuns.mockResolvedValue({ workoutIds: ['a1'], anchor: 'a1' });
      mount();
      await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
      expect(plugin.confirmDeleted).not.toHaveBeenCalled();
    });
  });
});
