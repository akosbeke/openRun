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
      { t: 200, d: 800 },
      { t: 400, d: 1500 },
    ];
    // From 100 s to where 1300 m falls inside the last bucket
    expect(at(bestEfforts(track), 1000)).toBeCloseTo(242.857, 2);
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

describe('bestEfforts with GPS glitches', () => {
  // Steady 3.2 m/s (a 26:00 5K) for 6 km, every 5 s
  const steady = () => legs([3.2, 3.2, 3.2, 3.2, 3.2, 3.2]);
  const shift = (track: TrackPoint[], from: number, metres: number) =>
    track.map((p, i) => (i < from ? p : { ...p, d: p.d + metres }));

  it('does not let a jump in the track flatter a best', () => {
    const jumped = shift(steady(), 200, 770);
    expect(at(bestEfforts(jumped), 5000)).toBeCloseTo(1562.5, 0);
    expect(at(bestEfforts(jumped), 1000)).toBeCloseTo(312.5, 0);
  });

  it('does not let a jump spread over 90 s flatter a best', () => {
    // 770 m extra spread evenly over the 18 buckets after 600 s
    const spread = steady().map((p) => ({
      ...p,
      d: p.d + 770 * Math.min(1, Math.max(0, (p.t - 600) / 90)),
    }));
    expect(at(bestEfforts(spread), 5000)).toBeCloseTo(1562.5, 0);
    expect(at(bestEfforts(spread), 1609.344)).toBeCloseTo(1609.344 / 3.2, 0);
  });

  it('keeps short fast reps between standing recoveries', () => {
    const track: TrackPoint[] = [];
    let t = 0;
    let d = 0;
    const run = (v: number, seconds: number) => {
      for (let s = 0; s < seconds; s += 5) track.push({ t: (t += 5), d: (d += v * 5) });
    };
    run(3, 300);
    for (let rep = 0; rep < 4; rep++) {
      run(6.5, 30);
      run(0, 30);
    }
    run(3, 300);
    // Ends with the last rep: 220 m of the first easy stretch, then the four reps and three rests
    expect(at(bestEfforts(track), 1000)).toBeCloseTo((1000 - 4 * 195) / 3 + 4 * 30 + 3 * 30, 0);
  });

  it('does not count distance held over a pause as running', () => {
    const track = steady();
    // A pause ends 1 s into a bucket that holds 40 m drifted while standing
    const paused = [
      ...track.slice(0, 100),
      { t: (track[99] as TrackPoint).t + 1, d: (track[99] as TrackPoint).d + 40 },
      ...shift(track.slice(100), 0, 40).map((p) => ({ ...p, t: p.t + 1 })),
    ];
    expect(at(bestEfforts(paused), 1000)).toBeCloseTo(312.5, 0);
  });

  it('keeps a real stride inside an easy run', () => {
    const track: TrackPoint[] = [];
    let t = 0;
    let d = 0;
    const run = (v: number, seconds: number) => {
      for (let s = 0; s < seconds; s += 5) track.push({ t: (t += 5), d: (d += v * 5) });
    };
    run(2.8, 600);
    run(7, 20);
    run(2.8, 600);
    // 140 m in 20 s, the other 860 m at 2.8 m/s
    expect(at(bestEfforts(track), 1000)).toBeCloseTo(20 + 860 / 2.8, 0);
  });

  it('keeps fast reps between standing recoveries', () => {
    const track: TrackPoint[] = [];
    let t = 0;
    let d = 0;
    for (let rep = 0; rep < 5; rep++) {
      for (let s = 0; s < 90; s += 5) track.push({ t: (t += 5), d });
      for (let s = 0; s < 170; s += 5) track.push({ t: (t += 5), d: (d += 6 * 5) });
    }
    expect(at(bestEfforts(track), 1000)).toBeCloseTo(1000 / 6, 0);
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
