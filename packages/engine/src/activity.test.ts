import { describe, expect, it } from 'vitest';
import { checkRunRecord, hrSummary, kmSplits, timeInZones } from './activity.js';
import { InvalidRequestError } from './errors.js';
import type { RunRecord, TrackPoint } from './types.js';

const record: RunRecord = {
  id: 'run-1',
  source: 'appleWatch',
  start: '2026-12-13T08:00:00.000Z',
  end: '2026-12-13T08:31:00.000Z',
  date: '2026-12-13',
  location: 'outdoor',
  distanceM: 5000,
  movingS: 1800,
  elapsedS: 1860,
  effort: 6,
  steps: [{ durationS: 1800, distanceM: 5000 }],
  planned: {
    sessionName: 'Tempo',
    where: 'outdoors',
    reps: [{ band: { minKph: 10, maxKph: 12 }, kph: 11 }],
  },
  track: [
    { t: 0, d: 0, hr: 120 },
    { t: 5, d: 15, hr: 130 },
    { t: 10, d: 30 },
  ],
};

const field = (fn: () => unknown): string | undefined => {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(InvalidRequestError);
    return (e as InvalidRequestError).field;
  }
  return undefined;
};
const check = (patch: Record<string, unknown>) => () => checkRunRecord({ ...record, ...patch });

describe('checkRunRecord', () => {
  it('accepts a complete record and returns an equal object', () => {
    expect(checkRunRecord(record)).toEqual(record);
  });

  it('rejects an unknown field', () => {
    expect(field(check({ extra: 1 }))).toBe('run.extra');
  });

  it('rejects a track whose time or distance goes backwards', () => {
    const back = (b: object) => [{ t: 0, d: 0 }, { t: 5, d: 10 }, b];
    expect(field(check({ track: back({ t: 3, d: 20 }) }))).toBe('run.track[2].t');
    expect(field(check({ track: back({ t: 8, d: 5 }) }))).toBe('run.track[2].d');
    expect(
      field(
        check({
          track: [
            { t: 5, d: 10 },
            { t: 4, d: 12 },
          ],
        }),
      ),
    ).toBe('run.track[1].t');
    expect(
      field(
        check({
          track: [
            { t: 5, d: 10 },
            { t: 6, d: 9 },
          ],
        }),
      ),
    ).toBe('run.track[1].d');
  });

  it('rejects heart rate outside 25-250 bpm', () => {
    expect(field(check({ track: [{ t: 0, d: 0, hr: 24 }] }))).toBe('run.track[0].hr');
    expect(field(check({ track: [{ t: 0, d: 0, hr: 251 }] }))).toBe('run.track[0].hr');
  });

  it('rejects moving time longer than elapsed time', () => {
    expect(field(check({ movingS: 1861 }))).toBe('run.movingS');
  });

  it('rejects an end before the start', () => {
    expect(field(check({ end: '2026-12-13T07:59:00.000Z' }))).toBe('run.end');
  });

  it('rejects more than 20000 track points', () => {
    const track = Array.from({ length: 20_001 }, (_, i) => ({ t: i, d: i }));
    expect(field(check({ track }))).toBe('run.track');
  });

  it('rejects an empty or over-100-character id', () => {
    expect(field(check({ id: '' }))).toBe('run.id');
    expect(field(check({ id: 'x'.repeat(101) }))).toBe('run.id');
  });
});

// Points every 5 s at a constant pace, optionally with a constant heart rate.
function steady(km: number, paceS: number, hr?: number, from?: TrackPoint): TrackPoint[] {
  const t0 = from?.t ?? 0;
  const d0 = from?.d ?? 0;
  const total = km * paceS;
  const points: TrackPoint[] = from ? [] : [{ t: 0, d: 0, ...(hr !== undefined && { hr }) }];
  for (let s = 5; s <= total; s += 5) {
    points.push({ t: t0 + s, d: d0 + (s / paceS) * 1000, ...(hr !== undefined && { hr }) });
  }
  return points;
}

describe('kmSplits', () => {
  it('splits a steady 2.5 km run into two full km and a 500 m remainder', () => {
    expect(kmSplits(steady(2.5, 300))).toEqual([
      { km: 1, distanceM: 1000, movingS: 300, paceS: 300 },
      { km: 2, distanceM: 1000, movingS: 300, paceS: 300, deltaS: 0 },
      { km: 3, distanceM: 500, movingS: 150, paceS: 300, deltaS: 0 },
    ]);
  });

  it('marks a faster km with a positive delta', () => {
    const first = steady(1, 360);
    const track = [...first, ...steady(1, 315, undefined, first[first.length - 1])];
    const splits = kmSplits(track);
    expect(splits[0]?.paceS).toBe(360);
    expect(splits[1]?.paceS).toBe(315);
    expect(splits[1]?.deltaS).toBe(45);
  });

  it('interpolates the time at each km boundary', () => {
    const splits = kmSplits([
      { t: 0, d: 0 },
      { t: 200, d: 800 },
      { t: 400, d: 1200 },
      { t: 700, d: 2000 },
    ]);
    // 1000 m is reached at t = 200 + 200 * (200 / 400) = 300
    expect(splits.map((s) => s.movingS)).toEqual([300, 400]);
  });

  it('leaves out a remainder under 10 m', () => {
    const splits = kmSplits([
      { t: 0, d: 0 },
      { t: 300, d: 1000 },
      { t: 303, d: 1009 },
    ]);
    expect(splits).toHaveLength(1);
  });

  it('averages the heart rate within each km', () => {
    const track = [
      { t: 0, d: 0, hr: 100 },
      { t: 150, d: 500, hr: 140 },
      { t: 300, d: 1000, hr: 150 },
      { t: 450, d: 1500, hr: 160 },
      { t: 600, d: 2000, hr: 171 },
    ];
    expect(kmSplits(track).map((s) => s.avgHr)).toEqual([130, 166]);
  });

  it('omits avgHr when a km has no heart rate', () => {
    const [split] = kmSplits(steady(1, 300));
    expect(split).toBeDefined();
    expect(split).not.toHaveProperty('avgHr');
  });

  it('returns no splits for an empty track', () => {
    expect(kmSplits([])).toEqual([]);
  });
});

describe('hrSummary', () => {
  it('returns undefined without heart rate', () => {
    expect(hrSummary(steady(1, 300))).toBeUndefined();
    expect(hrSummary([])).toBeUndefined();
  });

  it('rounds the average and takes the max', () => {
    const track = [140, 150, 165].map((hr, i) => ({ t: i * 5, d: i * 10, hr }));
    expect(hrSummary(track)).toEqual({ avg: 152, max: 165 });
  });
});

describe('timeInZones', () => {
  const limits = [129, 160, 176, 192] as const;

  it('assigns each interval to the zone of its later point', () => {
    const track = [120, 150, 170, 195].map((hr, i) => ({ t: i * 5, d: i * 10, hr }));
    expect(timeInZones(track, limits)).toEqual([0, 5, 5, 0, 5]);
  });

  it('counts nothing for intervals without heart rate', () => {
    expect(timeInZones(steady(1, 300), limits)).toEqual([0, 0, 0, 0, 0]);
    expect(timeInZones([], limits)).toEqual([0, 0, 0, 0, 0]);
  });

  it('keeps a heart rate equal to an upper limit in the lower zone', () => {
    const track = [
      { t: 0, d: 0, hr: 129 },
      { t: 5, d: 10, hr: 129 },
    ];
    expect(timeInZones(track, limits)).toEqual([5, 0, 0, 0, 0]);
  });
});
