import { describe, expect, it } from 'vitest';
import { HR_ZONE_FOR_EFFORT, hrZones } from './hr.js';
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
    expect(zones?.[1]).toEqual({ min: 114, max: 133 });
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
