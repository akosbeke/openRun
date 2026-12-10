import { benchmarkRequest } from './fixtures/requests.js';
import { buildProfile } from './profile.js';
import type { Level, PlanRequest, RaceResult } from './types.js';

function withFitness(
  req: PlanRequest,
  results: readonly RaceResult[],
  level: Level = req.runner.level,
): PlanRequest {
  return { ...req, runner: { ...req.runner, level }, fitness: { ...req.fitness, results } };
}

function halfMarathonRequest(): PlanRequest {
  const req = benchmarkRequest();
  if (req.kind !== 'race') throw new Error('benchmark must be a race');
  return { ...req, race: { ...req.race, distance: 'half' } };
}

describe('buildProfile', () => {
  it('derives VDOT, paces and distance planning for the benchmark', () => {
    const { profile, warnings } = buildProfile(benchmarkRequest());
    expect(profile.vdot).toBeCloseTo(38.2, 1);
    expect(profile.vdotEstimated).toBe(false);
    expect(profile.planBy).toBe('distance');
    expect(Math.abs((profile.paces?.threshold ?? 0) - 317)).toBeLessThanOrEqual(5);
    expect(profile.conversionPace).toBeGreaterThan(profile.paces?.easyCeiling ?? Infinity);
    expect(warnings).toEqual([]);
  });

  it('keeps a conversion pace pinned in fitness, whatever the result', () => {
    const req = benchmarkRequest();
    const fast = { distanceM: 5000, timeS: 1200, date: '2026-11-20' };
    const { profile } = buildProfile({
      ...req,
      fitness: { ...req.fitness, results: [fast], conversionPace: 400 },
    });
    expect(profile.conversionPace).toBe(400);
    expect(profile.vdot).toBeGreaterThan(buildProfile(req).profile.vdot ?? Infinity);
  });

  it('uses the result closest to the goal distance', () => {
    const req = withFitness(halfMarathonRequest(), [
      { distanceM: 5000, timeS: 1500, date: '2026-11-15' },
      { distanceM: 21100, timeS: 6600, date: '2026-11-01' },
    ]);
    const half = buildProfile(
      withFitness(req, [{ distanceM: 21100, timeS: 6600, date: '2026-11-01' }]),
    );
    expect(buildProfile(req).profile.vdot).toBe(half.profile.vdot);
  });

  it('prefers the more recent result when distances are equally close', () => {
    const older = { distanceM: 10000, timeS: 3300, date: '2026-10-01' };
    const newer = { distanceM: 10000, timeS: 3120, date: '2026-11-15' };
    const expected = buildProfile(withFitness(benchmarkRequest(), [newer])).profile.vdot;
    expect(buildProfile(withFitness(benchmarkRequest(), [older, newer])).profile.vdot).toBe(
      expected,
    );
    expect(buildProfile(withFitness(benchmarkRequest(), [newer, older])).profile.vdot).toBe(
      expected,
    );
  });

  it('falls back to the level default VDOT and plans by time at level 2', () => {
    const { profile } = buildProfile(withFitness(benchmarkRequest(), [], 2));
    expect(profile.vdot).toBe(33);
    expect(profile.vdotEstimated).toBe(true);
    expect(profile.planBy).toBe('time');
  });

  it('plans by time when VDOT is below 30 even at a high level', () => {
    const slow = { distanceM: 5000, timeS: 2400, date: '2026-11-15' };
    const { profile } = buildProfile(withFitness(benchmarkRequest(), [slow], 4));
    expect(profile.vdot).toBeLessThan(30);
    expect(profile.planBy).toBe('time');
  });

  it('gives run/walk plans no VDOT or paces', () => {
    const base = benchmarkRequest();
    const { profile } = buildProfile({
      kind: 'runWalk',
      startDate: base.startDate,
      runner: base.runner,
      fitness: { results: [] },
      style: base.style,
      strength: base.strength,
    });
    expect(profile.vdot).toBeUndefined();
    expect(profile.paces).toBeUndefined();
    expect(profile.conversionPace).toBeUndefined();
    expect(profile.vdotEstimated).toBe(false);
    expect(profile.planBy).toBe('time');
    expect(profile.hrZones).toBeDefined();
  });

  it('warns when the result used is older than 84 days', () => {
    const old = { distanceM: 10000, timeS: 3120, date: '2026-08-15' };
    const { warnings } = buildProfile(withFitness(benchmarkRequest(), [old]));
    expect(warnings).toEqual([{ code: 'RESULT_OLD', params: { days: 100 } }]);
  });

  it('does not warn about an old result that was not used', () => {
    const old = { distanceM: 5000, timeS: 1500, date: '2026-08-15' };
    const used = { distanceM: 10000, timeS: 3120, date: '2026-11-15' };
    expect(buildProfile(withFitness(benchmarkRequest(), [old, used])).warnings).toEqual([]);
  });

  it('includes HR zones when age is given and omits them otherwise', () => {
    expect(buildProfile(benchmarkRequest()).profile.hrZones).toHaveLength(5);
    const req = benchmarkRequest();
    const runner = { ...req.runner };
    delete (runner as { age?: number }).age;
    expect(buildProfile({ ...req, runner }).profile.hrZones).toBeUndefined();
  });
});
