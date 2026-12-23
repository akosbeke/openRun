import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { SyncStatus } from '../lib/sync/controller';
import { useServedSession } from './useServedSession';

const pages = vi.hoisted(() => ({ openSignIn: vi.fn(), reloadPage: vi.fn() }));
vi.mock('./pages', () => pages);

const syncNow = vi.fn(() => Promise.resolve());
const upToDate: SyncStatus = { kind: 'upToDate' };
const ended: SyncStatus = { kind: 'disconnected', address: 'https://run.example.com' };
const replaced: SyncStatus = {
  kind: 'choose',
  phone: { runs: 1, training: true },
  server: { runs: 0, training: false },
};
const waitingFor = (count: number): SyncStatus => ({ kind: 'waiting', count, offline: true });

function show(status: SyncStatus, waiting = 0) {
  const at = { status, waiting };
  const sync = { waiting: () => at.waiting, status: () => at.status, syncNow };
  const { result, rerender, unmount } = renderHook(() => useServedSession(sync, at.status));
  return {
    unsent: () => result.current,
    unmount,
    turn(next: SyncStatus, count = 0) {
      Object.assign(at, { status: next, waiting: count });
      rerender();
    },
  };
}

// Whether the browser would ask before the page closes
function asks(): boolean {
  const e = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(e);
  return e.defaultPrevented;
}
const visibility = (state: 'visible' | 'hidden') =>
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

it('goes to the sign-in page when the session ended with nothing waiting', () => {
  const page = show(upToDate);
  expect(pages.openSignIn).not.toHaveBeenCalled();
  page.turn(ended);
  expect(pages.openSignIn).toHaveBeenCalledOnce();
});

it('stays when changes were waiting, and knows how many', () => {
  const page = show(waitingFor(2), 2);
  page.turn(ended);
  expect(page.unsent()).toBe(2);
  expect(pages.openSignIn).not.toHaveBeenCalled();
});

it('loads the page again when the training was replaced elsewhere', () => {
  const page = show(upToDate);
  page.turn(replaced);
  expect(pages.reloadPage).toHaveBeenCalledOnce();
});

it('does not drop waiting changes unseen when the training was replaced elsewhere', () => {
  const page = show(waitingFor(1), 1);
  page.turn(replaced, 1);
  expect(page.unsent()).toBe(1);
  expect(pages.reloadPage).not.toHaveBeenCalled();
});

it('asks before the page closes only while changes wait', () => {
  const page = show(upToDate);
  expect(asks()).toBe(false);
  page.turn(waitingFor(1), 1);
  expect(asks()).toBe(true);
  page.turn(upToDate);
  expect(asks()).toBe(false);
  // Nothing can be saved any more, and the page says so
  page.turn(waitingFor(1), 1);
  page.turn(ended);
  expect(asks()).toBe(false);
});

it('syncs each minute while the page is visible', () => {
  const page = show(upToDate);
  act(() => vi.advanceTimersByTime(59_000));
  expect(syncNow).not.toHaveBeenCalled();
  act(() => vi.advanceTimersByTime(1000));
  expect(syncNow).toHaveBeenCalledOnce();
  visibility('hidden');
  act(() => vi.advanceTimersByTime(180_000));
  expect(syncNow).toHaveBeenCalledOnce();
  visibility('visible');
  act(() => vi.advanceTimersByTime(60_000));
  expect(syncNow).toHaveBeenCalledTimes(2);
  page.unmount();
  act(() => vi.advanceTimersByTime(60_000));
  expect(syncNow).toHaveBeenCalledTimes(2);
});

it.each<SyncStatus>([
  { kind: 'broken', reason: 'invalid' },
  { kind: 'stopped' },
  { kind: 'updateApp' },
  { kind: 'updateServer', count: 1 },
])('leaves $kind to Try again, as each try would say it anew', (status) => {
  show(status, 1);
  act(() => vi.advanceTimersByTime(120_000));
  expect(syncNow).not.toHaveBeenCalled();
});
