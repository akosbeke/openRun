import { describe, expect, it } from 'vitest';
import {
  averagePaceS,
  checkRunRecord,
  checkRunSummary,
  hrSummary,
  kmSplits,
  plannedSnapshot,
  repResults,
  sourceApp,
  summarize,
  timeInZones,
  withRepKph,
} from './activity.js';
import { InvalidRequestError } from './errors.js';
import { benchmarkRequest } from './fixtures/requests.js';
import { generatePlan } from './generate.js';
import { pacedReps } from './log.js';
import { RECORD_DISTANCES_M } from './tables.js';
import type { RunPlanned, RunRecord, RunSession, SessionLog, TrackPoint } from './types.js';

const record: RunRecord = {
  id: 'run-1',
  source: { bundleId: 'com.apple.health.test', app: 'Workout' },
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

  it('splits one sample pair that crosses two km boundaries', () => {
    expect(
      kmSplits([
        { t: 0, d: 0 },
        { t: 600, d: 2400 },
      ]),
    ).toEqual([
      { km: 1, distanceM: 1000, movingS: 250, paceS: 250 },
      { km: 2, distanceM: 1000, movingS: 250, paceS: 250, deltaS: 0 },
      { km: 3, distanceM: 400, movingS: 100, paceS: 250, deltaS: 0 },
    ]);
  });

  it('adds no remainder for a track ending exactly on a km', () => {
    expect(kmSplits(steady(2, 300))).toEqual([
      { km: 1, distanceM: 1000, movingS: 300, paceS: 300 },
      { km: 2, distanceM: 1000, movingS: 300, paceS: 300, deltaS: 0 },
    ]);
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
    (s): s is RunSession => s.kind === 'run' && s.quality && pacedReps(s).length > 0,
  ) as RunSession;
const repCount = pacedReps(quality).length;
const doneLog = (patch: Partial<SessionLog> = {}): SessionLog => ({
  sessionId: quality.id,
  date: quality.date,
  status: 'done',
  ...patch,
});

describe('plannedSnapshot', () => {
  it('snapshots the session name and one rep per paced rep, with logged speeds', () => {
    const repKph = pacedReps(quality).map((r) => r.plannedKph);
    const planned = plannedSnapshot(quality, doneLog({ where: 'outdoors', repKph }));
    expect(planned.sessionName).toBe(quality.name);
    expect(planned.where).toBe('outdoors');
    expect(planned.reps.map((r) => r.kph)).toEqual(repKph);
    expect(planned.reps.map((r) => r.band)).toEqual(pacedReps(quality).map((r) => r.band));
  });

  it('snapshots a treadmill run without speeds', () => {
    const planned = plannedSnapshot(quality, doneLog({ where: 'treadmill' }));
    expect(planned.where).toBe('treadmill');
    expect(planned.reps).toHaveLength(repCount);
    expect(planned.reps.every((r) => !('kph' in r))).toBe(true);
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
    sessionName: 'Tempo',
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

  it('leaves out the verdict when a rep has no speed', () => {
    const [r] = repResults(planned(undefined));
    expect(r).toEqual({ band });
  });
});

describe('averagePaceS', () => {
  it('average pace of 5000 m in 1500 s is 300', () => {
    expect(averagePaceS({ distanceM: 5000, movingS: 1500 })).toBe(300);
  });
  it('no average pace under 10 m', () => {
    expect(averagePaceS({ distanceM: 9, movingS: 60 })).toBeUndefined();
  });
  it('no average pace without moving time', () => {
    expect(averagePaceS({ distanceM: 5000, movingS: 0 })).toBeUndefined();
  });
});

describe('run source', () => {
  it("labels Apple's Workout app as Workout, never the device name", () => {
    expect(sourceApp('com.apple.health.8C1F0E2A', 'Ann’s Apple Watch')).toBe('Workout');
    expect(sourceApp('com.apple.Fitness', 'iPhone')).toBe('Workout');
  });

  it('labels other apps by their name', () => {
    expect(sourceApp('com.runna.app', 'Runna')).toBe('Runna');
    expect(sourceApp('com.example', '')).toBe('com.example');
  });

  it('removes control and bidi characters from app names', () => {
    expect(sourceApp('com.x', 'Run\u202Ena')).toBe('Runna');
    expect(sourceApp('com.x', ' Runna\u0000 ')).toBe('Runna');
  });

  it('falls back to the bundle id when nothing printable is left', () => {
    expect(sourceApp('com.x', '\u202E\u200B')).toBe('com.x');
  });

  it('accepts a run record with its source app', () => {
    expect(checkRunRecord(record).source).toEqual({
      bundleId: 'com.apple.health.test',
      app: 'Workout',
    });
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

  it('round-trips a summary through checkRunSummary', () => {
    expect(checkRunSummary(JSON.parse(JSON.stringify(summary)))).toEqual(summary);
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
