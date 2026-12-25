import { watchSchedule } from '@plansays/engine';
import type { DistanceUnit, WatchWorkout } from '@plansays/engine';
import { textFor } from '@plansays/text';
import type { Language } from '@plansays/text';
import { createElement } from 'react';
import type { ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { WatchStatus } from '@plansays/capacitor-watch';
import { afterEach, beforeEach, vi } from 'vitest';
import { addDays } from '../dates';
import { readWriteStorage } from '../storage';
import { TextContext } from '../text';
import { fixturePlans, milesPlan, raceChain } from '../../test/plans';
import { CLEAR_KEY, SYNC_KEY, loadSent, nativeWorkout } from './sync';
import { OFF_KEY, useWatchSync } from './useWatchSync';

const plugin = vi.hoisted(() => ({
  status: vi.fn(),
  requestAuthorization: vi.fn(),
  replaceAll: vi.fn(),
}));
const runImport = vi.hoisted(() => ({
  status: vi.fn(),
  requestAuthorization: vi.fn(),
  setEnabled: vi.fn(),
}));
vi.mock('@plansays/capacitor-watch', () => ({ WatchScheduler: plugin, RunImport: runImport }));
vi.mock('@capacitor/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@capacitor/core')>();
  return { ...actual, Capacitor: { ...actual.Capacitor, isNativePlatform: () => true } };
});

const text = textFor('en');
const named = (workouts: readonly WatchWorkout[]) => workouts.map((w) => nativeWorkout(w, text));

// App keeps the chain in state, so its identity only changes with its content
const plans = [fixturePlans.benchmark];
// App keeps the list in state, so its identity only changes with its content
const NONE: readonly string[] = [];
const allowed: WatchStatus = { supported: true, authorization: 'authorized' };
const status = (authorization: WatchStatus['authorization']): WatchStatus => ({
  supported: true,
  authorization,
});
// Reading back runs is still to be asked, with the watch already refused
const REFUSED = { kind: 'needsPermission', watchDenied: true };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-11T12:00:00'));
  localStorage.clear();
  plugin.status.mockResolvedValue(allowed);
  runImport.status.mockResolvedValue({ available: true, asked: true });
  runImport.requestAuthorization.mockResolvedValue({ available: true, asked: true });
  runImport.setEnabled.mockResolvedValue(undefined);
  plugin.replaceAll.mockImplementation(
    async ({ workouts }: { workouts: { sessionId: string }[] }) => ({
      scheduled: workouts.map((w) => ({ sessionId: w.sessionId, planId: w.sessionId })),
      missing: [],
    }),
  );
});
afterEach(() => {
  vi.resetAllMocks();
  vi.useRealTimers();
});

describe('useWatchSync', () => {
  it('sends the workouts of the plan that follows within the week', async () => {
    const { race, recovery } = raceChain();
    const first = recovery.weeks.flatMap((w) => w.sessions).find((s) => s.kind === 'run');
    if (first === undefined) throw new Error('recovery has no run');
    vi.setSystemTime(new Date(`${addDays(first.date, -2)}T12:00:00`));
    const chain = [race, recovery];
    const { result } = renderHook(() => useWatchSync(chain, NONE, NONE, false, 'km'));
    await waitFor(() => expect(result.current.state.kind).toBe('synced'));
    const sent = plugin.replaceAll.mock.calls[0]?.[0] as { workouts: { sessionId: string }[] };
    expect(sent.workouts.map((w) => w.sessionId)).toContain(first.id);
  });

  it('syncs the plan when scheduling is allowed', async () => {
    const { result } = renderHook(() => useWatchSync(plans, NONE, NONE, false, 'km'));
    await waitFor(() => expect(result.current.state.kind).toBe('synced'));
    expect(plugin.replaceAll).toHaveBeenCalledTimes(1);
  });

  it('names the steps in the numbers of the region', async () => {
    const treadmill = fixturePlans.benchmark.weeks.flatMap((w) => w.sessions.map((s) => s.id));
    const { result } = renderHook(() => useWatchSync(plans, treadmill, NONE, false, 'km'), {
      wrapper: ({ children }: { children: ReactNode }) =>
        createElement(TextContext.Provider, { value: textFor('en', 'DE') }, children),
    });
    await waitFor(() => expect(result.current.state.kind).toBe('synced'));
    const sent = JSON.stringify(plugin.replaceAll.mock.calls);
    expect(sent).toMatch(/\d,\d km\/h/);
    expect(sent).not.toMatch(/\d\.\d km\/h/);
  });

  it('asks for permission first and syncs once it is granted', async () => {
    plugin.status.mockResolvedValue(status('notDetermined'));
    plugin.requestAuthorization.mockResolvedValue(allowed);
    const { result } = renderHook(() => useWatchSync(plans, NONE, NONE, false, 'km'));
    await waitFor(() => expect(result.current.state).toStrictEqual({ kind: 'needsPermission' }));
    expect(plugin.replaceAll).not.toHaveBeenCalled();
    await act(() => result.current.askPermission());
    await waitFor(() => expect(result.current.state.kind).toBe('synced'));
  });

  it('asks for workouts and run read-back in one sheet', async () => {
    runImport.status.mockResolvedValue({ available: true, asked: false });
    plugin.requestAuthorization.mockResolvedValue(allowed);
    const { result } = renderHook(() => useWatchSync(plans, NONE, NONE, false, 'km'));
    await waitFor(() => expect(result.current.state).toEqual({ kind: 'needsPermission' }));
    expect(plugin.replaceAll).not.toHaveBeenCalled();
    runImport.status.mockResolvedValue({ available: true, asked: true });
    await act(() => result.current.askPermission());
    await waitFor(() => expect(result.current.state.kind).toBe('synced'));
    const [workouts, readBack, enable] = [
      plugin.requestAuthorization,
      runImport.requestAuthorization,
      runImport.setEnabled,
    ].map((fn) => fn.mock.invocationCallOrder[0] ?? Infinity);
    expect(workouts).toBeLessThan(readBack ?? 0);
    expect(readBack).toBeLessThan(enable ?? 0);
    expect(runImport.setEnabled).toHaveBeenCalledWith({ enabled: true });
  });

  it('syncs without asking for read-back where health data is unavailable', async () => {
    runImport.status.mockResolvedValue({ available: false, asked: false });
    const { result } = renderHook(() => useWatchSync(plans, NONE, NONE, false, 'km'));
    await waitFor(() => expect(result.current.state.kind).toBe('synced'));
  });

  it.each(['denied', 'restricted'] as const)('shows %s permission as denied', async (a) => {
    plugin.status.mockResolvedValue(status(a));
    const { result } = renderHook(() => useWatchSync(plans, NONE, NONE, false, 'km'));
    await waitFor(() => expect(result.current.state).toEqual({ kind: 'denied' }));
    expect(plugin.replaceAll).not.toHaveBeenCalled();
  });

  // As after a delete of all data: the watch answer stays, Health is to be asked again
  it.each(['denied', 'restricted'] as const)(
    'still asks for run read-back with the watch permission %s',
    async (a) => {
      plugin.status.mockResolvedValue(status(a));
      plugin.requestAuthorization.mockResolvedValue(status(a));
      runImport.status.mockResolvedValue({ available: true, asked: false });
      const { result } = renderHook(() => useWatchSync(plans, NONE, NONE, false, 'km'));
      await waitFor(() => expect(result.current.state).toEqual(REFUSED));
      await act(() => result.current.askPermission());
      expect(runImport.requestAuthorization).toHaveBeenCalledTimes(1);
      expect(result.current.state).toEqual({ kind: 'denied' });
      expect(plugin.replaceAll).not.toHaveBeenCalled();
    },
  );

  it('does not ask again at the next launch once run read-back was asked with the watch denied', async () => {
    plugin.status.mockResolvedValue(status('denied'));
    plugin.requestAuthorization.mockResolvedValue(status('denied'));
    runImport.status.mockResolvedValue({ available: true, asked: false });
    const first = renderHook(() => useWatchSync(plans, NONE, NONE, false, 'km'));
    await waitFor(() => expect(first.result.current.state).toEqual(REFUSED));
    await act(() => first.result.current.askPermission());
    first.unmount();
    runImport.status.mockResolvedValue({ available: true, asked: true });

    const { result } = renderHook(() => useWatchSync(plans, NONE, NONE, false, 'km'));
    await waitFor(() => expect(result.current.state).toEqual({ kind: 'denied' }));
  });

  it('stays off at the next launch after Not now with the watch denied', async () => {
    plugin.status.mockResolvedValue(status('denied'));
    runImport.status.mockResolvedValue({ available: true, asked: false });
    const first = renderHook(() => useWatchSync(plans, NONE, NONE, false, 'km'));
    await waitFor(() => expect(first.result.current.state).toEqual(REFUSED));
    act(() => first.result.current.notNow());
    first.unmount();

    const { result } = renderHook(() => useWatchSync(plans, NONE, NONE, false, 'km'));
    await act(() => Promise.resolve());
    expect(result.current.state).toEqual({ kind: 'off' });
  });

  it('remembers Not now until the watch is turned on again', async () => {
    plugin.status.mockResolvedValue(status('notDetermined'));
    const first = renderHook(() => useWatchSync(plans, NONE, NONE, false, 'km'));
    await waitFor(() => expect(first.result.current.state.kind).toBe('needsPermission'));
    act(() => first.result.current.notNow());
    expect(first.result.current.state).toEqual({ kind: 'off' });
    expect(runImport.setEnabled).toHaveBeenLastCalledWith({ enabled: false });
    first.unmount();
    plugin.status.mockClear();
    runImport.setEnabled.mockClear();

    const { result } = renderHook(() => useWatchSync(plans, NONE, NONE, false, 'km'));
    expect(result.current.state).toEqual({ kind: 'off' });
    await waitFor(() => expect(plugin.status).toHaveBeenCalled());
    await act(() => Promise.resolve());
    expect(result.current.state).toEqual({ kind: 'off' });
    expect(plugin.replaceAll).not.toHaveBeenCalled();
    // The native side imports unless told otherwise
    expect(runImport.setEnabled).toHaveBeenCalledWith({ enabled: false });
    act(() => result.current.turnOn());
    expect(runImport.setEnabled).toHaveBeenLastCalledWith({ enabled: true });
    await waitFor(() => expect(result.current.state).toEqual({ kind: 'needsPermission' }));
  });

  it('keeps reading runs after Not now when Progress was allowed', async () => {
    plugin.status.mockResolvedValue(status('notDetermined'));
    const { result } = renderHook(() => useWatchSync(plans, NONE, NONE, true, 'km'));
    await waitFor(() => expect(result.current.state.kind).toBe('needsPermission'));
    act(() => result.current.notNow());
    expect(result.current.state).toEqual({ kind: 'off' });
    expect(runImport.setEnabled).toHaveBeenLastCalledWith({ enabled: true });
    expect(runImport.setEnabled).not.toHaveBeenCalledWith({ enabled: false });
  });

  it('waits for the Progress access before telling the native side on a launch with the loop off', async () => {
    localStorage.setItem(OFF_KEY, '1');
    const { rerender } = renderHook(
      ({ keep }: { keep: boolean | undefined }) => useWatchSync(plans, NONE, NONE, keep, 'km'),
      { initialProps: { keep: undefined as boolean | undefined } },
    );
    await act(() => Promise.resolve());
    expect(runImport.setEnabled).not.toHaveBeenCalled();
    rerender({ keep: true });
    expect(runImport.setEnabled).toHaveBeenCalledOnce();
    expect(runImport.setEnabled).toHaveBeenCalledWith({ enabled: true });
  });

  it('stops reading on a launch with the loop off when Progress was not allowed', () => {
    localStorage.setItem(OFF_KEY, '1');
    renderHook(() => useWatchSync(plans, NONE, NONE, false, 'km'));
    expect(runImport.setEnabled).toHaveBeenCalledOnce();
    expect(runImport.setEnabled).toHaveBeenCalledWith({ enabled: false });
  });

  it('syncs again when the treadmill choice changes or the app comes back', async () => {
    const { result, rerender } = renderHook(
      ({ indoor }) => useWatchSync(plans, indoor, NONE, false, 'km'),
      {
        initialProps: { indoor: NONE },
      },
    );
    await waitFor(() => expect(plugin.replaceAll).toHaveBeenCalledTimes(1));
    rerender({ indoor: ['2026-12-12-run-1'] });
    await waitFor(() => expect(plugin.replaceAll).toHaveBeenCalledTimes(2));
    document.dispatchEvent(new Event('visibilitychange'));
    await waitFor(() => expect(plugin.replaceAll).toHaveBeenCalledTimes(3));
    expect(result.current.state.kind).toBe('synced');
  });

  it('sends the workouts again once when the unit changes', async () => {
    const miles = [milesPlan()];
    const { result, rerender } = renderHook(
      ({ unit }) => useWatchSync(miles, NONE, NONE, false, unit),
      { initialProps: { unit: 'km' as DistanceUnit } },
    );
    await waitFor(() => expect(result.current.state.kind).toBe('synced'));
    const settled = () => act(() => new Promise((r) => setTimeout(r, 20)));
    rerender({ unit: 'km' });
    await settled();
    expect(plugin.replaceAll).toHaveBeenCalledTimes(1);
    const inKm = named(watchSchedule(miles, '2026-12-11', [], 'km'));
    expect(plugin.replaceAll).toHaveBeenLastCalledWith({ workouts: inKm });

    rerender({ unit: 'mi' });
    await waitFor(() => expect(plugin.replaceAll).toHaveBeenCalledTimes(2));
    rerender({ unit: 'mi' });
    await settled();
    expect(plugin.replaceAll).toHaveBeenCalledTimes(2);
    const inMiles = named(watchSchedule(miles, '2026-12-11', [], 'mi'));
    expect(inMiles).not.toEqual(inKm);
    expect(plugin.replaceAll).toHaveBeenLastCalledWith({ workouts: inMiles });
  });

  describe('when the language changes', () => {
    // App with its chosen language and region
    function open(language: Language, region?: string) {
      let text = textFor(language, region);
      const wrapper = ({ children }: { children: ReactNode }) =>
        createElement(TextContext.Provider, { value: text }, children);
      const hook = renderHook(() => useWatchSync(plans, NONE, NONE, false, 'km'), { wrapper });
      return {
        ...hook,
        speak(next: Language, nextRegion?: string) {
          text = textFor(next, nextRegion);
          hook.rerender();
        },
      };
    }
    const settled = () => act(() => new Promise((r) => setTimeout(r, 20)));
    const week = watchSchedule(plans, '2026-12-11', [], 'km');
    const inHungarian = { workouts: week.map((w) => nativeWorkout(w, textFor('hu'))) };
    const languagesSent = () => [
      ...new Set(Object.values(loadSent(readWriteStorage)).map((entry) => entry.language)),
    ];

    it('sends the workouts again once, in the new language', async () => {
      const { result, speak } = open('en');
      await waitFor(() => expect(result.current.state.kind).toBe('synced'));
      expect(languagesSent()).toEqual(['en']);

      speak('hu');
      await waitFor(() => expect(plugin.replaceAll).toHaveBeenCalledTimes(2));
      speak('hu');
      await settled();
      expect(plugin.replaceAll).toHaveBeenCalledTimes(2);
      expect(inHungarian).not.toEqual({ workouts: named(week) });
      expect(plugin.replaceAll).toHaveBeenLastCalledWith(inHungarian);
      expect(languagesSent()).toEqual(['hu']);
    });

    it('sends them again when it changes while they are being sent', async () => {
      const send = plugin.replaceAll.getMockImplementation();
      let release: () => void = () => undefined;
      const held = new Promise<void>((resolve) => (release = resolve));
      plugin.replaceAll.mockImplementationOnce(async (sent) => {
        await held;
        return send?.(sent);
      });
      let recordedFirst: string[] = [];
      plugin.replaceAll.mockImplementationOnce(async (sent) => {
        recordedFirst = languagesSent();
        return send?.(sent);
      });
      const { speak } = open('en');
      await waitFor(() => expect(plugin.replaceAll).toHaveBeenCalledTimes(1));
      speak('hu');
      await settled();
      expect(plugin.replaceAll).toHaveBeenCalledTimes(1);

      await act(async () => release());
      await waitFor(() => expect(languagesSent()).toEqual(['hu']));
      await settled();
      expect(plugin.replaceAll).toHaveBeenCalledTimes(2);
      // The first ones are recorded as what they were sent in
      expect(recordedFirst).toEqual(['en']);
      expect(plugin.replaceAll).toHaveBeenLastCalledWith(inHungarian);
    });

    it('sends nothing again when only the region changes', async () => {
      const { result, speak } = open('en', 'IE');
      await waitFor(() => expect(result.current.state.kind).toBe('synced'));
      speak('en', 'GB');
      await settled();
      expect(plugin.replaceAll).toHaveBeenCalledTimes(1);
    });

    it('sends them on the next return when the watch could not be reached', async () => {
      const { result, speak } = open('en');
      await waitFor(() => expect(result.current.state.kind).toBe('synced'));
      plugin.replaceAll.mockRejectedValueOnce(new Error('out of reach'));
      speak('hu');
      await waitFor(() =>
        expect(result.current.state).toMatchObject({ result: { error: 'failed' } }),
      );
      expect(languagesSent()).toEqual(['en']);

      document.dispatchEvent(new Event('visibilitychange'));
      await waitFor(() => expect(languagesSent()).toEqual(['hu']));
      expect(plugin.replaceAll).toHaveBeenLastCalledWith(inHungarian);
    });

    it('sends them at the next launch when the app was closed before', async () => {
      const first = open('en');
      await waitFor(() => expect(first.result.current.state.kind).toBe('synced'));
      plugin.status.mockReturnValueOnce(new Promise(() => undefined));
      first.speak('hu');
      first.unmount();
      expect(languagesSent()).toEqual(['en']);

      open('hu');
      await waitFor(() => expect(languagesSent()).toEqual(['hu']));
      expect(plugin.replaceAll).toHaveBeenLastCalledWith(inHungarian);
    });

    it('sends nothing while the watch is off, and the new language once it is on', async () => {
      localStorage.setItem(OFF_KEY, '1');
      const { result, speak } = open('en');
      speak('hu');
      await settled();
      expect(plugin.replaceAll).not.toHaveBeenCalled();
      act(() => result.current.turnOn());
      await waitFor(() => expect(plugin.replaceAll).toHaveBeenCalledTimes(1));
      expect(plugin.replaceAll).toHaveBeenLastCalledWith(inHungarian);
    });
  });

  it('never asks for permission on a device that cannot schedule workouts', async () => {
    plugin.status.mockResolvedValue({ supported: false, authorization: 'notDetermined' });
    const { result } = renderHook(() => useWatchSync(plans, NONE, NONE, false, 'km'));
    await waitFor(() =>
      expect(result.current.state).toMatchObject({
        kind: 'synced',
        result: { error: 'unsupported' },
      }),
    );
    expect(JSON.parse(localStorage.getItem(SYNC_KEY) ?? 'null')).toEqual(
      result.current.state.kind === 'synced' ? result.current.state.result : undefined,
    );
    expect(plugin.requestAuthorization).not.toHaveBeenCalled();
    expect(plugin.replaceAll).not.toHaveBeenCalled();
  });

  it('keeps no error when the status cannot be read with the loop off', async () => {
    localStorage.setItem(OFF_KEY, '1');
    plugin.status.mockRejectedValue(new Error('no'));
    const { result } = renderHook(() => useWatchSync(plans, NONE, NONE, false, 'km'));
    await waitFor(() => expect(plugin.status).toHaveBeenCalled());
    await act(() => Promise.resolve());
    expect(result.current.state).toEqual({ kind: 'off' });
    expect(localStorage.getItem(SYNC_KEY)).toBeNull();
  });

  describe('with no Apple Watch paired', () => {
    const unpaired: WatchStatus = { ...status('notDetermined'), paired: false };
    beforeEach(() => plugin.status.mockResolvedValue(unpaired));
    const start = () => renderHook(() => useWatchSync(plans, NONE, NONE, false, 'km'));

    it('sends nothing and reports no error', async () => {
      const { result } = start();
      await waitFor(() => expect(result.current.state).toEqual({ kind: 'noWatch' }));
      expect(plugin.replaceAll).not.toHaveBeenCalled();
      expect(localStorage.getItem(SYNC_KEY)).toBeNull();
    });

    it('asks only for reading back runs', async () => {
      runImport.status.mockResolvedValue({ available: true, asked: false });
      const { result } = start();
      await waitFor(() =>
        expect(result.current.state).toEqual({ kind: 'needsPermission', noWatch: true }),
      );
      await act(() => result.current.askPermission());
      expect(runImport.requestAuthorization).toHaveBeenCalledTimes(1);
      expect(plugin.requestAuthorization).not.toHaveBeenCalled();
      expect(result.current.state).toEqual({ kind: 'noWatch' });
    });

    it('does not say the sync is off after Not now, nor at the next launch', async () => {
      runImport.status.mockResolvedValue({ available: true, asked: false });
      const first = start();
      await waitFor(() => expect(first.result.current.state.kind).toBe('needsPermission'));
      act(() => first.result.current.notNow());
      expect(first.result.current.state).toEqual({ kind: 'noWatch' });
      first.unmount();
      const { result } = start();
      await waitFor(() => expect(result.current.state).toEqual({ kind: 'noWatch' }));
    });

    it('asks for the watch once one is paired', async () => {
      const { result } = start();
      await waitFor(() => expect(result.current.state).toEqual({ kind: 'noWatch' }));
      plugin.status.mockResolvedValue({ ...unpaired, paired: true });
      act(() => void document.dispatchEvent(new Event('visibilitychange')));
      await waitFor(() => expect(result.current.state).toEqual({ kind: 'needsPermission' }));
    });

    it('offers to turn the sync on once one is paired after Not now', async () => {
      localStorage.setItem(OFF_KEY, '1');
      const { result } = start();
      await waitFor(() => expect(result.current.state).toEqual({ kind: 'noWatch' }));
      plugin.status.mockResolvedValue({ ...allowed, paired: true });
      act(() => void document.dispatchEvent(new Event('visibilitychange')));
      await waitFor(() => expect(result.current.state).toEqual({ kind: 'off' }));
      expect(plugin.replaceAll).not.toHaveBeenCalled();
    });
  });

  it('stores the unsupported result once however often it checks', async () => {
    plugin.status.mockResolvedValue({ supported: false, authorization: 'notDetermined' });
    const setItem = vi.spyOn(localStorage, 'setItem');
    renderHook(() => useWatchSync(plans, NONE, NONE, false, 'km'));
    await waitFor(() => expect(plugin.status).toHaveBeenCalledTimes(1));
    document.dispatchEvent(new Event('visibilitychange'));
    await waitFor(() => expect(plugin.status).toHaveBeenCalledTimes(2));
    await act(() => Promise.resolve());
    expect(setItem.mock.calls.filter(([key]) => key === SYNC_KEY)).toHaveLength(1);
  });

  it('shows a sync that throws as failed and logs it', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    plugin.replaceAll.mockResolvedValue({
      scheduled: [{ sessionId: 'nope', planId: 'x' }],
      missing: [],
    });
    const { result } = renderHook(() => useWatchSync(plans, NONE, NONE, false, 'km'));
    await waitFor(() =>
      expect(result.current.state).toMatchObject({ kind: 'synced', result: { error: 'failed' } }),
    );
    expect(JSON.parse(localStorage.getItem(SYNC_KEY) ?? 'null')).toMatchObject({
      error: 'failed',
    });
    expect(error).toHaveBeenCalledOnce();
  });

  it('stays off when Not now is tapped during a sync', async () => {
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => (release = resolve));
    plugin.replaceAll.mockImplementation(async () => {
      await held;
      return { scheduled: [], missing: [] };
    });
    const { result } = renderHook(() => useWatchSync(plans, NONE, NONE, false, 'km'));
    await waitFor(() => expect(plugin.replaceAll).toHaveBeenCalledTimes(1));
    act(() => result.current.notNow());
    release();
    await waitFor(() => expect(localStorage.getItem(SYNC_KEY)).not.toBeNull());
    await act(() => Promise.resolve());
    expect(result.current.state).toEqual({ kind: 'off' });
  });

  it('records a status failure instead of throwing', async () => {
    plugin.status.mockRejectedValue(Object.assign(new Error('no'), { code: 'unsupported' }));
    const { result } = renderHook(() => useWatchSync(plans, NONE, NONE, false, 'km'));
    await waitFor(() =>
      expect(result.current.state).toMatchObject({
        kind: 'synced',
        result: { error: 'unsupported' },
      }),
    );
  });

  const emptyCalls = () =>
    plugin.replaceAll.mock.calls.filter(
      ([arg]) => (arg as { workouts: unknown[] }).workouts.length === 0,
    );

  it('turning off clears every workout from the watch', async () => {
    const { result } = renderHook(() => useWatchSync(plans, NONE, NONE, false, 'km'));
    await waitFor(() => expect(result.current.state.kind).toBe('synced'));
    act(() => result.current.turnOff());
    await waitFor(() => expect(localStorage.getItem(CLEAR_KEY)).toBeNull());
    expect(plugin.replaceAll).toHaveBeenLastCalledWith({ workouts: [] });
    expect(result.current.state).toEqual({ kind: 'off' });
    expect(result.current.clearFailed).toBe(false);
  });

  it.each([true, false])(
    'turning off keeps reading runs when Progress has Health access is %s',
    async (keepReading) => {
      const { result } = renderHook(() => useWatchSync(plans, NONE, NONE, keepReading, 'km'));
      await waitFor(() => expect(result.current.state.kind).toBe('synced'));
      act(() => result.current.turnOff());
      await waitFor(() => expect(localStorage.getItem(CLEAR_KEY)).toBeNull());
      expect(runImport.setEnabled).toHaveBeenLastCalledWith({ enabled: keepReading });
    },
  );

  it('a failed clear is shown and tried again at the next launch', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const first = renderHook(() => useWatchSync(plans, NONE, NONE, false, 'km'));
    await waitFor(() => expect(first.result.current.state.kind).toBe('synced'));
    plugin.replaceAll.mockRejectedValueOnce(new Error('watch unreachable'));
    act(() => first.result.current.turnOff());
    await waitFor(() => expect(first.result.current.clearFailed).toBe(true));
    expect(localStorage.getItem(CLEAR_KEY)).toBe('1');
    expect(error).toHaveBeenCalled();
    first.unmount();
    plugin.replaceAll.mockClear();

    renderHook(() => useWatchSync(plans, NONE, NONE, false, 'km'));
    await waitFor(() => expect(localStorage.getItem(CLEAR_KEY)).toBeNull());
    expect(plugin.replaceAll).toHaveBeenCalledWith({ workouts: [] });
  });

  it('turning on drops a pending clear', async () => {
    localStorage.setItem(OFF_KEY, '1');
    localStorage.setItem(CLEAR_KEY, '1');
    plugin.replaceAll.mockRejectedValue(new Error('watch unreachable'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { result } = renderHook(() => useWatchSync(plans, NONE, NONE, false, 'km'));
    await waitFor(() => expect(result.current.clearFailed).toBe(true));
    plugin.replaceAll.mockClear();
    act(() => result.current.turnOn());
    expect(localStorage.getItem(CLEAR_KEY)).toBeNull();
    expect(result.current.clearFailed).toBe(false);
    await waitFor(() => expect(result.current.state.kind).toBe('synced'));
    expect(emptyCalls()).toHaveLength(0);
  });

  it('a sync that resolves after turning off leaves the watch empty', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    plugin.replaceAll.mockImplementationOnce(async () => {
      await gate;
      return { scheduled: [], missing: [] };
    });
    const { result } = renderHook(() => useWatchSync(plans, NONE, NONE, false, 'km'));
    await waitFor(() => expect(plugin.replaceAll).toHaveBeenCalledTimes(1));
    act(() => result.current.turnOff());
    release();
    await waitFor(() => expect(localStorage.getItem(CLEAR_KEY)).toBeNull());
    expect(plugin.replaceAll).toHaveBeenLastCalledWith({ workouts: [] });
  });

  it('a clear that resolves late after turning on is followed by the full sync', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    localStorage.setItem(OFF_KEY, '1');
    localStorage.setItem(CLEAR_KEY, '1');
    plugin.replaceAll.mockImplementationOnce(async () => {
      await gate;
      return { scheduled: [], missing: [] };
    });
    const { result } = renderHook(() => useWatchSync(plans, NONE, NONE, false, 'km'));
    await waitFor(() => expect(plugin.replaceAll).toHaveBeenCalledTimes(1));
    act(() => result.current.turnOn());
    release();
    await waitFor(() => expect(result.current.state.kind).toBe('synced'));
    const last = plugin.replaceAll.mock.lastCall?.[0] as { workouts: unknown[] };
    expect(last.workouts.length).toBeGreaterThan(0);
  });

  it('a status call in flight when turning off does not fill the watch again', async () => {
    let release: (s: WatchStatus) => void = () => undefined;
    plugin.status.mockReturnValueOnce(new Promise<WatchStatus>((resolve) => (release = resolve)));
    const { result } = renderHook(() => useWatchSync(plans, NONE, NONE, false, 'km'));
    await waitFor(() => expect(plugin.status).toHaveBeenCalledTimes(1));
    act(() => result.current.turnOff());
    await waitFor(() => expect(localStorage.getItem(CLEAR_KEY)).toBeNull());
    release(allowed);
    await new Promise((r) => setTimeout(r, 20));
    expect(plugin.replaceAll).toHaveBeenCalledTimes(1);
    expect(plugin.replaceAll).toHaveBeenLastCalledWith({ workouts: [] });
  });

  describe('after a delete, with no plan', () => {
    it('empties the watch once and drops the mark', async () => {
      localStorage.setItem(CLEAR_KEY, '1');
      renderHook(() => useWatchSync(undefined, NONE, NONE, false, 'km'));
      await waitFor(() => expect(localStorage.getItem(CLEAR_KEY)).toBeNull());
      expect(plugin.replaceAll).toHaveBeenCalledExactlyOnceWith({ workouts: [] });
    });

    it('keeps the mark when it fails and tries again on return', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      localStorage.setItem(CLEAR_KEY, '1');
      plugin.replaceAll.mockRejectedValueOnce(new Error('watch unreachable'));
      const { result } = renderHook(() => useWatchSync(undefined, NONE, NONE, false, 'km'));
      await waitFor(() => expect(plugin.replaceAll).toHaveBeenCalledTimes(1));
      expect(localStorage.getItem(CLEAR_KEY)).toBe('1');
      expect(result.current.clearFailed).toBe(false);
      act(() => document.dispatchEvent(new Event('visibilitychange')));
      await waitFor(() => expect(localStorage.getItem(CLEAR_KEY)).toBeNull());
      expect(plugin.replaceAll).toHaveBeenCalledTimes(2);
    });

    it('leaves the watch alone without a mark', async () => {
      renderHook(() => useWatchSync(undefined, NONE, NONE, false, 'km'));
      await waitFor(() => expect(plugin.status).toHaveBeenCalled());
      expect(plugin.replaceAll).not.toHaveBeenCalled();
    });
  });

  it('with a plan and the watch on, a mark never sends an empty schedule', async () => {
    localStorage.setItem(CLEAR_KEY, '1');
    const { result } = renderHook(() => useWatchSync(plans, NONE, NONE, false, 'km'));
    await waitFor(() => expect(result.current.state.kind).toBe('synced'));
    expect(emptyCalls()).toHaveLength(0);
  });
});
