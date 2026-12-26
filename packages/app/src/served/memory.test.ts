import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { TrackStore } from '../lib/trackStore';

const { memoryValues } = await import('./memory');

const tracks: TrackStore = {
  read: vi.fn(async () => '[1]'),
  write: vi.fn(async () => undefined),
  remove: vi.fn(async () => undefined),
  list: async () => ['r1'],
};

// The module holds where values are kept, so each test gets a fresh one
async function inMemory() {
  vi.resetModules();
  const storage = await import('../lib/storage');
  storage.keepInstead(memoryValues(), tracks);
  return storage;
}

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

it('keeps training out of the browser, and only the theme and the language in it', async () => {
  const { readWriteStorage, storedKeys } = await inMemory();
  expect(readWriteStorage.setItem('plansays.plan', '{}')).toBe(true);
  readWriteStorage.setItem('plansays.theme', 'dark');
  readWriteStorage.setItem('plansays.language', 'hu');

  expect(readWriteStorage.getItem('plansays.plan')).toBe('{}');
  expect(readWriteStorage.getItem('plansays.theme')).toBe('dark');
  expect({ ...localStorage }).toEqual({ 'plansays.theme': 'dark', 'plansays.language': 'hu' });
  expect(storedKeys()).toEqual(['plansays.plan']);

  readWriteStorage.removeItem('plansays.theme');
  readWriteStorage.removeItem('plansays.language');
  readWriteStorage.removeItem('plansays.plan');
  expect(readWriteStorage.getItem('plansays.plan')).toBeNull();
  expect(localStorage.length).toBe(0);
});

it('shows nothing that the browser holds under another key', async () => {
  localStorage.setItem('plansays.plan', 'of another app at this address');
  const { readStorage } = await inMemory();
  expect(readStorage.getItem('plansays.plan')).toBeNull();
});

it('replaces values as a whole in memory too', async () => {
  const { holdStorage, readWriteStorage } = await inMemory();
  readWriteStorage.setItem('plansays.hr', 'old');
  const hold = holdStorage();
  await hold.commit({ set: new Map([['plansays.plan', '{}']]), remove: ['plansays.hr'] });
  hold.release();
  expect(readWriteStorage.getItem('plansays.plan')).toBe('{}');
  expect(readWriteStorage.getItem('plansays.hr')).toBeNull();
  expect(localStorage.length).toBe(0);
});

it('reads and writes tracks where it is told', async () => {
  const { trackStore } = await inMemory();
  expect(await trackStore().read('r1')).toBe('[1]');
  await trackStore().write('r2', '[2]');
  expect(tracks.write).toHaveBeenCalledWith('r2', '[2]');
  expect(localStorage.length).toBe(0);
});
