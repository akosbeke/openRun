import { expect, it } from 'vitest';
import { UNIT_KEY, fromKm, loadUnit, saveUnit, toKm, unitForRegion } from './unit';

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

it('has no unit until one is chosen', () => {
  expect(loadUnit(memoryStorage())).toBeUndefined();
});

it('ignores a stored unit it does not know', () => {
  expect(loadUnit(memoryStorage({ [UNIT_KEY]: 'furlong' }))).toBeUndefined();
});

it.each(['km', 'mi'] as const)('keeps the choice of %s', (unit) => {
  const storage = memoryStorage();
  expect(saveUnit(storage, unit)).toBe(true);
  expect(loadUnit(storage)).toBe(unit);
});

it('says when the choice could not be kept', () => {
  expect(saveUnit({ setItem: () => false }, 'mi')).toBe(false);
});

it.each(['US', 'GB', 'LR', 'MM'])('suggests miles in %s', (region) => {
  expect(unitForRegion(region)).toBe('mi');
});

it('suggests km elsewhere and when the region is unknown', () => {
  expect(unitForRegion('DE')).toBe('km');
  expect(unitForRegion(undefined)).toBe('km');
});

it('stores a typed distance as exact km and shows it back as typed', () => {
  expect(toKm(20, 'mi')).toBe(32.18688);
  expect(toKm(20, 'km')).toBe(20);
  expect(fromKm(toKm(20, 'mi'), 'mi')).toBe(20);
  expect(fromKm(toKm(26.2, 'mi'), 'mi')).toBe(26.2);
  expect(fromKm(7.5, 'km')).toBe(7.5);
});

it('rounds a converted distance to two decimals', () => {
  expect(fromKm(32.18688, 'km')).toBe(32.19);
  expect(fromKm(10, 'mi')).toBe(6.21);
});
