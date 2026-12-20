import { describe, expect, it } from 'vitest';
import {
  HR_ZONE_FOR_EFFORT,
  checkHrSetting,
  checkHrShape,
  hrZones,
  resolveZones,
  setBirthDate,
  setMaxHr,
  setRestHr,
  setZoneLimits,
} from './hr.js';
import { InvalidRequestError } from './errors.js';
import type { HrZones, Runner } from './types.js';

const base: Runner = {
  level: 3,
  runsPerWeek: 4,
  availableDays: ['mon', 'wed', 'fri', 'sun'],
  longRunDay: 'sun',
  injuryHistory: false,
};

describe('hrZones', () => {
  it('derives zones from max heart rate', () => {
    const zones = hrZones({ ...base, maxHr: 190 });
    expect(zones?.[1]).toEqual({ min: 124, max: 154 });
  });

  it('estimates max heart rate as 220 minus age', () => {
    expect(hrZones({ ...base, age: 40 })).toEqual(hrZones({ ...base, maxHr: 180 }));
  });

  it('derives zones from lactate threshold heart rate', () => {
    const zones = hrZones({ ...base, lthr: 170 });
    expect(zones?.[3]).toEqual({ min: 162, max: 170 });
    expect(zones?.[4]).toEqual({ min: 170, max: 187 });
  });

  it('returns explicit zones unchanged', () => {
    const explicit: HrZones = [
      { min: 100, max: 120 },
      { min: 120, max: 135 },
      { min: 135, max: 150 },
      { min: 150, max: 165 },
      { min: 165, max: 180 },
    ];
    expect(hrZones({ ...base, hrZones: explicit, lthr: 170, maxHr: 190 })).toBe(explicit);
  });

  it('prefers lthr over max heart rate and age', () => {
    expect(hrZones({ ...base, lthr: 170, maxHr: 190, age: 30 })).toEqual(
      hrZones({ ...base, lthr: 170 }),
    );
  });

  it('prefers max heart rate over age', () => {
    expect(hrZones({ ...base, maxHr: 190, age: 30 })).toEqual(hrZones({ ...base, maxHr: 190 }));
  });

  it('returns undefined without a source', () => {
    expect(hrZones(base)).toBeUndefined();
  });

  it.each([
    ['lthr', { lthr: 170 }],
    ['maxHr', { maxHr: 190 }],
    ['age', { age: 40 }],
  ])('gives contiguous increasing zones from %s', (_name, source) => {
    const zones = hrZones({ ...base, ...source });
    expect(zones).toBeDefined();
    zones?.forEach((zone, n) => {
      expect(zone.min).toBeLessThan(zone.max);
      if (n > 0) expect(zone.min).toBe(zones[n - 1]?.max);
    });
  });

  it.each([
    ['maxHr', { maxHr: 0 }, 'runner.maxHr'],
    ['lthr', { lthr: -5 }, 'runner.lthr'],
    ['age', { age: Number.NaN }, 'runner.age'],
  ])('rejects a non-positive %s', (_name, source, field) => {
    const call = () => hrZones({ ...base, ...source });
    expect(call).toThrow(InvalidRequestError);
    expect(call).toThrow(field);
  });
});

describe('HR_ZONE_FOR_EFFORT', () => {
  it('maps each effort to the zone of the same number', () => {
    expect(HR_ZONE_FOR_EFFORT).toEqual({ 1: 1, 2: 2, 3: 3, 4: 4, 5: 5 });
  });
});

const today = '2026-12-13';

describe('resolveZones', () => {
  it('limits from a max of 198 are 129, 160, 176, 192', () => {
    expect(resolveZones({ maxHr: 198 }, undefined, today)).toEqual({
      maxHr: 198,
      maxHrFrom: 'set',
      limits: [129, 160, 176, 192],
      limitsFrom: 'max',
    });
  });

  it('max HR comes from age when none is set', () => {
    expect(resolveZones({}, '1990-06-15', today)).toMatchObject({ maxHr: 184, maxHrFrom: 'age' });
  });

  it('age counts whole years on the day', () => {
    expect(resolveZones({}, '1990-12-14', today)?.maxHr).toBe(185);
    expect(resolveZones({}, '1990-12-13', today)?.maxHr).toBe(184);
  });

  it('a typed birth date wins over Health', () => {
    expect(resolveZones({ birthDate: '2000-01-01' }, '1990-06-15', today)?.maxHr).toBe(194);
  });

  it('a set max wins over age', () => {
    expect(resolveZones({ maxHr: 190, birthDate: '2000-01-01' }, undefined, today)).toMatchObject({
      maxHr: 190,
      maxHrFrom: 'set',
    });
  });

  it('edited limits are used as they are', () => {
    expect(resolveZones({ maxHr: 190, limits: [120, 150, 170, 180] }, undefined, today)).toEqual({
      maxHr: 190,
      maxHrFrom: 'set',
      limits: [120, 150, 170, 180],
      limitsFrom: 'set',
    });
  });

  it('returns undefined with no max and no birth date', () => {
    expect(resolveZones({}, undefined, today)).toBeUndefined();
  });
});

describe('setting edits', () => {
  it('setMaxHr drops edited limits', () => {
    expect(setMaxHr({ maxHr: 190, limits: [120, 150, 170, 180] }, 195)).toEqual({ maxHr: 195 });
  });

  it('setMaxHr clears the max with undefined', () => {
    expect(setMaxHr({ maxHr: 190, birthDate: '1990-01-01' }, undefined)).toEqual({
      birthDate: '1990-01-01',
    });
  });

  it('setMaxHr keeps the resting HR', () => {
    expect(setMaxHr({ maxHr: 190, restHr: 52 }, 195)).toEqual({ maxHr: 195, restHr: 52 });
  });

  it('setRestHr stores a resting HR and keeps the rest', () => {
    expect(setRestHr({ maxHr: 190, limits: [120, 150, 170, 180] }, 52)).toEqual({
      maxHr: 190,
      limits: [120, 150, 170, 180],
      restHr: 52,
    });
  });

  it('setRestHr clears it with undefined', () => {
    expect(setRestHr({ maxHr: 190, restHr: 52 }, undefined)).toEqual({ maxHr: 190 });
  });

  it('setZoneLimits stores and clears limits', () => {
    const set = setZoneLimits({ maxHr: 190 }, [120, 150, 170, 180]);
    expect(set.limits).toEqual([120, 150, 170, 180]);
    expect(setZoneLimits(set, undefined)).toEqual({ maxHr: 190 });
  });

  it('setZoneLimits keeps the resting heart rate', () => {
    expect(setZoneLimits({ maxHr: 190, restHr: 52 }, [120, 150, 170, 180])).toEqual({
      maxHr: 190,
      restHr: 52,
      limits: [120, 150, 170, 180],
    });
  });

  it('setBirthDate keeps the resting heart rate', () => {
    expect(setBirthDate({ maxHr: 190, restHr: 52 }, '1985-01-01', today).restHr).toBe(52);
  });

  it('setBirthDate drops edited limits when the max comes from age', () => {
    const limits = [120, 150, 170, 180] as const;
    expect(setBirthDate({ birthDate: '1990-06-15', limits }, '1985-01-01', today)).toEqual({
      birthDate: '1985-01-01',
    });
  });

  it('setBirthDate keeps edited limits when the max is set', () => {
    const limits = [120, 150, 170, 180] as const;
    expect(setBirthDate({ maxHr: 190, limits }, '1985-01-01', today)).toEqual({
      maxHr: 190,
      birthDate: '1985-01-01',
      limits,
    });
  });

  it('setBirthDate checks the age', () => {
    expect(setBirthDate({}, '1990-06-15', today)).toEqual({ birthDate: '1990-06-15' });
    expect(() => setBirthDate({}, '2026-01-01', today)).toThrow(InvalidRequestError);
  });
});

describe('checkHrShape', () => {
  it('takes a birth date at any age, the day it is read not being known', () => {
    const s = { birthDate: '1900-01-01', restHr: 48 };
    expect(checkHrShape(s)).toEqual(s);
    expect(checkHrShape({ birthDate: '2030-01-01' })).toEqual({ birthDate: '2030-01-01' });
  });

  it('rejects a birth date that is not a calendar day', () => {
    expect(() => checkHrShape({ birthDate: '1990-02-30' })).toThrow(InvalidRequestError);
    expect(() => checkHrShape({ birthDate: 19900101 })).toThrow(InvalidRequestError);
  });

  it('rejects what checkHrSetting rejects apart from the age', () => {
    expect(() => checkHrShape({ restHr: 20 })).toThrow(InvalidRequestError);
    expect(() => checkHrShape({ other: 1 })).toThrow(InvalidRequestError);
    expect(() => checkHrShape(null)).toThrow(InvalidRequestError);
  });
});

describe('checkHrSetting', () => {
  const fieldOf = (v: unknown): string | undefined => {
    try {
      checkHrSetting(v, today);
    } catch (e) {
      return e instanceof InvalidRequestError ? e.field : 'other';
    }
    return undefined;
  };

  it('reads a resting HR', () => {
    expect(checkHrSetting({ restHr: 48 }, today)).toEqual({ restHr: 48 });
  });

  it.each([20, 110, 52.5, '52'])('rejects a resting HR of %s', (restHr) => {
    expect(fieldOf({ restHr })).toBe('hr.restHr');
  });

  it('accepts a full setting', () => {
    const s = { birthDate: '1990-06-15', maxHr: 190, limits: [120, 150, 170, 180] };
    expect(checkHrSetting(s, today)).toEqual(s);
  });

  it('rejects limits that do not increase', () => {
    expect(fieldOf({ limits: [120, 150, 150, 180] })).toBe('hr.limits');
  });

  it('rejects limits that are not four numbers', () => {
    expect(fieldOf({ limits: [120, 150, 170] })).toBe('hr.limits');
  });

  it('names the first limit that is not a whole number from 60 to 230', () => {
    expect(fieldOf({ limits: [120, 150.5, 170, 180] })).toBe('hr.limits[1]');
    expect(fieldOf({ limits: [59, 150, 170, 180] })).toBe('hr.limits[0]');
    expect(fieldOf({ limits: [120, 150, 170, 231] })).toBe('hr.limits[3]');
    expect(fieldOf({ limits: [120, 150, 170, 230] })).toBeUndefined();
  });

  it('rejects a last limit at or above a set max on the setting', () => {
    expect(fieldOf({ maxHr: 180, limits: [120, 150, 170, 180] })).toBe('hr');
  });

  it('rejects a max outside 100-230', () => {
    expect(fieldOf({ maxHr: 99 })).toBe('hr.maxHr');
    expect(fieldOf({ maxHr: 231 })).toBe('hr.maxHr');
  });

  it('rejects a birth date giving an age outside 10-100', () => {
    expect(fieldOf({ birthDate: '2020-01-01' })).toBe('hr.birthDate');
    expect(fieldOf({ birthDate: '1900-01-01' })).toBe('hr.birthDate');
  });

  it('rejects an unknown field', () => {
    expect(fieldOf({ maxHR: 190 })).toBe('hr.maxHR');
  });

  it('rejects a non-object', () => {
    expect(fieldOf(null)).toBe('hr');
  });
});
