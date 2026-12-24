import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  START_TIMES_KEY,
  START_TIMES_REJECTED_KEY,
  loadStartTimes,
  replaceStartTimes,
  saveStartTimes,
} from './startTimeStore';

const memoryStorage = (entries: Record<string, string> = {}) => {
  const data = new Map(Object.entries(entries));
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => {
      data.set(k, v);
      return true;
    },
    removeItem: (k: string) => void data.delete(k),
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

describe('replaceStartTimes', () => {
  const times = { '2026-12-14-run-1': '18:00' };
  const silence = () => vi.spyOn(console, 'warn').mockImplementation(() => undefined);

  it('replaces times it can read, or removes them, and keeps no copy', () => {
    const storage = memoryStorage({ [START_TIMES_KEY]: '{"2026-12-15-run-1":"07:00"}' });
    expect(replaceStartTimes(storage, times)).toBe(true);
    expect(loadStartTimes(storage)).toEqual(times);
    expect(replaceStartTimes(storage, undefined)).toBe(true);
    expect([...storage.data]).toEqual([]);
  });

  it.each([
    ['replaces', times, [[START_TIMES_KEY, JSON.stringify(times)]]],
    ['removes', undefined, []],
  ])('copies times it cannot read aside before it %s them', (_, next, left) => {
    silence();
    const storage = memoryStorage({ [START_TIMES_KEY]: 'nope secret' });
    expect(replaceStartTimes(storage, next)).toBe(true);
    expect(new Map(storage.data)).toEqual(
      new Map([[START_TIMES_REJECTED_KEY, 'nope secret'], ...(left as [string, string][])]),
    );
  });

  it.each([times, undefined])('leaves them alone when the copy fails: %j', (next) => {
    const warn = silence();
    const storage = memoryStorage({ [START_TIMES_KEY]: 'nope secret' });
    const full = {
      ...storage,
      setItem: (k: string, v: string) => k !== START_TIMES_REJECTED_KEY && storage.setItem(k, v),
    };
    expect(replaceStartTimes(full, next)).toBe(false);
    expect([...storage.data]).toEqual([[START_TIMES_KEY, 'nope secret']]);
    expect(JSON.stringify(warn.mock.calls)).not.toContain('secret');
  });
});
