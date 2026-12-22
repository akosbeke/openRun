import { describe, expect, it } from 'vitest';
import {
  averagePaceS,
  checkRunRecord,
  checkRunSummary,
  hrSummary,
  unitSplits,
  plannedSnapshot,
  repResults,
  sourceOf,
  summarize,
  timeInZones,
  withRepKph,
} from './activity.js';
import { isInstant } from './dates.js';
import { InvalidRequestError } from './errors.js';
import { benchmarkRequest } from './fixtures/requests.js';
import { generatePlan } from './generate.js';
import { pacedReps } from './log.js';
import { MAX_CLIMB_M, RECORD_DISTANCES_M } from './tables.js';
import type { RunPlanned, RunRecord, RunSession, SessionLog, TrackPoint } from './types.js';

const record: RunRecord = {
  id: 'run-1',
  source: { bundleId: 'com.apple.health.test' },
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
    nameId: 'tempo-continuous',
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
  it('accepts ascent and descent in metres, 0 included', () => {
    const climbed = { ...record, ascentM: 120.4, descentM: 0 };
    expect(checkRunRecord(climbed)).toEqual(climbed);
  });

  it('leaves out climbing the run has none of', () => {
    expect(checkRunRecord(record)).not.toHaveProperty('ascentM');
    expect(checkRunRecord(record)).not.toHaveProperty('descentM');
  });

  it.each([-1, Number.NaN, Infinity, MAX_CLIMB_M + 1, '120'])(
    'rejects an ascent or descent of %s',
    (v) => {
      expect(field(check({ ascentM: v }))).toBe('run.ascentM');
      expect(field(check({ descentM: v }))).toBe('run.descentM');
    },
  );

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

  it.each([
    '2026-12-13T08:00:00Z',
    '2026-12-13T08:00:00.5Z',
    '2026-12-13T08:00:00.123456Z',
    '2026-12-13T08:00Z',
    '2026-12-13T09:00:00+01:00',
    '2026-12-13T03:00:00.000-05:00',
  ])('accepts the instant %s', (start) => {
    expect(isInstant(start)).toBe(true);
    expect(checkRunRecord({ ...record, start }).start).toBe(start);
  });

  it.each([
    'Jan 1 2026 10:00 (,"=HYPERLINK(""http://evil.example/?""&G2,""Open"")",)',
    '=HYPERLINK("x") 1 Jan 2026 10:00',
    '2026-12-13',
    '2026-12-13T08:00:00',
    '2026-12-13T08:00:00Z\n',
    '2026-13-13T08:00:00Z',
    'never',
  ])('rejects %j as an instant', (text) => {
    expect(isInstant(text)).toBe(false);
    expect(field(check({ start: text }))).toBe('run.start');
    expect(field(check({ end: text }))).toBe('run.end');
  });

  it('rejects more than 20000 track points', () => {
    const track = Array.from({ length: 20_001 }, (_, i) => ({ t: i, d: i }));
    expect(field(check({ track }))).toBe('run.track');
  });

  it('rejects an empty or over-100-character id', () => {
    expect(field(check({ id: '' }))).toBe('run.id');
    expect(field(check({ id: 'x'.repeat(101) }))).toBe('run.id');
  });

  it.each([undefined, 'tempo-9000', 'Easy run', 'toString', 3])(
    'refuses a planned session named %s',
    (nameId) => {
      const planned = { ...record.planned, nameId };
      expect(field(check({ planned }))).toBe('run.planned.nameId');
    },
  );

  describe('planned shape', () => {
    const shape = [
      { weight: 600, effort: 2, rest: false },
      { weight: 300, effort: 4, rest: false },
      { weight: 90, effort: 1, rest: true },
    ];
    const withShape = (s: unknown) => check({ planned: { ...record.planned, shape: s } });

    it('keeps the shape of the planned session', () => {
      expect(withShape(shape)().planned?.shape).toEqual(shape);
    });

    it('rejects a step with no time, an effort outside 1-5 or a non-boolean rest', () => {
      expect(field(withShape([{ ...shape[0], weight: 0 }]))).toBe('run.planned.shape[0].weight');
      expect(field(withShape([{ ...shape[0], effort: 6 }]))).toBe('run.planned.shape[0].effort');
      expect(field(withShape([{ ...shape[0], effort: 2.5 }]))).toBe('run.planned.shape[0].effort');
      expect(field(withShape([{ ...shape[0], rest: 'no' }]))).toBe('run.planned.shape[0].rest');
      expect(field(withShape([{ ...shape[0], weight: 1e308 }]))).toBe(
        'run.planned.shape[0].weight',
      );
    });

    it('rejects an empty shape', () => {
      expect(field(withShape([]))).toBe('run.planned.shape');
    });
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

describe('unitSplits', () => {
  it('splits a steady 2.5 km run into two full km and a 500 m remainder', () => {
    expect(unitSplits(steady(2.5, 300), 'km')).toEqual([
      { index: 1, distanceM: 1000, movingS: 300, paceS: 300 },
      { index: 2, distanceM: 1000, movingS: 300, paceS: 300, deltaS: 0 },
      { index: 3, distanceM: 500, movingS: 150, paceS: 300, deltaS: 0 },
    ]);
  });

  it('marks a faster km with a positive delta', () => {
    const first = steady(1, 360);
    const track = [...first, ...steady(1, 315, undefined, first[first.length - 1])];
    const splits = unitSplits(track, 'km');
    expect(splits[0]?.paceS).toBe(360);
    expect(splits[1]?.paceS).toBe(315);
    expect(splits[1]?.deltaS).toBe(45);
  });

  it('interpolates the time at each km boundary', () => {
    const splits = unitSplits(
      [
        { t: 0, d: 0 },
        { t: 200, d: 800 },
        { t: 400, d: 1200 },
        { t: 700, d: 2000 },
      ],
      'km',
    );
    // 1000 m is reached at t = 200 + 200 * (200 / 400) = 300
    expect(splits.map((s) => s.movingS)).toEqual([300, 400]);
  });

  it('leaves out a remainder under 10 m', () => {
    const splits = unitSplits(
      [
        { t: 0, d: 0 },
        { t: 300, d: 1000 },
        { t: 303, d: 1009 },
      ],
      'km',
    );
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
    expect(unitSplits(track, 'km').map((s) => s.avgHr)).toEqual([130, 166]);
  });

  it('omits avgHr when a km has no heart rate', () => {
    const [split] = unitSplits(steady(1, 300), 'km');
    expect(split).toBeDefined();
    expect(split).not.toHaveProperty('avgHr');
  });

  it('returns no splits for an empty track', () => {
    expect(unitSplits([], 'km')).toEqual([]);
  });

  it('splits one sample pair that crosses two km boundaries', () => {
    expect(
      unitSplits(
        [
          { t: 0, d: 0 },
          { t: 600, d: 2400 },
        ],
        'km',
      ),
    ).toEqual([
      { index: 1, distanceM: 1000, movingS: 250, paceS: 250 },
      { index: 2, distanceM: 1000, movingS: 250, paceS: 250, deltaS: 0 },
      { index: 3, distanceM: 400, movingS: 100, paceS: 250, deltaS: 0 },
    ]);
  });

  it('adds no remainder for a track ending exactly on a km', () => {
    expect(unitSplits(steady(2, 300), 'km')).toEqual([
      { index: 1, distanceM: 1000, movingS: 300, paceS: 300 },
      { index: 2, distanceM: 1000, movingS: 300, paceS: 300, deltaS: 0 },
    ]);
  });
});

const MILE_KM = 1.609344;

describe('unitSplits in miles', () => {
  it('keeps a 7:30 mile at 7:30', () => {
    const [split] = unitSplits(
      [
        { t: 0, d: 0 },
        { t: 450, d: 1609.344 },
      ],
      'mi',
    );
    expect((split?.paceS ?? NaN) * MILE_KM).toBeCloseTo(450, 6);
  });

  it('splits an even 5 km run into three miles and a remainder at the same pace per km', () => {
    const splits = unitSplits(steady(5, 300), 'mi');
    expect(splits.map((s) => s.index)).toEqual([1, 2, 3, 4]);
    for (const s of splits.slice(0, 3)) expect(s.distanceM).toBeCloseTo(1609.344, 6);
    expect(splits[3]?.distanceM).toBeCloseTo(171.968, 6);
    // 8:03 a mile, kept per km
    expect(splits.map((s) => s.paceS * MILE_KM)).toEqual(Array(4).fill(expect.closeTo(483, 6)));
    expect(splits.slice(1).map((s) => s.deltaS)).toEqual([0, 0, 0]);
    expect(splits[0]?.movingS).toBeCloseTo(482.8, 1);
  });

  it('gives exact times, and paces and deltas in whole seconds per mile, when the speed changes inside mile 1', () => {
    // 1 km at 300 s/km, then 360 s/km to 500 m past mile 2
    const endM = 2 * 1609.344 + 500;
    const splits = unitSplits(
      [
        { t: 0, d: 0 },
        { t: 300, d: 1000 },
        { t: 300 + (endM - 1000) * 0.36, d: endM },
      ],
      'mi',
    );
    const movingS = [519.36384, 579.36384, 180];
    expect(splits).toHaveLength(3);
    splits.forEach((s, i) => expect(s.movingS).toBeCloseTo(movingS[i] as number, 6));
    expect(splits.map((s) => s.paceS * MILE_KM)).toEqual([
      expect.closeTo(519, 6),
      expect.closeTo(579, 6),
      expect.closeTo(579, 6),
    ]);
    expect(splits[0]).not.toHaveProperty('deltaS');
    expect((splits[1]?.deltaS ?? NaN) * MILE_KM).toBeCloseTo(-60, 6);
    expect(splits[2]?.deltaS).toBe(0);
  });

  it.each([
    [5, 1],
    [11, 2],
  ])('ends %i m past a mile with %i split(s)', (pastM, count) => {
    const track = [
      { t: 0, d: 0 },
      { t: 500, d: 1609.344 + pastM },
    ];
    expect(unitSplits(track, 'mi')).toHaveLength(count);
  });

  it('gives a run under a mile one partial split', () => {
    const track = [
      { t: 0, d: 0 },
      { t: 360, d: 1200 },
    ];
    expect(unitSplits(track, 'mi')).toEqual([
      { index: 1, distanceM: 1200, movingS: 360, paceS: expect.closeTo(483 / MILE_KM, 6) },
    ]);
  });

  it('splits one sample pair that crosses two mile boundaries', () => {
    const splits = unitSplits(
      [
        { t: 0, d: 0 },
        { t: 1250, d: 2.5 * 1609.344 },
      ],
      'mi',
    );
    expect(splits).toHaveLength(3);
    [1, 1, 0.5].forEach((miles, i) => {
      expect(splits[i]?.distanceM).toBeCloseTo(miles * 1609.344, 6);
      expect(splits[i]?.movingS).toBeCloseTo(miles * 500, 6);
    });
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

  it('counts the first bucket from the start of the run', () => {
    const track = [150, 150, 170].map((hr, i) => ({ t: (i + 1) * 5, d: (i + 1) * 15, hr }));
    expect(timeInZones(track, limits)).toEqual([0, 10, 5, 0, 0]);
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

const quality = generatePlan(benchmarkRequest())
  .weeks.flatMap((w) => w.sessions)
  .find(
    (s): s is RunSession => s.kind === 'run' && s.quality && pacedReps(s, 'km').length > 0,
  ) as RunSession;
const repCount = pacedReps(quality, 'km').length;
const doneLog = (patch: Partial<SessionLog> = {}): SessionLog => ({
  sessionId: quality.id,
  date: quality.date,
  status: 'done',
  ...patch,
});

describe('plannedSnapshot', () => {
  it('snapshots the session name and one rep per paced rep, with logged speeds', () => {
    const repKph = pacedReps(quality, 'km').map((r) => r.plannedKph);
    const planned = plannedSnapshot(quality, doneLog({ where: 'outdoors', repKph }));
    expect(planned.nameId).toBe(quality.nameId);
    expect(planned.where).toBe('outdoors');
    expect(planned.reps.map((r) => r.kph)).toEqual(repKph);
    expect(planned.reps.map((r) => r.band)).toEqual(pacedReps(quality, 'km').map((r) => r.band));
  });

  it('snapshots a treadmill run without speeds', () => {
    const planned = plannedSnapshot(quality, doneLog({ where: 'treadmill' }));
    expect(planned.where).toBe('treadmill');
    expect(planned.reps).toHaveLength(repCount);
    expect(planned.reps.every((r) => !('kph' in r))).toBe(true);
  });

  it('keeps the unit the speeds were typed in', () => {
    const repKph = pacedReps(quality, 'mi').map((r) => r.plannedKph);
    const log = doneLog({ where: 'treadmill', repKph, repUnit: 'mi' });
    expect(plannedSnapshot(quality, log).repUnit).toBe('mi');
    expect(plannedSnapshot(quality, doneLog({ where: 'treadmill', repKph }))).not.toHaveProperty(
      'repUnit',
    );
  });

  it('defaults to outdoors without a log', () => {
    expect(plannedSnapshot(quality, undefined).where).toBe('outdoors');
  });
});

describe('withRepKph', () => {
  const withPlan: RunRecord = { ...record, planned: plannedSnapshot(quality, undefined) };
  const speeds = Array.from({ length: repCount }, (_, i) => 10 + i);

  it('fills the speeds and where', () => {
    const filled = withRepKph(withPlan, speeds, 'treadmill');
    expect(filled.planned?.where).toBe('treadmill');
    expect(filled.planned?.reps.map((r) => r.kph)).toEqual(speeds);
    expect(checkRunRecord(filled)).toEqual(filled);
  });

  it('sets the unit of the new speeds and drops the unit of the old ones', () => {
    const miles = withRepKph(withPlan, speeds, 'treadmill', 'mi');
    expect(miles.planned?.repUnit).toBe('mi');
    expect(checkRunRecord(miles)).toEqual(miles);
    expect(withRepKph(miles, speeds, 'treadmill').planned).not.toHaveProperty('repUnit');
  });

  it('refuses a unit on outdoor speeds', () => {
    expect(() => withRepKph(withPlan, speeds, 'outdoors', 'mi')).toThrow(
      expect.objectContaining({
        name: 'InvalidRequestError',
        field: 'repUnit',
        message: 'is only for speeds typed on a treadmill',
      }),
    );
  });

  it('keeps the shape of the planned session', () => {
    const shape = [{ weight: 600, effort: 2, rest: false }] as const;
    const shaped = { ...withPlan, planned: { ...(withPlan.planned as RunPlanned), shape } };
    expect(withRepKph(shaped, speeds, 'treadmill').planned?.shape).toEqual(shape);
  });

  it('throws when the count differs from the snapshot', () => {
    expect(field(() => withRepKph(withPlan, [...speeds, 12], 'treadmill'))).toBe('repKph');
  });

  it('throws for a record without a snapshot', () => {
    expect(
      field(() =>
        withRepKph({ ...record, planned: undefined } as unknown as RunRecord, [11], 'treadmill'),
      ),
    ).toBe('repKph');
  });
});

describe('repResults', () => {
  const band = { minKph: 11, maxKph: 11.6 };
  const planned = (
    kph: number | undefined,
    where: RunPlanned['where'] = 'outdoors',
  ): RunPlanned => ({
    nameId: 'tempo-continuous',
    where,
    reps: [kph === undefined ? { band } : { band, kph }],
  });

  it('judges outdoor reps with the 0.3 km/h tolerance', () => {
    expect(repResults(planned(11.85))[0]?.verdict).toBe('inBand');
    expect(repResults(planned(12.0))[0]?.verdict).toBe('fast');
  });

  it('judges treadmill reps with the tight tolerance', () => {
    expect(repResults(planned(11.85, 'treadmill'))[0]?.verdict).toBe('fast');
  });

  it('widens the treadmill tolerance for speeds typed in mph', () => {
    const over = planned(11.67, 'treadmill');
    expect(repResults(over)[0]?.verdict).toBe('fast');
    expect(repResults({ ...over, repUnit: 'mi' })[0]?.verdict).toBe('inBand');
    expect(repResults({ ...planned(11.7, 'treadmill'), repUnit: 'mi' })[0]?.verdict).toBe('fast');
  });

  it('leaves out the verdict when a rep has no speed', () => {
    const [r] = repResults(planned(undefined));
    expect(r).toEqual({ band });
  });
});

describe('averagePaceS', () => {
  it('keeps whole seconds per mile, given per km', () => {
    const pace = averagePaceS({ distanceM: 3 * 1609.344, movingS: 1350 }, 'mi');
    expect((pace ?? NaN) * MILE_KM).toBeCloseTo(450, 6);
  });

  it('average pace of 5000 m in 1500 s is 300', () => {
    expect(averagePaceS({ distanceM: 5000, movingS: 1500 }, 'km')).toBe(300);
    expect(averagePaceS({ distanceM: 5000, movingS: 1502 }, 'km')).toBe(300);
  });
  it('no average pace under 10 m', () => {
    expect(averagePaceS({ distanceM: 9, movingS: 60 }, 'km')).toBeUndefined();
  });
  it('no average pace without moving time', () => {
    expect(averagePaceS({ distanceM: 5000, movingS: 0 }, 'km')).toBeUndefined();
  });
});

describe('run source', () => {
  const appOf = (bundleId: string, name: string) => sourceOf({ bundleId, name }).app;

  it("keeps no name for Apple's own apps, whose name is the device's", () => {
    const bundleId = 'com.apple.health.8C1F0E2A';
    expect(sourceOf({ bundleId, name: 'Ann’s Apple Watch' })).toEqual({ bundleId });
  });

  it('keeps the name of other apps', () => {
    expect(appOf('com.runna.app', 'Runna')).toBe('Runna');
    expect(appOf('com.example', '')).toBe('com.example');
  });

  it('removes control and bidi characters from app names', () => {
    expect(appOf('com.x', 'Run\u202Ena')).toBe('Runna');
    expect(appOf('com.x', ' Runna\u0000 ')).toBe('Runna');
  });

  it('falls back to the bundle id when nothing printable is left', () => {
    expect(appOf('com.x', '\u202E\u200B')).toBe('com.x');
  });

  it('accepts a run record with its source app', () => {
    const app = { bundleId: 'com.runna.app', app: 'Runna' };
    expect(checkRunRecord({ ...record, source: app }).source).toEqual(app);
    expect(checkRunRecord(record).source).toEqual({ bundleId: 'com.apple.health.test' });
  });

  it("needs the name of an app, and refuses one for Apple's own apps", () => {
    expect(field(check({ source: { bundleId: 'com.runna.app' } }))).toBe('run.source.app');
    const apple = { bundleId: 'com.apple.health', app: 'Workout' };
    expect(field(check({ source: apple }))).toBe('run.source.app');
  });

  it('rejects a source without a bundle id', () => {
    expect(field(check({ source: { app: 'Workout' } }))).toBe('run.source.bundleId');
  });

  it("rejects the old 'appleWatch' source", () => {
    expect(field(check({ source: 'appleWatch' }))).toBe('run.source');
  });
});

describe('run summaries', () => {
  const summary = summarize(record);

  it('summarizes a run without its track', () => {
    expect(summary).not.toHaveProperty('track');
    expect(summary.hasTrack).toBe(true);
    expect(summary.id).toBe(record.id);
    expect(summary.source).toEqual(record.source);
    expect(summary.planned).toEqual(record.planned);
    expect(summary.effort).toBe(record.effort);
    expect(summarize({ ...record, track: [] }).hasTrack).toBe(false);
  });

  it('keeps ascent and descent on a summary', () => {
    const climbed = summarize({ ...record, ascentM: 50, descentM: 40 });
    expect(climbed.ascentM).toBe(50);
    expect(climbed.descentM).toBe(40);
    expect(checkRunSummary(JSON.parse(JSON.stringify(climbed)))).toEqual(climbed);
    expect(field(() => checkRunSummary({ ...climbed, ascentM: -1 }))).toBe('summary.ascentM');
    expect(field(() => checkRunSummary({ ...climbed, descentM: -1 }))).toBe('summary.descentM');
  });

  it('round-trips a summary through checkRunSummary', () => {
    expect(checkRunSummary(JSON.parse(JSON.stringify(summary)))).toEqual(summary);
  });

  it('keeps the unit of typed treadmill speeds and rejects any other use of it', () => {
    const planned = { ...record.planned, where: 'treadmill', repUnit: 'mi' };
    const withPlanned = (p: object) => () => checkRunSummary({ ...summary, planned: p });
    expect(withPlanned(planned)().planned).toEqual(planned);
    const at = 'summary.planned.repUnit';
    expect(field(withPlanned({ ...planned, repUnit: 'km' }))).toBe(at);
    expect(field(withPlanned({ ...planned, where: 'outdoors' }))).toBe(at);
    expect(field(withPlanned({ ...planned, reps: [{ band: { minKph: 10, maxKph: 12 } }] }))).toBe(
      at,
    );
  });

  it('round-trips an outdoor run with its best efforts', () => {
    const outdoor = summarize({
      ...record,
      track: [
        { t: 200, d: 1000 },
        { t: 400, d: 2000 },
      ],
    });
    expect(outdoor.bests).toHaveLength(2);
    expect(checkRunSummary(JSON.parse(JSON.stringify(outdoor)))).toEqual(outdoor);
  });

  it('rejects an invalid best effort', () => {
    const bad = (b: object) => () => checkRunSummary({ ...summary, bests: [b] });
    expect(field(bad({ distanceM: 1000, timeS: -1 }))).toBe('summary.bests[0].timeS');
    expect(field(bad({ distanceM: 1234, timeS: 300 }))).toBe('summary.bests[0].distanceM');
    expect(RECORD_DISTANCES_M).toContain(1000);
  });
});
