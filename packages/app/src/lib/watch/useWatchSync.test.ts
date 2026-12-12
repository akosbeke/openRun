import { act, renderHook, waitFor } from '@testing-library/react';
import type { WatchStatus } from '@openrun/capacitor-watch';
import { afterEach, beforeEach, vi } from 'vitest';
import { fixturePlans } from '../../test/plans';
import { useWatchSync } from './useWatchSync';

const plugin = vi.hoisted(() => ({
  status: vi.fn(),
  requestAuthorization: vi.fn(),
  replaceAll: vi.fn(),
}));
vi.mock('@openrun/capacitor-watch', () => ({ WatchScheduler: plugin }));
vi.mock('@capacitor/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@capacitor/core')>();
  return { ...actual, Capacitor: { ...actual.Capacitor, isNativePlatform: () => true } };
});

const plan = fixturePlans.benchmark;
// App keeps the list in state, so its identity only changes with its content
const NONE: readonly string[] = [];
const allowed: WatchStatus = { supported: true, authorization: 'authorized' };
const status = (authorization: WatchStatus['authorization']): WatchStatus => ({
  supported: true,
  authorization,
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-11T12:00:00'));
  localStorage.clear();
  plugin.status.mockResolvedValue(allowed);
  plugin.replaceAll.mockImplementation(
    async ({ workouts }: { workouts: { sessionId: string }[] }) => ({
      scheduled: workouts.map((w) => ({ sessionId: w.sessionId, planId: w.sessionId })),
    }),
  );
});
afterEach(() => {
  vi.resetAllMocks();
  vi.useRealTimers();
});

describe('useWatchSync', () => {
  it('syncs the plan when scheduling is allowed', async () => {
    const { result } = renderHook(() => useWatchSync(plan, NONE));
    await waitFor(() => expect(result.current.state.kind).toBe('synced'));
    expect(plugin.replaceAll).toHaveBeenCalledTimes(1);
  });

  it('asks for permission first and syncs once it is granted', async () => {
    plugin.status.mockResolvedValue(status('notDetermined'));
    plugin.requestAuthorization.mockResolvedValue(allowed);
    const { result } = renderHook(() => useWatchSync(plan, NONE));
    await waitFor(() => expect(result.current.state).toEqual({ kind: 'needsPermission' }));
    expect(plugin.replaceAll).not.toHaveBeenCalled();
    await act(() => result.current.askPermission());
    await waitFor(() => expect(result.current.state.kind).toBe('synced'));
  });

  it.each(['denied', 'restricted'] as const)('shows %s permission as denied', async (a) => {
    plugin.status.mockResolvedValue(status(a));
    const { result } = renderHook(() => useWatchSync(plan, NONE));
    await waitFor(() => expect(result.current.state).toEqual({ kind: 'denied' }));
    expect(plugin.replaceAll).not.toHaveBeenCalled();
  });

  it('remembers Not now until the watch is turned on again', async () => {
    plugin.status.mockResolvedValue(status('notDetermined'));
    const first = renderHook(() => useWatchSync(plan, NONE));
    await waitFor(() => expect(first.result.current.state.kind).toBe('needsPermission'));
    act(() => first.result.current.notNow());
    expect(first.result.current.state).toEqual({ kind: 'off' });
    first.unmount();
    plugin.status.mockClear();

    const { result } = renderHook(() => useWatchSync(plan, NONE));
    expect(result.current.state).toEqual({ kind: 'off' });
    expect(plugin.status).not.toHaveBeenCalled();
    act(() => result.current.turnOn());
    await waitFor(() => expect(result.current.state).toEqual({ kind: 'needsPermission' }));
  });

  it('syncs again when the treadmill choice changes or the app comes back', async () => {
    const { result, rerender } = renderHook(({ indoor }) => useWatchSync(plan, indoor), {
      initialProps: { indoor: NONE },
    });
    await waitFor(() => expect(plugin.replaceAll).toHaveBeenCalledTimes(1));
    rerender({ indoor: ['2026-12-12-run-1'] });
    await waitFor(() => expect(plugin.replaceAll).toHaveBeenCalledTimes(2));
    document.dispatchEvent(new Event('visibilitychange'));
    await waitFor(() => expect(plugin.replaceAll).toHaveBeenCalledTimes(3));
    expect(result.current.state.kind).toBe('synced');
  });

  it('records a status failure instead of throwing', async () => {
    plugin.status.mockRejectedValue(Object.assign(new Error('no'), { code: 'unsupported' }));
    const { result } = renderHook(() => useWatchSync(plan, NONE));
    await waitFor(() =>
      expect(result.current.state).toMatchObject({
        kind: 'synced',
        result: { error: 'unsupported' },
      }),
    );
  });
});
