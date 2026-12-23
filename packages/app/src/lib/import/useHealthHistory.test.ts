import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';
import { useHealthHistory } from './useHealthHistory';

const plugin = vi.hoisted(() => ({
  status: vi.fn(),
  requestAuthorization: vi.fn(),
  requestHistoryAuthorization: vi.fn(),
  setEnabled: vi.fn(),
}));
vi.mock('@plansays/capacitor-watch', () => ({ RunImport: plugin }));
const native = vi.hoisted(() => ({ on: true }));
vi.mock('@capacitor/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@capacitor/core')>();
  return { ...actual, Capacitor: { ...actual.Capacitor, isNativePlatform: () => native.on } };
});

beforeEach(() => {
  plugin.status.mockResolvedValue({ available: true, asked: false, historyAsked: false });
  plugin.requestHistoryAuthorization.mockResolvedValue({
    available: true,
    asked: false,
    historyAsked: true,
  });
  plugin.setEnabled.mockResolvedValue(undefined);
});
afterEach(() => {
  native.on = true;
  vi.resetAllMocks();
  vi.restoreAllMocks();
});

describe('useHealthHistory', () => {
  it('is unavailable on the web without asking the plugin', () => {
    native.on = false;
    const { result } = renderHook(() => useHealthHistory());
    expect(result.current.access).toBe('unavailable');
    expect(plugin.status).not.toHaveBeenCalled();
  });

  it('is unknown until the status is read', async () => {
    const { result } = renderHook(() => useHealthHistory());
    expect(result.current.access).toBeUndefined();
    await waitFor(() => expect(result.current.access).toBe('notAsked'));
  });

  it('reads asked history access as asked', async () => {
    plugin.status.mockResolvedValue({ available: true, asked: false, historyAsked: true });
    const { result } = renderHook(() => useHealthHistory());
    await waitFor(() => expect(result.current.access).toBe('asked'));
  });

  it('is unavailable where Health is not', async () => {
    plugin.status.mockResolvedValue({ available: false, asked: false, historyAsked: false });
    const { result } = renderHook(() => useHealthHistory());
    await waitFor(() => expect(result.current.access).toBe('unavailable'));
  });

  it('logs a status that cannot be read and treats Health as unavailable', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    plugin.status.mockRejectedValue(new Error('no'));
    const { result } = renderHook(() => useHealthHistory());
    await waitFor(() => expect(result.current.access).toBe('unavailable'));
    expect(error).toHaveBeenCalledOnce();
  });

  it('keeps the last known access when a later status cannot be read', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    plugin.status.mockResolvedValue({ available: true, asked: false, historyAsked: true });
    const { result } = renderHook(() => useHealthHistory());
    await waitFor(() => expect(result.current.access).toBe('asked'));
    plugin.status.mockRejectedValue(new Error('no'));
    await act(() => result.current.refresh());
    expect(result.current.access).toBe('asked');
    expect(plugin.setEnabled).not.toHaveBeenCalledWith({ enabled: false });
    expect(error).toHaveBeenCalledOnce();
  });

  it('asks only for history and turns reading on', async () => {
    const { result } = renderHook(() => useHealthHistory());
    await waitFor(() => expect(result.current.access).toBe('notAsked'));
    await act(() => result.current.ask());
    expect(result.current.access).toBe('asked');
    expect(plugin.requestAuthorization).not.toHaveBeenCalled();
    expect(plugin.setEnabled).toHaveBeenCalledWith({ enabled: true });
    const [ask, enable] = [plugin.requestHistoryAuthorization, plugin.setEnabled].map(
      (fn) => fn.mock.invocationCallOrder[0] ?? Infinity,
    );
    expect(ask).toBeLessThan(enable ?? 0);
  });

  it('logs a failed request and keeps the card', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    plugin.requestHistoryAuthorization.mockRejectedValue(new Error('no'));
    const { result } = renderHook(() => useHealthHistory());
    await waitFor(() => expect(result.current.access).toBe('notAsked'));
    await act(() => result.current.ask());
    expect(result.current.access).toBe('notAsked');
    expect(plugin.setEnabled).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledOnce();
  });

  it('knows whether reading finished runs was asked', async () => {
    plugin.status.mockResolvedValue({ available: true, asked: false, historyAsked: true });
    const { result } = renderHook(() => useHealthHistory());
    await waitFor(() => expect(result.current.readBackAsked).toBe(false));
    expect(result.current.access).toBe('asked');
  });

  it('asking for finished runs only asks', async () => {
    const { result } = renderHook(() => useHealthHistory());
    await waitFor(() => expect(result.current.readBackAsked).toBe(false));
    plugin.requestAuthorization.mockResolvedValue({ available: true, asked: true });
    plugin.status.mockResolvedValue({ available: true, asked: true, historyAsked: false });
    await act(() => result.current.askReadBack());
    expect(plugin.requestAuthorization).toHaveBeenCalledOnce();
    expect(plugin.setEnabled).not.toHaveBeenCalled();
    expect(result.current.readBackAsked).toBe(true);
  });

  it('reads the access again when refreshed', async () => {
    const { result } = renderHook(() => useHealthHistory());
    await waitFor(() => expect(result.current.access).toBe('notAsked'));
    plugin.status.mockResolvedValue({ available: true, asked: true, historyAsked: true });
    await act(() => result.current.refresh());
    expect(result.current.access).toBe('asked');
  });

  it('reads the access again when the app comes back', async () => {
    const { result } = renderHook(() => useHealthHistory());
    await waitFor(() => expect(result.current.access).toBe('notAsked'));
    plugin.status.mockResolvedValue({ available: true, asked: false, historyAsked: true });
    document.dispatchEvent(new Event('visibilitychange'));
    await waitFor(() => expect(result.current.access).toBe('asked'));
  });

  it('does not listen for the app coming back on the web', () => {
    native.on = false;
    renderHook(() => useHealthHistory());
    document.dispatchEvent(new Event('visibilitychange'));
    expect(plugin.status).not.toHaveBeenCalled();
  });
});
