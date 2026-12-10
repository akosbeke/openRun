import { addDays, mondayOf } from './dates.js';
import { PlanTooLongError, PlanTooShortError } from './errors.js';
import { benchmarkRequest } from './fixtures/requests.js';
import { planCalendar, racePhases } from './phases.js';
import type { PlanRequest } from './types.js';

type RaceRequest = Extract<PlanRequest, { kind: 'race' }>;

function raceRequest(
  startDate: string,
  raceDate: string,
  distance: RaceRequest['race']['distance'],
): RaceRequest {
  const base = benchmarkRequest() as RaceRequest;
  return { ...base, startDate, race: { ...base.race, date: raceDate, distance } };
}

describe('planCalendar', () => {
  it('starts on the start date when it is a Monday', () => {
    const cal = planCalendar('2026-11-23', '2027-01-24');
    expect(cal.leadIn).toBeUndefined();
    expect(cal.weekStarts).toHaveLength(9);
    expect(cal.weekStarts[0]).toBe('2026-11-23');
    expect(cal.weekStarts[8]).toBe('2027-01-18');
  });

  it('adds a lead-in to the following Sunday for a mid-week start', () => {
    const cal = planCalendar('2026-11-25', '2027-01-24');
    expect(cal.leadIn).toEqual({ start: '2026-11-25', end: '2026-11-29' });
    expect(cal.weekStarts[0]).toBe('2026-11-30');
  });

  it('gives a one-day lead-in for a Sunday start', () => {
    const cal = planCalendar('2026-11-29', '2027-01-24');
    expect(cal.leadIn).toEqual({ start: '2026-11-29', end: '2026-11-29' });
    expect(cal.weekStarts[0]).toBe('2026-11-30');
  });
});

describe('racePhases', () => {
  it('lays out the benchmark as build 1-6, peak 7-8, taper 9', () => {
    const { phases, warnings } = racePhases(benchmarkRequest() as RaceRequest, 0);
    expect(phases).toEqual([
      { name: 'build', startWeek: 1, endWeek: 6 },
      { name: 'peak', startWeek: 7, endWeek: 8 },
      { name: 'taper', startWeek: 9, endWeek: 9 },
    ]);
    expect(warnings).toEqual([]);
  });

  it('rejects a 10K only 3 weeks out', () => {
    expect(() => racePhases(raceRequest('2027-01-04', '2027-01-24', '10k'), 0)).toThrow(
      PlanTooShortError,
    );
  });

  it('suggests a later start for a marathon 30 weeks out', () => {
    const req = raceRequest('2026-11-23', '2027-06-20', 'marathon');
    try {
      racePhases(req, 0);
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(PlanTooLongError);
      expect((e as PlanTooLongError).suggestedStartDate).toBe(
        addDays(mondayOf('2027-06-20'), -23 * 7),
      );
    }
  });

  it('rejects a race centuries away without walking its calendar', () => {
    const t = performance.now();
    expect(() => racePhases(raceRequest('2026-11-23', '9999-06-20', 'marathon'), 0)).toThrow(
      PlanTooLongError,
    );
    expect(performance.now() - t).toBeLessThan(50);
  });

  it('puts run/walk weeks first, then build, peak and taper', () => {
    const { phases, warnings } = racePhases(raceRequest('2026-11-23', '2027-01-31', '5k'), 5);
    expect(phases).toEqual([
      { name: 'runWalk', startWeek: 1, endWeek: 5 },
      { name: 'build', startWeek: 6, endWeek: 8 },
      { name: 'peak', startWeek: 9, endWeek: 9 },
      { name: 'taper', startWeek: 10, endWeek: 10 },
    ]);
    expect(warnings).toEqual([]);
  });

  it('suggests a run/walk plan when the run/walk weeks cannot fit', () => {
    const { warnings } = racePhases(raceRequest('2026-12-14', '2027-01-31', '5k'), 8);
    expect(warnings).toContainEqual({
      code: 'RUN_WALK_PLAN_SUGGESTED',
      params: { weeksNeeded: 8, weeksAvailable: 2 },
    });
  });

  it('warns when the plan is shorter than recommended', () => {
    const { warnings } = racePhases(raceRequest('2026-12-21', '2027-01-24', '10k'), 0);
    expect(warnings).toContainEqual({ code: 'PLAN_SHORT', params: { weeks: 5, recommended: 6 } });
  });

  it('uses the nearest standard distance for a custom distance', () => {
    const { phases } = racePhases(raceRequest('2026-11-23', '2027-01-24', { customM: 9000 }), 0);
    expect(phases.find((p) => p.name === 'taper')).toEqual({
      name: 'taper',
      startWeek: 9,
      endWeek: 9,
    });
  });
});
