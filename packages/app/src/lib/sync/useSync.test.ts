import { act, renderHook, waitFor } from '@testing-library/react';
import { emptyDocument } from '@openrun/training';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Saved } from '../trainingStore';
import { SYNC_KEY } from './state';
import type { SyncState } from './types';
import { useSync } from './useSync';

const native = vi.hoisted(() => ({ on: true }));
vi.mock('@capacitor/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@capacitor/core')>();
  return { ...actual, Capacitor: { ...actual.Capacitor, isNativePlatform: () => native.on } };
});
const serverConnect = vi.hoisted(() => ({
  signIn: vi.fn(),
  getKey: vi.fn(),
  setKey: vi.fn(),
  deleteKey: vi.fn(),
}));
vi.mock('./serverConnect', () => ({ ServerConnect: serverConnect }));

const state: SyncState = {
  connection: { address: 'https://run.example.com', account: 'runner', generation: 'gen-1' },
  confirmed: { version: 3, doc: emptyDocument },
  queue: [],
};
const saved: Saved = { saved: true, archiveFailed: false, logUnsaved: false };
const store = { doc: () => emptyDocument, replace: () => Promise.resolve(saved) };

beforeEach(() => {
  localStorage.clear();
  serverConnect.deleteKey.mockResolvedValue(undefined);
});
afterEach(() => {
  native.on = true;
  vi.resetAllMocks();
  vi.restoreAllMocks();
});

describe('useSync', () => {
  it('has no sync on the web, even with a stored state', () => {
    native.on = false;
    localStorage.setItem(SYNC_KEY, JSON.stringify(state));
    const { result } = renderHook(() => useSync(store));
    expect(result.current.sync).toBeUndefined();
    expect(result.current.status).toBeUndefined();
  });

  it('has no sync when the stored state cannot be read, and says so', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    localStorage.setItem(SYNC_KEY, '{');
    const { result } = renderHook(() => useSync(store));
    expect(result.current.sync).toBeUndefined();
    expect(warn).toHaveBeenCalledWith('The sync state could not be read, so nothing is synced');
  });

  it('starts from the stored state and shows its status', () => {
    localStorage.setItem(SYNC_KEY, JSON.stringify(state));
    const { result } = renderHook(() => useSync(store));
    expect(result.current.sync?.connection()).toEqual(state.connection);
    expect(result.current.status).toEqual({ kind: 'upToDate' });
  });

  it('connect starts a sync from the given state; a second connect is refused', () => {
    const { result } = renderHook(() => useSync(store));
    expect(result.current.status).toBeUndefined();
    act(() => result.current.connect(state));
    expect(result.current.sync?.connection()).toEqual(state.connection);
    expect(() => result.current.connect(state)).toThrow('A server is already connected');
  });

  it('connect replaces a sync whose key was removed on the server', async () => {
    localStorage.setItem(SYNC_KEY, JSON.stringify(state));
    const { result } = renderHook(() => useSync(store));
    await act(() => result.current.sync?.disconnect() ?? Promise.resolve());
    expect(result.current.status?.kind).toBe('disconnected');
    const next = { ...state, connection: { ...state.connection, account: 'another' } };
    act(() => result.current.connect(next));
    expect(result.current.sync?.connection()).toEqual(next.connection);
  });

  it('disconnect deletes the key and leaves no sync and no status', async () => {
    localStorage.setItem(SYNC_KEY, JSON.stringify(state));
    const { result } = renderHook(() => useSync(store));
    await act(() => result.current.disconnect());
    await waitFor(() => expect(result.current.status).toBeUndefined());
    expect(result.current.sync).toBeUndefined();
    expect(serverConnect.deleteKey).toHaveBeenCalled();
    expect(localStorage.getItem(SYNC_KEY)).toBeNull();
  });
});
