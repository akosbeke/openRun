import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useToday } from './useToday';

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-11T23:00:00'));
});
afterEach(() => vi.useRealTimers());

const HOUR_MS = 3_600_000;
const pass = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

describe('useToday', () => {
  it('moves on at every midnight that passes while the app is open', () => {
    const { result } = renderHook(useToday);
    pass(HOUR_MS - 1);
    expect(result.current).toBe('2026-12-11');
    pass(1);
    expect(result.current).toBe('2026-12-12');
    pass(24 * HOUR_MS);
    expect(result.current).toBe('2026-12-13');
  });

  it('moves on when the app becomes visible, as no timer runs while it is away', () => {
    const { result } = renderHook(useToday);
    vi.setSystemTime(new Date('2026-12-14T08:00:00'));
    expect(result.current).toBe('2026-12-11');
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    expect(result.current).toBe('2026-12-14');
    pass(16 * HOUR_MS);
    expect(result.current).toBe('2026-12-15');
  });

  it('is the new day at any render, also when the timer is late', () => {
    const { result, rerender } = renderHook(useToday);
    vi.setSystemTime(new Date('2026-12-14T08:00:00'));
    rerender();
    expect(result.current).toBe('2026-12-14');
  });

  it('leaves no timer behind', () => {
    const { unmount } = renderHook(useToday);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
