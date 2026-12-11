import { addDays, mondayOf } from './dates.js';
import { PlanTooLongError, PlanTooShortError } from './errors.js';
import { benchmarkRequest } from './fixtures/requests.js';
import { nearestStandard, planCalendar, racePhases } from './phases.js';
import type { PhaseName, PlanRequest, StandardDistance } from './types.js';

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

// Plan lengths and phase layouts are pinned as literals on purpose, so a table change shows up here
describe('racePhases by distance', () => {
  const START = '2026-11-23';
  // The race on the Sunday of week n
  const inWeek = (n: number, distance: StandardDistance) =>
    raceRequest(START, addDays(START, 7 * (n - 1) + 6), distance);
  const layout = (lengths: [PhaseName, number][]) => {
    let week = 1;
    return lengths.map(([name, length]) => {
      const phase = { name, startWeek: week, endWeek: week + length - 1 };
      week += length;
      return phase;
    });
  };

  it.each([
    [
      '5k',
      10,
      0,
      [
        ['base', 3],
        ['build', 5],
        ['peak', 1],
        ['taper', 1],
      ],
    ],
    [
      'half',
      14,
      0,
      [
        ['base', 2],
        ['build', 8],
        ['peak', 2],
        ['taper', 2],
      ],
    ],
    [
      'marathon',
      18,
      0,
      [
        ['base', 3],
        ['build', 9],
        ['peak', 3],
        ['taper', 3],
      ],
    ],
    [
      'half',
      14,
      8,
      [
        ['runWalk', 7],
        ['build', 3],
        ['peak', 2],
        ['taper', 2],
      ],
    ],
  ] as [StandardDistance, number, number, [PhaseName, number][]][])(
    'lays out a %s in %i weeks after %i run/walk weeks',
    (distance, weeks, runWalk, lengths) => {
      expect(racePhases(inWeek(weeks, distance), runWalk).phases).toEqual(layout(lengths));
    },
  );

  it('keeps five build and peak weeks of a half when run/walk weeks do not fit', () => {
    expect(racePhases(inWeek(14, 'half'), 8).warnings).toContainEqual({
      code: 'RUN_WALK_PLAN_SUGGESTED',
      params: { weeksNeeded: 8, weeksAvailable: 7 },
    });
  });

  it.each([
    ['5k', 4, 6, 16],
    ['10k', 4, 6, 18],
    ['half', 6, 8, 20],
    ['marathon', 8, 12, 24],
  ] as const)(
    'accepts a %s from %i weeks, without a warning from %i, up to %i',
    (d, floor, min, max) => {
      expect(() => racePhases(inWeek(floor - 1, d), 0)).toThrow(PlanTooShortError);
      expect(racePhases(inWeek(floor, d), 0).warnings).toContainEqual({
        code: 'PLAN_SHORT',
        params: { weeks: floor, recommended: min },
      });
      expect(racePhases(inWeek(min - 1, d), 0).warnings).toContainEqual({
        code: 'PLAN_SHORT',
        params: { weeks: min - 1, recommended: min },
      });
      expect(racePhases(inWeek(min, d), 0).warnings).toEqual([]);
      expect(racePhases(inWeek(max, d), 0).warnings).toEqual([]);
      const tooLong = inWeek(max + 1, d);
      try {
        racePhases(tooLong, 0);
        expect.unreachable();
      } catch (e) {
        expect(e).toBeInstanceOf(PlanTooLongError);
        expect((e as PlanTooLongError).suggestedStartDate).toBe(
          addDays(mondayOf(tooLong.race.date), -(max - 1) * 7),
        );
      }
    },
  );

  it('rounds a custom distance halfway between two standards up to the longer one', () => {
    expect(nearestStandard({ customM: 7500 })).toBe('10k');
  });
});
