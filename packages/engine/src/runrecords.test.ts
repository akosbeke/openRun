import { describe, expect, it } from 'vitest';
import { RECORD_DISTANCES_M, RECORD_FLOOR_S } from './tables.js';
import { personalRecords, runBestEfforts } from './runrecords.js';
import type { RecordRun } from './runrecords.js';

const run = (id: string, over: Partial<RecordRun> = {}): RecordRun => ({
  id,
  date: '2026-12-01',
  location: 'outdoor',
  distanceM: 5000,
  movingS: 1700,
  hasTrack: true,
  bests: [],
  ...over,
});
const at5k = (timeS: number) => [{ distanceM: 5000, timeS }];
const record = (runs: RecordRun[], distanceM: number) =>
  personalRecords(runs).distances.find((d) => d.distanceM === distanceM)?.best;

describe('personalRecords', () => {
  it('has a world-record floor for every record distance', () => {
    expect(RECORD_FLOOR_S.length).toBe(RECORD_DISTANCES_M.length);
  });

  it('takes the fastest best effort across runs', () => {
    const a = run('a', { bests: at5k(1650) });
    const b = run('b', { bests: at5k(1671) });
    expect(record([b, a], 5000)).toEqual({ timeS: 1650, run: a });
  });

  it('keeps the earlier run on a tie', () => {
    const a = run('b', { date: '2026-11-01', bests: at5k(1650) });
    const b = run('a', { date: '2026-12-01', bests: at5k(1650) });
    expect(record([b, a], 5000)?.run).toBe(a);
  });

  it('keeps the smaller id on a tie on time and date', () => {
    const a = run('a', { bests: at5k(1650) });
    const b = run('b', { bests: at5k(1650) });
    expect(record([b, a], 5000)?.run).toBe(a);
  });

  it('leaves indoor runs out of distance records', () => {
    const indoor = run('i', { location: 'indoor', bests: at5k(1200) });
    expect(record([indoor], 5000)).toBeUndefined();
  });

  it('counts a run without a track at its whole time within 2 %', () => {
    const noTrack = (distanceM: number) => run('n', { hasTrack: false, distanceM, movingS: 1500 });
    expect(record([noTrack(5090)], 5000)?.timeS).toBe(1500);
    expect(record([noTrack(5110)], 5000)).toBeUndefined();
    expect(record([noTrack(4990)], 5000)).toBeUndefined();
  });

  it('leaves out a run with no moving time', () => {
    const r = run('z', { movingS: 0, distanceM: 5000, hasTrack: false });
    const result = personalRecords([r]);
    expect(record([r], 5000)).toBeUndefined();
    expect(result.longest).toBeUndefined();
  });

  it('counts a run without a track at exactly 2 % over', () => {
    const r = run('n', { hasTrack: false, distanceM: 5100, movingS: 1500 });
    expect(record([r], 5000)?.timeS).toBe(1500);
  });

  it('ignores a best faster than the world record', () => {
    const r = run('a', {
      bests: [
        { distanceM: 1000, timeS: 120 },
        { distanceM: 5000, timeS: 1500 },
      ],
    });
    expect(record([r], 1000)).toBeUndefined();
    expect(record([r], 5000)?.timeS).toBe(1500);
  });

  it('keeps a best equal to the world record', () => {
    const r = run('a', { bests: [{ distanceM: 1000, timeS: 131 }] });
    expect(record([r], 1000)?.timeS).toBe(131);
  });

  it('leaves out a run faster than a runner can go', () => {
    const fast = run('f', { distanceM: 21000, movingS: 2400, bests: at5k(1000) });
    const tiny = run('t', { distanceM: 300, movingS: 30 });
    const result = personalRecords([fast, tiny]);
    expect(result.distances.every((d) => d.best === undefined)).toBe(true);
    expect(result.longest).toBeUndefined();
  });

  it('finds the longest run, indoor included', () => {
    const outdoor = run('o', { distanceM: 13000, movingS: 4000 });
    const indoor = run('i', { location: 'indoor', distanceM: 16000, movingS: 5000 });
    expect(personalRecords([outdoor, indoor]).longest).toBe(indoor);
  });

  it('has no best for a distance no run covers', () => {
    const result = personalRecords([run('a', { bests: at5k(1650) })]);
    expect(result.distances.map((d) => d.distanceM)).toEqual([
      1000, 1609.344, 5000, 10000, 21097.5, 42195,
    ]);
    expect(result.distances.filter((d) => d.best).map((d) => d.distanceM)).toEqual([5000]);
  });

  it('has nothing without runs', () => {
    const result = personalRecords([]);
    expect(result.distances).toHaveLength(6);
    expect(result.distances.every((d) => d.best === undefined)).toBe(true);
    expect(result.longest).toBeUndefined();
  });
});

describe('runBestEfforts', () => {
  const efforts = (r: RecordRun, others: RecordRun[] = []) =>
    runBestEfforts(r, [], personalRecords([r, ...others]));

  it('lists the run’s best efforts shortest first, unmarked without records', () => {
    const r = run('a', {
      distanceM: 5200,
      movingS: 1800,
      bests: [
        { distanceM: 5000, timeS: 1700 },
        { distanceM: 1000, timeS: 300 },
        { distanceM: 1609.344, timeS: 500 },
      ],
    });
    expect(runBestEfforts(r, [])).toEqual([
      { distanceM: 1000, timeS: 300, record: false },
      { distanceM: 1609.344, timeS: 500, record: false },
      { distanceM: 5000, timeS: 1700, record: false },
    ]);
  });

  it('marks the distances this run holds the record for', () => {
    const r = run('a', {
      bests: [
        { distanceM: 1000, timeS: 300 },
        { distanceM: 5000, timeS: 1700 },
      ],
    });
    const other = run('b', { date: '2026-11-01', bests: [{ distanceM: 1000, timeS: 290 }] });
    expect(efforts(r, [other])).toEqual([
      { distanceM: 1000, timeS: 300, record: false },
      { distanceM: 5000, timeS: 1700, record: true },
    ]);
  });

  it('does not mark a tie that an earlier run holds', () => {
    const r = run('a', { bests: at5k(1700) });
    const earlier = run('b', { date: '2026-11-01', bests: at5k(1700) });
    expect(efforts(r, [earlier])).toEqual([{ distanceM: 5000, timeS: 1700, record: false }]);
  });

  it('leaves out a best faster than the world record and keeps the others', () => {
    const r = run('a', {
      bests: [
        { distanceM: 1000, timeS: 120 },
        { distanceM: 5000, timeS: 1500 },
      ],
    });
    expect(efforts(r)).toEqual([{ distanceM: 5000, timeS: 1500, record: true }]);
  });

  it('has none for a run without a track or a run faster than a runner can go', () => {
    const noTrack = run('n', { hasTrack: false, distanceM: 5050, movingS: 1700 });
    const fast = run('f', { distanceM: 21000, movingS: 2400, bests: at5k(1000) });
    expect(efforts(noTrack)).toEqual([]);
    expect(efforts(fast)).toEqual([]);
  });

  // 1.2 km at 5:00 /km, then 300 m in 60 s
  const indoorTrack = [
    { t: 360, d: 1200 },
    { t: 420, d: 1500 },
  ];
  const indoor = run('i', { location: 'indoor', distanceM: 1500, movingS: 420, bests: [] });

  it('finds an indoor run’s best efforts in its track, never as records', () => {
    const records = personalRecords([indoor]);
    expect(runBestEfforts(indoor, indoorTrack, records)).toEqual([
      { distanceM: 1000, timeS: 270, record: false },
    ]);
  });

  // Even pace: the watch counted 1200 m of a 1500 m treadmill run, corrected in the app afterwards
  const shortTrack = [
    { t: 210, d: 600 },
    { t: 420, d: 1200 },
  ];

  it('scales an indoor track that ends short to the run’s distance', () => {
    expect(runBestEfforts(indoor, shortTrack)).toEqual([
      { distanceM: 1000, timeS: 280, record: false },
    ]);
  });

  it('has none for an indoor run whose track stops counting before the end', () => {
    const stalled = [
      { t: 210, d: 1200 },
      { t: 420, d: 1200 },
    ];
    expect(runBestEfforts(indoor, stalled)).toEqual([]);
  });

  it('has none for an indoor run whose track is far from its distance', () => {
    const tiny = [
      { t: 210, d: 500 },
      { t: 420, d: 1000 },
    ];
    expect(runBestEfforts(indoor, tiny)).toEqual([]);
  });

  it('has none for an indoor run until its track is read', () => {
    expect(runBestEfforts(indoor, [])).toEqual([]);
  });

  it('leaves out an indoor best faster than the world record', () => {
    const track = [{ t: 100, d: 1000 }];
    expect(runBestEfforts({ ...indoor, distanceM: 1000, movingS: 400 }, track)).toEqual([]);
  });
});
