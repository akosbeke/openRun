import { MAX_SOURCE_LENGTH } from '@openrun/engine';
import type { NativeActivity } from '@openrun/capacitor-watch';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { localToday } from '../dates';
import { activityOf, activityRecordsOf } from './activityImport';

const native: NativeActivity = {
  workoutId: 'a1',
  start: '2026-11-14T08:00:00.000Z',
  end: '2026-11-14T10:00:00.000Z',
  type: 'hike',
  durationS: 7000,
  distanceM: 9000,
  avgHr: 120,
  maxHr: 150,
  ascentM: 400,
  source: { bundleId: 'com.apple.health.test', name: 'Workout' },
};

afterEach(() => vi.restoreAllMocks());
const warn = () => vi.spyOn(console, 'warn').mockImplementation(() => undefined);

describe('activityOf', () => {
  it('maps a native hike', () => {
    expect(activityOf(native, '2026-11-14')).toEqual({
      id: 'a1',
      source: { bundleId: 'com.apple.health.test', app: expect.any(String) },
      start: native.start,
      end: native.end,
      date: '2026-11-14',
      type: 'hike',
      durationS: 7000,
      distanceM: 9000,
      avgHr: 120,
      maxHr: 150,
      ascentM: 400,
    });
  });

  it('the date is the local date it ended', () => {
    const [record] = activityRecordsOf([native]);
    expect(record?.date).toBe(localToday(new Date(native.end)));
  });

  it('keeps an activity without a heart rate out of range', () => {
    const spy = warn();
    const record = activityOf({ ...native, avgHr: 300 }, '2026-11-14');
    expect(record).toBeDefined();
    expect(record).not.toHaveProperty('avgHr');
    expect(spy).toHaveBeenCalled();
  });

  it('keeps an activity without an ascent out of range', () => {
    const spy = warn();
    const record = activityOf({ ...native, ascentM: 1e9 }, '2026-11-14');
    expect(record).toBeDefined();
    expect(record).not.toHaveProperty('ascentM');
    expect(record?.distanceM).toBe(9000);
    expect(spy).toHaveBeenCalled();
  });

  it("drops an activity whose type the engine doesn't know", () => {
    const spy = warn();
    expect(activityOf({ ...native, type: 'bogus' }, '2026-11-14')).toBeUndefined();
    expect(spy).toHaveBeenCalledWith(expect.stringContaining('activity.type'));
  });

  it('clips a long source name', () => {
    const long = 'x'.repeat(MAX_SOURCE_LENGTH + 50);
    const record = activityOf({ ...native, source: { bundleId: long, name: long } }, '2026-11-14');
    expect(record?.source.bundleId).toHaveLength(MAX_SOURCE_LENGTH);
    expect(record?.source.app.length).toBeLessThanOrEqual(MAX_SOURCE_LENGTH);
  });
});

describe('activityRecordsOf', () => {
  it('leaves out an activity whose end is not a time', () => {
    const spy = warn();
    expect(activityRecordsOf([{ ...native, end: 'later' }])).toEqual([]);
    expect(spy).toHaveBeenCalled();
  });
});
