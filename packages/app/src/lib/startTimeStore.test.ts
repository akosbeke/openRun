import { afterEach, expect, it, vi } from 'vitest';
import { START_TIMES_KEY, loadStartTimes, saveStartTimes } from './startTimeStore';

const memoryStorage = (entries: Record<string, string> = {}) => {
  const data = new Map(Object.entries(entries));
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => {
      data.set(k, v);
      return true;
    },
  };
};

afterEach(() => vi.restoreAllMocks());

it('has no start times when nothing is stored', () => {
  expect(loadStartTimes(memoryStorage())).toBeUndefined();
});

it('has no start times when the stored ones are empty', () => {
  expect(loadStartTimes(memoryStorage({ [START_TIMES_KEY]: '{}' }))).toBeUndefined();
});

it('saves and loads start times', () => {
  const storage = memoryStorage();
  const times = { '2026-12-14-run-1': '18:00', '2026-12-16-strength-1': '06:30' };
  expect(saveStartTimes(storage, times)).toBe(true);
  expect(loadStartTimes(storage)).toEqual(times);
});

it.each([
  'nope secret',
  'null',
  '[]',
  '{"secret":"18:00"}',
  '{"2026-02-30-run-1":"18:00"}',
  '{"2026-12-14-run-1":"18:00","2026-12-15-run-1":"secret"}',
])('ignores a value it cannot read, with a warning that does not quote it: %s', (text) => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  expect(loadStartTimes(memoryStorage({ [START_TIMES_KEY]: text }))).toBe('unreadable');
  expect(warn).toHaveBeenCalledOnce();
  expect(JSON.stringify(warn.mock.calls)).not.toContain('secret');
});
