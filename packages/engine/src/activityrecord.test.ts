import { describe, expect, it } from 'vitest';
import { ACTIVITY_TYPES, checkActivityRecord } from './activityrecord.js';
import { InvalidRequestError } from './errors.js';
import { MAX_ACTIVITY_S } from './tables.js';
import type { ActivityRecord } from './types.js';

const hike: ActivityRecord = {
  id: 'act-1',
  source: { bundleId: 'com.apple.health', app: 'Workout' },
  start: '2026-12-13T08:00:00.000Z',
  end: '2026-12-13T11:00:00.000Z',
  date: '2026-12-13',
  type: 'hike',
  durationS: 10800,
  distanceM: 12000,
  avgHr: 118,
  maxHr: 151,
  ascentM: 640,
};

function rejectedField(v: unknown): string {
  try {
    checkActivityRecord(v);
  } catch (e) {
    if (e instanceof InvalidRequestError) return e.field;
    throw e;
  }
  throw new Error('expected the activity to be rejected');
}

describe('checkActivityRecord', () => {
  it('accepts a full activity and returns it equal', () => {
    expect(checkActivityRecord(hike)).toEqual(hike);
  });

  it('accepts an activity with only the core fields', () => {
    const optional = ['distanceM', 'avgHr', 'maxHr', 'ascentM'];
    const core = Object.fromEntries(Object.entries(hike).filter(([k]) => !optional.includes(k)));
    const checked = checkActivityRecord(core);
    expect(checked).toEqual(core);
    for (const key of optional) expect(checked).not.toHaveProperty(key);
  });

  it('rejects an unknown type', () => {
    expect(rejectedField({ ...hike, type: 'curling' })).toBe('activity.type');
  });

  it('rejects an end before the start', () => {
    expect(rejectedField({ ...hike, end: '2026-12-13T07:00:00.000Z' })).toBe('activity.end');
  });

  it.each([-1, NaN, MAX_ACTIVITY_S + 1])('rejects a duration of %s', (durationS) => {
    expect(rejectedField({ ...hike, durationS })).toBe('activity.durationS');
  });

  it('rejects a heart rate outside the sample range', () => {
    expect(rejectedField({ ...hike, avgHr: 20 })).toBe('activity.avgHr');
    expect(rejectedField({ ...hike, maxHr: 260 })).toBe('activity.maxHr');
  });

  it('rejects a max heart rate below the average', () => {
    expect(rejectedField({ ...hike, avgHr: 150, maxHr: 140 })).toBe('activity.maxHr');
  });

  it('rejects unknown fields', () => {
    expect(rejectedField({ ...hike, extra: 1 })).toBe('activity.extra');
  });
});

describe('ACTIVITY_TYPES', () => {
  it('lists every type once', () => {
    expect(ACTIVITY_TYPES).toHaveLength(20);
    expect(new Set(ACTIVITY_TYPES).size).toBe(ACTIVITY_TYPES.length);
  });
});
