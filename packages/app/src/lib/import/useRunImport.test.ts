import { act, renderHook, waitFor } from '@testing-library/react';
import type { Plan, RunSession } from '@openrun/engine';
import { afterEach, beforeEach, vi } from 'vitest';
import { fixturePlans } from '../../test/plans';
import { readWriteStorage } from '../storage';
import { SENT_KEY } from '../watch/sync';
import { PLAN_KEY } from '../planStore';
import { IMPORT_KEY } from './importState';
import { IMPORT_FAILED_KEY } from './importStatus';
import type { ImportState } from './importState';
import type { PassResult } from './runImport';
import { useRunImport } from './useRunImport';

const plugin = vi.hoisted(() => ({
  foundRuns: vi.fn(),
  efforts: vi.fn(),
  notify: vi.fn(),
  markHandled: vi.fn(),
  finished: vi.fn(),
  addListener: vi.fn(),
}));
vi.mock('@openrun/capacitor-watch', () => ({ RunImport: plugin }));
vi.mock('@capacitor/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@capacitor/core')>();
  return { ...actual, Capacitor: { ...actual.Capacitor, isNativePlatform: () => true } };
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
const treadmill: ImportState['treadmill'] = [{ plannedId: run.id, date: run.date, effort: 7 }];

const result = (over: Partial<PassResult> = {}): PassResult => ({
  plan: imported,
  moved: [{ sessionId: run.id }],
  notices: [{ id: `run-${run.id}`, title: 'How did it feel?', body: 'Add it.', route: '#/today' }],
  handledWorkoutIds: ['w1'],
  handledPlanIds: ['p1'],
  waiting: false,
  failed: 0,
  // A fresh copy each pass, as a pass reads the list back from storage
  state: { fromWatch: [], treadmill: treadmill.map((t) => ({ ...t })) },
  ...over,
});

const listeners = new Map<string, (data: unknown) => void>();

beforeEach(() => {
  localStorage.clear();
  listeners.clear();
  importPass.mockResolvedValue(result());
  flushStorage.mockResolvedValue(undefined);
  plugin.notify.mockResolvedValue(undefined);
  plugin.markHandled.mockResolvedValue(undefined);
  plugin.finished.mockResolvedValue(undefined);
  plugin.addListener.mockImplementation(async (event: string, fn: (data: unknown) => void) => {
    listeners.set(event, fn);
    return { remove: async () => void listeners.delete(event) };
  });
});
afterEach(() => {
  vi.resetAllMocks();
  window.location.hash = '';
});

const mount = (enabled = true) => {
  const save = vi.fn(() => true);
  const hook = renderHook(() => useRunImport({ plan, enabled, save }));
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
    expect(importPass.mock.calls[0]?.[1]).toBe(plan);
    expect(save).toHaveBeenCalledWith(imported, result().moved);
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
    renderHook(() => useRunImport({ plan, enabled: true, save }));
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
    renderHook(() => useRunImport({ plan, enabled: true, save }));
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
    expect(save).toHaveBeenCalledOnce();
    expect(error).toHaveBeenCalledOnce();
    expect(localStorage.getItem(IMPORT_KEY)).not.toBeNull();
    expect(plugin.markHandled).not.toHaveBeenCalled();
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
    renderHook(() => useRunImport({ plan, enabled: true, save }));
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
    await waitFor(() => expect(listeners.has('runsChanged')).toBe(true));
    act(() => listeners.get('runsChanged')?.({}));
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledTimes(2));
    expect(importPass).toHaveBeenCalledTimes(2);
    expect(importPass.mock.calls[1]?.[1]).toBe(plan);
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
    expect(save).toHaveBeenCalledWith(imported, result().moved);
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
    importPass.mockImplementation(async (_deps: unknown, start: Plan) =>
      result({ plan: start, moved: [], notices: [], state: { fromWatch: [], treadmill: [] } }),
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
      ({ p }: { p: Plan }) => useRunImport({ plan: p, enabled: true, save }),
      { initialProps: { p: plan } },
    );
    await waitFor(() => expect(importPass).toHaveBeenCalledTimes(1));
    rerender({ p: edited });
    release();
    await waitFor(() => expect(plugin.finished).toHaveBeenCalledOnce());
    expect(importPass).toHaveBeenCalledTimes(2);
    expect(importPass.mock.calls[1]?.[1]).toBe(edited);
    expect(save).toHaveBeenCalledOnce();
    expect(plugin.markHandled).toHaveBeenCalledOnce();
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
    expect(importPass.mock.calls[1]?.[1]).toBe(imported);
  });

  it('navigates to the route of a tapped notification', async () => {
    mount();
    await waitFor(() => expect(listeners.has('notificationTap')).toBe(true));
    act(() =>
      listeners.get('notificationTap')?.({ route: `#/workout/${run.id}?date=${run.date}` }),
    );
    expect(window.location.hash).toBe(`#/workout/${run.id}?date=${run.date}`);
  });
});
