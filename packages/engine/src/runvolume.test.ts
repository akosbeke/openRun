import { describe, expect, it } from 'vitest';
import { periodVolume, shiftPeriod } from './runvolume.js';
import type { VolumeRun } from './runvolume.js';

const run = (date: string, distanceM: number, movingS = distanceM / 3): VolumeRun => ({
  date,
  distanceM,
  movingS,
});

describe('periodVolume', () => {
  it("sums a week's runs into Monday-to-Sunday days", () => {
    const runs = [
      run('2026-12-07', 13000, 3900),
      run('2026-12-09', 8000),
      run('2026-12-10', 8340),
      run('2026-12-13', 5000),
      run('2026-12-14', 9999),
    ];
    const v = periodVolume(runs, 'week', '2026-12-10', '2026-12-15');
    expect(v.start).toBe('2026-12-07');
    expect(v.end).toBe('2026-12-13');
    expect(v.runs).toBe(4);
    expect(v.distanceM).toBe(34340);
    expect(v.buckets.map((b) => b.distanceM)).toEqual([13000, 0, 8000, 8340, 0, 0, 5000]);
  });

  it('splits a month into Monday weeks clipped to the month', () => {
    const v = periodVolume([], 'month', '2026-12-10', '2026-12-15');
    expect(v.buckets.map((b) => b.start)).toEqual([
      '2026-12-01',
      '2026-12-07',
      '2026-12-14',
      '2026-12-21',
      '2026-12-28',
    ]);
    expect(v.buckets[0]?.end).toBe('2026-12-06');
    expect(v.buckets.at(-1)?.end).toBe('2026-12-31');
    expect(v.start).toBe('2026-12-01');
    expect(v.end).toBe('2026-12-31');
  });

  it('starts a month on its first Monday without an empty bucket', () => {
    const v = periodVolume([], 'month', '2027-02-10', '2027-03-01');
    expect(v.buckets.map((b) => b.start)).toEqual([
      '2027-02-01',
      '2027-02-08',
      '2027-02-15',
      '2027-02-22',
    ]);
  });

  it('marks buckets after today as future', () => {
    const v = periodVolume([], 'month', '2026-12-10', '2026-12-15');
    expect(v.buckets.map((b) => b.future)).toEqual([false, false, false, true, true]);
  });

  it('buckets a year by month', () => {
    const v = periodVolume([run('2026-02-28', 5000)], 'year', '2026-06-01', '2026-12-15');
    expect(v.buckets).toHaveLength(12);
    expect(v.buckets.map((b) => b.start.slice(5))).toEqual(
      Array.from({ length: 12 }, (_, i) => `${String(i + 1).padStart(2, '0')}-01`),
    );
    expect(v.buckets[1]?.distanceM).toBe(5000);
    expect(v.buckets[1]?.end).toBe('2026-02-28');
    expect(v.buckets[0]?.distanceM).toBe(0);
  });

  it('buckets all time by year from the first run', () => {
    const runs = [run('2024-05-01', 10000), run('2026-03-01', 5000)];
    const v = periodVolume(runs, 'all', '2026-12-15', '2026-12-15');
    expect(v.buckets.map((b) => [b.start.slice(0, 4), b.distanceM])).toEqual([
      ['2024', 10000],
      ['2025', 0],
      ['2026', 5000],
    ]);
    expect(v.start).toBe('2024-05-01');
    expect(v.end).toBe('2026-12-15');
    expect(v.runs).toBe(2);
  });

  it('shows one bucket for this year when there are no runs', () => {
    const v = periodVolume([], 'all', '2026-12-15', '2026-12-15');
    expect(v.buckets).toHaveLength(1);
    expect(v.buckets[0]?.start).toBe('2026-01-01');
    expect(v.runs).toBe(0);
    expect(v.start).toBe('2026-12-15');
  });

  it('ends all time on the last run when it is after today', () => {
    const v = periodVolume(
      [run('2026-05-02', 4000), run('2027-01-02', 5000)],
      'all',
      '2026-12-15',
      '2026-12-15',
    );
    expect(v.end).toBe('2027-01-02');
    expect(v.buckets.map((b) => b.future)).toEqual([false, true]);
  });

  it('keeps a run on Sunday night in its week', () => {
    const runs = [run('2026-12-13', 5000)];
    expect(periodVolume(runs, 'week', '2026-12-07', '2026-12-15').distanceM).toBe(5000);
    expect(periodVolume(runs, 'week', '2026-12-14', '2026-12-15').distanceM).toBe(0);
  });

  it('spans a week across the year end', () => {
    const v = periodVolume([], 'week', '2026-12-30', '2026-12-31');
    expect(v.start).toBe('2026-12-28');
    expect(v.end).toBe('2027-01-03');
  });
});

describe('shiftPeriod', () => {
  it('steps between periods across the year end', () => {
    expect(shiftPeriod('month', '2027-01-15', -1)).toBe('2026-12-01');
    expect(shiftPeriod('month', '2026-12-15', 1)).toBe('2027-01-01');
    expect(shiftPeriod('week', '2026-12-29', 1)).toBe('2027-01-04');
    expect(shiftPeriod('year', '2026-06-01', -1)).toBe('2025-01-01');
  });
});
