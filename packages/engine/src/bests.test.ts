import { describe, expect, it } from 'vitest';
import { summarize } from './activity.js';
import { bestEfforts } from './bests.js';
import type { RunRecord, TrackPoint } from './types.js';

const at = (bests: ReturnType<typeof bestEfforts>, distanceM: number) =>
  bests.find((b) => b.distanceM === distanceM)?.timeS;

// Points every 5 s at the given speeds, each leg covering 1000 m
function legs(speeds: number[]): TrackPoint[] {
  const track: TrackPoint[] = [];
  let t = 0;
  let d = 0;
  for (const v of speeds) {
    for (let i = 0; i < 1000 / v / 5; i++) {
      t += 5;
      d += v * 5;
      track.push({ t, d });
    }
  }
  return track;
}

describe('bestEfforts', () => {
  it('finds the fastest stretch inside a longer run', () => {
    expect(at(bestEfforts(legs([4, 5, 4])), 1000)).toBeCloseTo(200, 6);
  });

  it('interpolates a stretch that starts inside a bucket', () => {
    const track = [
      { t: 100, d: 300 },
      { t: 200, d: 1100 },
      { t: 400, d: 1300 },
    ];
    expect(at(bestEfforts(track), 1000)).toBeCloseTo(166.667, 2);
  });

  it('measures from the start of the run', () => {
    expect(at(bestEfforts([{ t: 200, d: 1000 }]), 1000)).toBeCloseTo(200, 6);
  });

  it('leaves out distances the run does not cover', () => {
    const track = [
      { t: 600, d: 2000 },
      { t: 1470, d: 4900 },
    ];
    expect(bestEfforts(track).map((b) => b.distanceM)).toEqual([1000, 1609.344]);
    expect(bestEfforts([])).toEqual([]);
  });

  it('leaves out a distance covered in no time', () => {
    const track = [
      { t: 50, d: 100 },
      { t: 50, d: 1200 },
      { t: 400, d: 1700 },
    ];
    expect(at(bestEfforts(track), 1000)).toBeUndefined();
    expect(bestEfforts([{ t: 0, d: 1700 }])).toEqual([]);
  });

  it('uses moving time', () => {
    const track = [
      { t: 100, d: 500 },
      { t: 200, d: 1000 },
    ];
    expect(at(bestEfforts(track), 1000)).toBe(200);
    expect(at(bestEfforts(track.map((p) => ({ ...p }))), 1000)).toBe(200);
  });
});

describe('summarize bests', () => {
  const run: RunRecord = {
    id: 'run-1',
    source: { bundleId: 'com.apple.health.test', app: 'Workout' },
    start: '2026-12-13T08:00:00.000Z',
    end: '2026-12-13T08:10:00.000Z',
    date: '2026-12-13',
    location: 'outdoor',
    distanceM: 2000,
    movingS: 400,
    elapsedS: 400,
    track: [
      { t: 200, d: 1000 },
      { t: 400, d: 2000 },
    ],
  };

  it('gives an outdoor run its best efforts', () => {
    expect(summarize(run).bests).toEqual([
      { distanceM: 1000, timeS: 200 },
      { distanceM: 1609.344, timeS: 321.8688 },
    ]);
  });

  it('gives an indoor run no bests', () => {
    expect(summarize({ ...run, location: 'indoor' }).bests).toEqual([]);
  });
});
