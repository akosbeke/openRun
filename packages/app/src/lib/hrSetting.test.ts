import type { IsoDate } from '@plansays/engine';
import { afterEach, expect, it, vi } from 'vitest';
import { HR_KEY, loadHrSetting, saveHrSetting } from './hrSetting';

const TODAY = '2026-12-13' as IsoDate;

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

it('loadHrSetting returns an empty setting when nothing is stored', () => {
  expect(loadHrSetting(memoryStorage(), TODAY)).toEqual({});
});

it('loadHrSetting returns an empty setting for an invalid value, with a warning', () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  expect(loadHrSetting(memoryStorage({ [HR_KEY]: '{"maxHr":5}' }), TODAY)).toEqual({});
  expect(warn).toHaveBeenCalled();
  expect(loadHrSetting(memoryStorage({ [HR_KEY]: 'nope' }), TODAY)).toEqual({});
});

it('saves and loads a setting', () => {
  const storage = memoryStorage();
  const setting = { birthDate: '1990-05-01' as IsoDate, maxHr: 190 };
  expect(saveHrSetting(storage, setting)).toBe(true);
  expect(loadHrSetting(storage, TODAY)).toEqual(setting);
});
