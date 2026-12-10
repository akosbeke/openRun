import { addDays, WEEKDAYS } from './dates.js';
import { benchmarkRequest } from './fixtures/requests.js';
import { generatePlan } from './generate.js';
import type { Level, PlanRequest, StandardDistance, Style, Weekday } from './types.js';

type RaceRequest = Extract<PlanRequest, { kind: 'race' }>;
const bench = benchmarkRequest() as RaceRequest;

const LEVELS: readonly Level[] = [1, 2, 3, 4, 5];
const DISTANCES: readonly StandardDistance[] = ['5k', '10k', 'half', 'marathon'];
const WEEKS_OUT: Record<StandardDistance, readonly number[]> = {
  '5k': [8, 10, 14],
  '10k': [10, 12, 16],
  half: [12, 14, 18],
  marathon: [16, 18, 22],
};
// Run days, the last one being the long-run day
const DAY_SETS: readonly (readonly Weekday[])[] = [
  ['tue', 'thu', 'sat'],
  ['mon', 'wed', 'sun'],
  ['tue', 'fri', 'sun'],
  ['tue', 'thu', 'sat', 'mon'],
  ['tue', 'thu', 'sat', 'sun'],
  ['mon', 'wed', 'fri', 'sun'],
  ['mon', 'tue', 'thu', 'sat', 'sun'],
  ['mon', 'wed', 'thu', 'fri', 'sat'],
  ['mon', 'tue', 'wed', 'thu', 'sat', 'sun'],
  ['tue', 'wed', 'thu', 'fri', 'sun', 'sat'],
];
const VOLUMES_KM: readonly (number | undefined)[] = [undefined, 10, 25, 50, 80];
const DIFFICULTIES: readonly Style['difficulty'][] = ['comfortable', 'balanced', 'challenging'];
// Every SAMPLE-th cell of the full grid, so the suite stays fast while every value appears
const SAMPLE = 13;

interface Cell {
  readonly name: string;
  readonly req: RaceRequest;
}

function request(
  level: Level,
  days: readonly Weekday[],
  distance: StandardDistance,
  weeksOut: number,
  weekday: number,
  volumeKm: number | undefined,
  withResult: boolean,
  difficulty: Style['difficulty'],
  canRunContinuouslyMinutes?: number,
): Cell {
  // The race falls in week `weeksOut`, counted from the Monday start
  const date = addDays(bench.startDate, 7 * (weeksOut - 1) + weekday);
  const longRunDay = days.at(-1) as Weekday;
  return {
    name: [
      `L${level}`,
      days.join(','),
      `${distance} in week ${weeksOut} on ${WEEKDAYS[weekday]}`,
      `${volumeKm ?? 'no'} km`,
      withResult ? '5K result' : 'no result',
      difficulty,
      ...(canRunContinuouslyMinutes === undefined ? [] : ['run/walk']),
    ].join(' '),
    req: {
      ...bench,
      runner: {
        ...bench.runner,
        level,
        runsPerWeek: days.length,
        availableDays: [...days],
        longRunDay,
        ...(canRunContinuouslyMinutes === undefined ? {} : { canRunContinuouslyMinutes }),
      },
      fitness: {
        results: withResult
          ? [{ distanceM: 5000, timeS: 2400 - level * 150, date: '2026-11-15' }]
          : [],
        ...(volumeKm === undefined ? {} : { weeklyVolumeKm: volumeKm }),
      },
      style: { ...bench.style, difficulty },
      race: { date, distance, elevation: 'flat' },
    },
  };
}

const grid: Cell[] = [];
let index = 0;
for (const level of LEVELS)
  for (const days of DAY_SETS)
    for (const distance of DISTANCES)
      for (const weeksOut of WEEKS_OUT[distance])
        for (let weekday = 0; weekday < 7; weekday++)
          for (const volumeKm of VOLUMES_KM)
            for (const withResult of [false, true])
              for (const difficulty of DIFFICULTIES) {
                if (index++ % SAMPLE === 0) {
                  grid.push(
                    request(
                      level,
                      days,
                      distance,
                      weeksOut,
                      weekday,
                      volumeKm,
                      withResult,
                      difficulty,
                    ),
                  );
                }
              }
// Run/walk beginners on every day set and race weekday
for (const days of DAY_SETS)
  for (const distance of ['5k', '10k'] as const)
    for (let weekday = 0; weekday < 7; weekday++)
      grid.push(request(1, days, distance, 16, weekday, undefined, false, 'comfortable', 10));

function failures(cells: readonly Cell[]): string[] {
  return cells.flatMap(({ name, req }) => {
    try {
      generatePlan(req);
      return [];
    } catch (e) {
      return [`${name}: ${String(e)}`];
    }
  });
}

describe('generation matrix', () => {
  it('samples every value of every dimension', () => {
    expect(grid.length).toBeGreaterThan(9000);
    for (const level of LEVELS) expect(grid.some((c) => c.req.runner.level === level)).toBe(true);
    for (const days of DAY_SETS) {
      expect(grid.some((c) => c.req.runner.availableDays.join() === days.join())).toBe(true);
    }
    for (const day of WEEKDAYS) {
      expect(grid.some((c) => c.name.includes(`on ${day} `))).toBe(true);
    }
  });

  // Every valid request yields a plan that passes checkPlan; no typed errors are expected here
  describe.each(LEVELS)('level %i', (level) => {
    it.each(DISTANCES)('%s plans hold for every sampled runner shape', (distance) => {
      const cells = grid.filter(
        (c) => c.req.runner.level === level && c.req.race.distance === distance,
      );
      expect(failures(cells)).toEqual([]);
    });
  });
});
