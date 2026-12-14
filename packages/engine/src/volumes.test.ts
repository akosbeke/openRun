import { InvalidRequestError, PlanInvariantError } from './errors.js';
import { addDays } from './dates.js';
import { GROWTH, INJURY_GROWTH_REDUCTION, LEVEL_LIMITS, LONG_RUN_STEP_MAX_S } from './tables.js';
import type { PhaseName, Session, Week } from './types.js';
import { paceAtFraction, vdotFromResult } from './vdot.js';
import { preRaceKm, volumeCurve, type VolumeInput, type WeekVolume } from './volumes.js';

const benchPace = paceAtFraction(vdotFromResult(10_000, 3120), 0.7);
const km = (s: number) => s / benchPace;
function at(weeks: WeekVolume[], index: number): WeekVolume {
  const w = weeks[index];
  if (!w) throw new Error(`no week at index ${index}`);
  return w;
}
const repeat = (n: number, p: PhaseName): PhaseName[] => Array.from({ length: n }, () => p);

function benchmark(overrides: Partial<VolumeInput> = {}): VolumeInput {
  return {
    phases: [...repeat(6, 'build'), ...repeat(2, 'peak'), 'taper'],
    distance: '10k',
    level: 4,
    style: { volume: 'progressive', difficulty: 'challenging' },
    injuryHistory: false,
    startVolumeS: 0.9 * 34 * benchPace,
    longestRunS: 11 * benchPace,
    conversionPace: benchPace,
    ...overrides,
  };
}

describe('volumeCurve capped by run count', () => {
  const otherRunsCapS = 3 * 1800;
  const weeks = volumeCurve(benchmark({ otherRunsCapS }));

  it('keeps every loaded week within what the runs besides the long run can hold', () => {
    const loaded = weeks.slice(0, 8).filter((w) => !w.isCutback);
    for (const w of loaded)
      expect(w.targetS - w.longRunS).toBeLessThanOrEqual(otherRunsCapS + 1e-6);
    expect(weeks.some((w) => w.limitedByRuns)).toBe(true);
  });

  it('keeps the long run within its share of a capped week', () => {
    for (const w of weeks.filter((x) => x.limitedByRuns)) {
      expect(w.longRunS / w.targetS).toBeLessThanOrEqual(0.42 + 1e-6);
    }
  });

  it('grows and tapers from the capped weeks', () => {
    const loaded = weeks.slice(0, 8).filter((w) => !w.isCutback);
    const last = loaded.at(-1) as WeekVolume;
    expect(at(weeks, 8).targetS).toBeCloseTo(0.5 * last.targetS, 6);
  });

  it('caps recovery weeks at what the runs can hold, and flags them', () => {
    const recovery = volumeCurve(
      benchmark({ phases: repeat(2, 'recovery'), startVolumeS: 30000, otherRunsCapS: 5000 }),
    );
    for (const w of recovery) expect(w).toMatchObject({ targetS: 5000, limitedByRuns: true });
  });

  it('leaves an uncapped curve unflagged', () => {
    expect(volumeCurve(benchmark()).some((w) => w.limitedByRuns)).toBe(false);
  });
});

describe('volumeCurve (benchmark inputs)', () => {
  const weeks = volumeCurve(benchmark());
  const week = (n: number) => at(weeks, n - 1);

  it('grows loaded weeks by at most 11% each', () => {
    expect(week(2).targetS / week(1).targetS).toBeLessThanOrEqual(1.11);
    expect(week(3).targetS / week(2).targetS).toBeLessThanOrEqual(1.11);
  });

  it('cuts back the fourth week to 70-75% of the third', () => {
    expect(week(4).isCutback).toBe(true);
    expect(week(4).targetS / week(3).targetS).toBeGreaterThanOrEqual(0.7);
    expect(week(4).targetS / week(3).targetS).toBeLessThanOrEqual(0.75);
  });

  it('uses a lighter cutback of 80-90% right before the taper', () => {
    expect(week(8).isCutback).toBe(true);
    expect(week(8).targetS / week(7).targetS).toBeGreaterThanOrEqual(0.8);
    expect(week(8).targetS / week(7).targetS).toBeLessThanOrEqual(0.9);
  });

  it('tapers to 45-60% of the peak week', () => {
    const max = Math.max(...weeks.map((w) => w.targetS));
    expect(week(9).targetS / max).toBeGreaterThanOrEqual(0.45);
    expect(week(9).targetS / max).toBeLessThanOrEqual(0.6);
    expect(week(9).isCutback).toBe(false);
  });

  it('peaks at 1.2-1.5 times week 1', () => {
    const max = Math.max(...weeks.map((w) => w.targetS));
    expect(max / week(1).targetS).toBeGreaterThanOrEqual(1.2);
    expect(max / week(1).targetS).toBeLessThanOrEqual(1.5);
  });

  it('peaks the long run at 15-18 km', () => {
    const peak = Math.max(...weeks.map((w) => w.longRunS));
    expect(km(peak)).toBeGreaterThanOrEqual(15);
    expect(km(peak)).toBeLessThanOrEqual(18);
  });

  it('never makes a long run more than 42% of its week', () => {
    for (const w of weeks) expect(w.longRunS).toBeLessThanOrEqual(0.42 * w.targetS + 1e-6);
  });

  it('caps the first long run at the longest recent run', () => {
    const capped = volumeCurve(benchmark({ longestRunS: 8 * benchPace }));
    expect(km(at(capped, 0).longRunS)).toBeCloseTo(8, 9);
  });

  it('grows after a cutback from the last loaded week, not from the cutback', () => {
    expect(week(5).targetS).toBeCloseTo(1.08 * week(3).targetS, 6);
    expect(week(5).longRunS).toBeLessThanOrEqual(week(3).longRunS + LONG_RUN_STEP_MAX_S + 1e-6);
  });

  it('has no long run in the final taper week', () => {
    expect(week(9).longRunS).toBe(0);
  });

  it('shortens the long run in a cutback week to 60% of the last loaded one', () => {
    expect(week(4).longRunS).toBeCloseTo(0.6 * week(3).longRunS, 6);
  });
});

describe('volumeCurve growth', () => {
  const total = (o: Partial<VolumeInput>) => at(volumeCurve(benchmark(o)), 2).targetS;

  it('grows steady plans slower than progressive plans', () => {
    const steady = total({ style: { volume: 'steady', difficulty: 'balanced' } });
    expect(steady).toBeLessThan(total({}));
  });

  it('lowers growth with injury history', () => {
    expect(total({ injuryHistory: true })).toBeLessThan(total({}));
  });

  it('caps growth at the level maximum', () => {
    const weeks = volumeCurve(benchmark({ level: 1, startVolumeS: 15 * benchPace }));
    expect(at(weeks, 1).targetS / at(weeks, 0).targetS).toBeCloseTo(1.06, 9);
  });
});

// Tunable values are pinned as literals on purpose, so a table change shows up here
describe('volumeCurve tunings', () => {
  const plain = (overrides: Partial<VolumeInput>): WeekVolume[] =>
    volumeCurve({
      phases: repeat(6, 'build'),
      level: 3,
      style: { volume: 'steady', difficulty: 'balanced' },
      injuryHistory: false,
      startVolumeS: 3600,
      ...overrides,
    });

  it.each([
    [false, 1.05],
    [true, 1.02],
  ])('grows a steady plan by the steady rate, less with injury history %s', (injury, rate) => {
    const weeks = plain({ injuryHistory: injury });
    expect(at(weeks, 1).targetS / at(weeks, 0).targetS).toBeCloseTo(rate, 9);
    expect(at(weeks, 2).targetS / at(weeks, 1).targetS).toBeCloseTo(rate, 9);
  });

  it.each([
    [1, 0.45],
    [2, 0.45],
    [3, 0.42],
    [4, 0.42],
    [5, 0.38],
  ] as const)('ramps the level-%i long run up to %f of the last loaded week', (level, share) => {
    const last = at(plain({ level }), 5);
    expect(last.longRunS / last.targetS).toBeCloseTo(share, 9);
  });

  it.each([
    [1, 90],
    [2, 150],
    [3, 180],
    [4, 180],
    [5, 195],
  ] as const)('caps a level-%i long run at %i minutes', (level, minutes) => {
    const weeks = plain({ level, startVolumeS: 40 * 3600 });
    expect(Math.max(...weeks.map((w) => w.longRunS))).toBe(minutes * 60);
  });

  it('caps the weekly volume at the peak cap of the race distance and level', () => {
    // 10K, level 3: 50 km at 300 s/km
    const weeks = plain({
      phases: repeat(8, 'build'),
      distance: '10k',
      conversionPace: 300,
      startVolumeS: 45 * 300,
      style: { volume: 'progressive', difficulty: 'balanced' },
    });
    expect(Math.max(...weeks.map((w) => w.targetS))).toBe(50 * 300);
  });

  it('scales a two-week taper to 75% and then 50% of the last loaded week', () => {
    const weeks = plain({ phases: [...repeat(3, 'build'), 'taper', 'taper'] });
    const last = at(weeks, 2);
    expect(at(weeks, 3).targetS).toBeCloseTo(0.75 * last.targetS, 9);
    expect(at(weeks, 3).longRunS).toBeCloseTo(0.75 * last.longRunS, 9);
    expect(at(weeks, 4).targetS).toBeCloseTo(0.5 * last.targetS, 9);
  });
});

describe('volumeCurve with a style change', () => {
  const changed = (injuryHistory: boolean): WeekVolume[] =>
    volumeCurve({
      phases: repeat(6, 'base'),
      level: 3,
      style: { volume: 'progressive', difficulty: 'balanced' },
      styleAt: (i) =>
        i >= 3
          ? { volume: 'steady', difficulty: 'balanced' }
          : { volume: 'progressive', difficulty: 'balanced' },
      injuryHistory,
      startVolumeS: 3600,
    });

  it('growth follows the style in effect for each loaded week', () => {
    const weeks = changed(false);
    expect(at(weeks, 1).targetS).toBeCloseTo(at(weeks, 0).targetS * (1 + GROWTH.progressive), 0);
    expect(at(weeks, 2).targetS).toBeCloseTo(at(weeks, 1).targetS * (1 + GROWTH.progressive), 0);
    expect(at(weeks, 3).isCutback).toBe(true);
    expect(at(weeks, 4).targetS).toBeCloseTo(at(weeks, 2).targetS * (1 + GROWTH.steady), 0);
  });

  it('the injury reduction still applies after a style change', () => {
    const weeks = changed(true);
    const progressive = GROWTH.progressive - INJURY_GROWTH_REDUCTION;
    expect(at(weeks, 1).targetS).toBeCloseTo(at(weeks, 0).targetS * (1 + progressive), 0);
    expect(at(weeks, 4).targetS).toBeCloseTo(
      at(weeks, 2).targetS * (1 + GROWTH.steady - INJURY_GROWTH_REDUCTION),
      0,
    );
  });
});

describe('volumeCurve caps and special weeks', () => {
  it('never exceeds 150 minutes for a level 2 marathon runner at VDOT 25', () => {
    const pace = paceAtFraction(25, 0.7);
    const weeks = volumeCurve({
      phases: [...repeat(3, 'base'), ...repeat(10, 'build'), ...repeat(3, 'taper')],
      distance: 'marathon',
      level: 2,
      style: { volume: 'progressive', difficulty: 'balanced' },
      injuryHistory: false,
      startVolumeS: 20 * pace,
      conversionPace: pace,
    });
    expect(weeks).toHaveLength(16);
    for (const w of weeks) expect(w.longRunS).toBeLessThanOrEqual(150 * 60);
  });

  it('holds a base plan flat at the ceiling and keeps the 3:1 cutbacks', () => {
    const ceilingS = 4 * 3600;
    const weeks = volumeCurve({
      phases: repeat(12, 'base'),
      level: 3,
      style: { volume: 'progressive', difficulty: 'balanced' },
      injuryHistory: false,
      startVolumeS: 3.5 * 3600,
      ceilingS,
    });
    expect(weeks.map((w) => w.isCutback)).toEqual(
      Array.from({ length: 12 }, (_, i) => i % 4 === 3),
    );
    for (const w of weeks.filter((w) => !w.isCutback).slice(2))
      expect(w.targetS).toBeCloseTo(ceilingS, 6);
    expect(at(weeks, 3).targetS).toBeCloseTo(0.72 * ceilingS, 6);
  });

  it('skips the distance caps when no conversion pace is given', () => {
    const noPace = benchmark();
    delete noPace.conversionPace;
    const weeks = volumeCurve(noPace);
    expect(weeks).toHaveLength(9);
    expect(weeks.every((w) => w.targetS > 0)).toBe(true);
  });

  it('sets recovery weeks to 45% of the start volume with no long run or cutback', () => {
    const weeks = volumeCurve({ ...benchmark(), phases: repeat(5, 'recovery') });
    for (const w of weeks) {
      expect(w.targetS).toBeCloseTo(0.45 * benchmark().startVolumeS, 6);
      expect(w.longRunS).toBe(0);
      expect(w.isCutback).toBe(false);
    }
  });

  it('scales a three-week taper from the last loaded week', () => {
    const weeks = volumeCurve(
      benchmark({ phases: [...repeat(3, 'build'), ...repeat(3, 'taper')] }),
    );
    const last = at(weeks, 2);
    expect(at(weeks, 3).targetS).toBeCloseTo(0.8 * last.targetS, 6);
    expect(at(weeks, 4).longRunS).toBeCloseTo(0.65 * last.longRunS, 6);
    expect(at(weeks, 5).longRunS).toBe(0);
  });

  it('rejects a four-week taper', () => {
    const phases = [...repeat(4, 'build'), ...repeat(4, 'taper')];
    expect(() => volumeCurve(benchmark({ phases }))).toThrow(InvalidRequestError);
  });

  it.each([[['taper']], [['recovery', 'taper']]] as PhaseName[][][])(
    'rejects a taper with no loaded week before it: %j',
    (phases) => {
      expect(() => volumeCurve(benchmark({ phases }))).toThrow(InvalidRequestError);
    },
  );

  it.each([0, -1])('rejects a start volume of %s', (startVolumeS) => {
    expect(() => volumeCurve(benchmark({ startVolumeS }))).toThrow(InvalidRequestError);
  });

  it.each(['leadIn', 'runWalk'] as const)('rejects %s weeks', (phase) => {
    expect(() => volumeCurve(benchmark({ phases: [phase, 'build'] }))).toThrow(InvalidRequestError);
  });
});

describe('preRaceKm', () => {
  const week = (index: number, phase: PhaseName, km: number, extra: Partial<Week> = {}): Week => ({
    index,
    startDate: addDays('2027-01-04', 7 * (index - 1)),
    phase,
    isCutback: false,
    plannedDurationS: km * 360,
    plannedDistanceM: km * 1000,
    sessions: [],
    ...extra,
  });

  it('is the last loaded week, rounded, skipping cutback and taper weeks', () => {
    const weeks = [
      week(1, 'base', 30),
      week(2, 'build', 40.4),
      week(3, 'build', 30, { isCutback: true }),
      week(4, 'taper', 20),
    ];
    expect(preRaceKm(weeks, 2, undefined)).toBe(40);
  });

  it('is at least the level default start volume', () => {
    const { defaultStartKm } = LEVEL_LIMITS[2];
    expect(preRaceKm([week(1, 'base', defaultStartKm - 5)], 2, undefined)).toBe(defaultStartKm);
  });

  it('is the level default start volume when no week is loaded', () => {
    const weeks = [week(0, 'leadIn', 50), week(1, 'recovery', 50)];
    expect(preRaceKm(weeks, 1, undefined)).toBe(LEVEL_LIMITS[1].defaultStartKm);
  });

  // A week timed in minutes plans no distance
  const timed = (index: number, minutes: number): Week => ({
    index,
    startDate: addDays('2027-01-04', 7 * (index - 1)),
    phase: 'base',
    isCutback: false,
    plannedDurationS: minutes * 60,
    sessions: [],
  });

  it('converts a week timed in minutes with the conversion pace', () => {
    // 300 minutes at 6:00 /km
    expect(preRaceKm([timed(1, 300)], 2, 360)).toBe(50);
  });

  it('throws for a week with no distance and no conversion pace', () => {
    expect(() => preRaceKm([timed(1, 300)], 2, undefined)).toThrow(PlanInvariantError);
  });

  it('never takes a race week as the volume built up to', () => {
    const race = { kind: 'race' } as Session;
    const weeks = [week(1, 'build', 40), week(2, 'build', 60, { sessions: [race] })];
    expect(preRaceKm(weeks, 2, undefined)).toBe(40);
  });
});
