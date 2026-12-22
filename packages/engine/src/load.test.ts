import { describe, expect, it } from 'vitest';
import { benchmarkRequest } from './fixtures/requests.js';
import { ACTIVITY_TYPES } from './activityrecord.js';
import { activityLoad, effortLoad, runLoad, trimp } from './load.js';
import { buildProfile } from './profile.js';
import { ACTIVITY_METS, DEFAULT_REST_HR } from './tables.js';
import type { Effort, Profile, RunSession, Step } from './types.js';

const { profile } = buildProfile(benchmarkRequest());

const timeStep = (seconds: number, effort: Effort, kind: Step['kind'] = 'run'): Step => ({
  kind,
  goal: { type: 'time', seconds },
  target: { effort },
});

const run = (over: Partial<RunSession>): RunSession => ({
  kind: 'run',
  id: 'r',
  date: '2026-12-01',
  templateId: 'easy',
  nameId: 'easy',
  purpose: 'aerobic',
  quality: false,
  effort: 2,
  why: [],
  estimatedDurationS: 0,
  blocks: [],
  ...over,
});

const hike = (durationS: number, avgHr?: number) => ({
  type: 'hike' as const,
  durationS,
  ...(avgHr === undefined ? {} : { avgHr }),
});

describe('trimp', () => {
  it('of 60 min at full reserve is 60 × 0.64 × e^1.92', () => {
    expect(trimp(60, 1)).toBeCloseTo(60 * 0.64 * Math.exp(1.92), 4);
  });

  it('of 0 reserve is 0', () => {
    expect(trimp(60, 0)).toBe(0);
  });
});

describe('activityLoad', () => {
  it('uses the heart-rate reserve for a hike with heart rate', () => {
    expect(activityLoad(hike(10800, 125), { maxHr: 190, restHr: 60 }, 50)).toBeCloseTo(
      trimp(180, 0.5),
      6,
    );
  });

  it('falls back to the activity type when max heart rate is not above rest', () => {
    const load = activityLoad(hike(3600, 100), { maxHr: 100, restHr: 100 }, 50);
    expect(Number.isFinite(load)).toBe(true);
    expect(load).toBe(activityLoad(hike(3600, 100), {}, 50));
  });

  it('stays finite when max heart rate is just above rest', () => {
    expect(activityLoad(hike(3600, 140), { maxHr: 61, restHr: 60 }, 50)).toBeCloseTo(
      trimp(60, 1),
      6,
    );
  });

  it('clamps an average at or below rest to 0 and above max to 1', () => {
    expect(activityLoad(hike(3600, 55), { maxHr: 190, restHr: 60 }, 50)).toBe(0);
    expect(activityLoad(hike(3600, 60), { maxHr: 190, restHr: 60 }, 50)).toBe(0);
    expect(activityLoad(hike(3600, 210), { maxHr: 190, restHr: 60 }, 50)).toBeCloseTo(
      trimp(60, 1),
      6,
    );
  });

  it('uses the default resting HR when none is set', () => {
    const maxHr = 190;
    const avg = 125;
    const x = (avg - DEFAULT_REST_HR) / (maxHr - DEFAULT_REST_HR);
    expect(activityLoad(hike(3600, avg), { maxHr }, 50)).toBeCloseTo(trimp(60, x), 6);
  });

  it('uses the MET value and the VDOT for a hike without heart rate', () => {
    const x = (ACTIVITY_METS.hike - 1) / (50 / 3.5 - 1);
    expect(ACTIVITY_METS.hike).toBe(6);
    expect(activityLoad(hike(7200), { maxHr: 190, restHr: 60 }, 50)).toBeCloseTo(trimp(120, x), 6);
  });

  it('uses the default VO2max on the MET path without a VDOT', () => {
    const load = activityLoad(hike(7200), {}, undefined);
    expect(Number.isFinite(load)).toBe(true);
    expect(load).toBeGreaterThan(0);
  });

  it('takes the MET path for an activity with heart rate but no max HR', () => {
    expect(activityLoad(hike(7200, 140), { restHr: 60 }, 50)).toBeCloseTo(
      activityLoad(hike(7200), {}, 50),
      6,
    );
  });

  it('gives a 3 h hike without heart rate a load comparable with a 2 h long run', () => {
    const vdot = 45;
    const longRun = effortLoad(2, 7200, vdot);
    const ratio = activityLoad(hike(10800), {}, vdot) / longRun;
    expect(ratio).toBeGreaterThan(0.6);
    expect(ratio).toBeLessThan(1.6);
  });

  it.each(ACTIVITY_TYPES)('has a MET value for %s', (type) => {
    expect(ACTIVITY_METS[type]).toBeGreaterThan(0);
  });
});

describe('effortLoad', () => {
  it('rises at every effort from 1 to 5', () => {
    const loads = ([1, 2, 3, 4, 5] as const).map((e) => effortLoad(e, 3600, 50));
    loads.slice(1).forEach((load, i) => expect(load).toBeGreaterThan(loads[i] ?? Infinity));
  });

  it('gives an easy 60 min run less load than a 60 min threshold run', () => {
    expect(effortLoad(2, 3600, 50)).toBeLessThan(effortLoad(4, 3600, 50));
  });

  it('is finite and positive without a VDOT', () => {
    const load = effortLoad(2, 3600, undefined);
    expect(Number.isFinite(load)).toBe(true);
    expect(load).toBeGreaterThan(0);
  });

  it('never goes negative for a recovery effort at a high VDOT', () => {
    expect(effortLoad(1, 3600, 85)).toBeGreaterThanOrEqual(0);
  });
});

describe('runLoad', () => {
  const recover = timeStep(120, 1, 'recover');
  const session = run({
    warmup: timeStep(600, 2),
    blocks: [{ repeat: 3, steps: [timeStep(480, 4), recover] }],
    cooldown: timeStep(600, 2),
  });

  it("sums its steps' loads", () => {
    const vdot = profile.vdot;
    const expected =
      effortLoad(2, 600, vdot) * 2 + 3 * (effortLoad(4, 480, vdot) + effortLoad(1, 120, vdot));
    expect(runLoad(session, profile)).toBeCloseTo(expected, 6);
  });

  it('is finite for a run/walk profile without a VDOT', () => {
    const runWalk: Profile = { vdotEstimated: false, planBy: 'time' };
    const load = runLoad(session, runWalk);
    expect(Number.isFinite(load)).toBe(true);
    expect(load).toBeGreaterThan(0);
  });

  it('is 0 for a run with no steps', () => {
    expect(runLoad(run({}), profile)).toBe(0);
  });
});
