import { addDays, WEEKDAYS } from './dates.js';
import { InvalidRequestError } from './errors.js';
import { benchmarkRequest } from './fixtures/requests.js';
import { generatePlan } from './generate.js';
import type {
  DistanceUnit,
  Level,
  PlanRequest,
  StandardDistance,
  Style,
  Weekday,
} from './types.js';

type RaceRequest = Extract<PlanRequest, { kind: 'race' }>;
const bench = benchmarkRequest() as RaceRequest;

const UNITS: readonly DistanceUnit[] = ['km', 'mi'];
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
interface PlanCell {
  readonly name: string;
  readonly req: PlanRequest;
}

function runnerOn(level: Level, days: readonly Weekday[]): PlanRequest['runner'] {
  return {
    ...bench.runner,
    level,
    runsPerWeek: days.length,
    availableDays: [...days],
    longRunDay: days.at(-1) as Weekday,
  };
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

// Race plans on two run days, the fewest a race plan takes
const TWO_DAY_SETS: readonly (readonly Weekday[])[] = [
  ['wed', 'sat'],
  ['tue', 'sun'],
  ['mon', 'thu'],
  // A Monday race's rest days take every run day of the week before it
  ['sat', 'sun'],
];
const twoDayCells: Cell[] = [];
for (const level of LEVELS)
  for (const days of TWO_DAY_SETS)
    for (const distance of DISTANCES)
      for (let weekday = 0; weekday < 7; weekday++)
        for (const volumeKm of [undefined, 25]) {
          const weeksOut = WEEKS_OUT[distance][1] as number;
          twoDayCells.push(
            request(level, days, distance, weeksOut, weekday, volumeKm, level > 2, 'balanced'),
          );
        }
// Two run days after run/walk weeks, with a stated longest run of 0 km or none
for (const level of LEVELS)
  for (const days of TWO_DAY_SETS)
    for (const distance of DISTANCES)
      for (let weekday = 0; weekday < 7; weekday++)
        for (const canRun of [0, 2, 10])
          for (const longestRunKm of [undefined, 0]) {
            const cell = request(
              level,
              days,
              distance,
              WEEKS_OUT[distance][2] as number,
              weekday,
              25,
              true,
              'comfortable',
              canRun,
            );
            twoDayCells.push({
              name: `${cell.name} from ${canRun} min, longest ${longestRunKm ?? 'no'} km`,
              req: {
                ...cell.req,
                runner: { ...cell.req.runner, injuryHistory: true },
                style: { volume: 'steady', difficulty: 'comfortable' },
                fitness: {
                  ...cell.req.fitness,
                  ...(longestRunKm === undefined ? {} : { longestRunKm }),
                },
              },
            });
          }

// A Monday or Tuesday race's rest days take some run days of the week before it
for (const level of LEVELS)
  for (const distance of DISTANCES)
    for (const weekday of [0, 1])
      for (const volumeKm of [undefined, 32])
        twoDayCells.push(
          request(
            level,
            ['fri', 'sat', 'sun'],
            distance,
            WEEKS_OUT[distance][1] as number,
            weekday,
            volumeKm,
            level > 2,
            'challenging',
          ),
        );

// Plans without a race, on the same runner shapes
const common = { strength: bench.strength, style: bench.style };
const CEILINGS_KM: readonly number[] = [5, 20, 40, 80, 150];
// Plans without a race also run on one or two days a week
const FEW_DAY_SETS: readonly (readonly Weekday[])[] = [...DAY_SETS, ['wed', 'sat'], ['sun']];
const BASE_WEEKS: readonly (number | undefined)[] = [undefined, 4, 10];

const runWalkCells: PlanCell[] = [];
for (const level of LEVELS)
  for (const days of FEW_DAY_SETS)
    for (const canRun of [undefined, 0, 2, 10, 25])
      for (const offset of [0, 3]) {
        runWalkCells.push({
          name: `L${level} ${days.join(',')} run/walk from ${canRun ?? 'no'} min, start +${offset}`,
          req: {
            ...common,
            kind: 'runWalk',
            startDate: addDays(bench.startDate, offset),
            runner: {
              ...runnerOn(level, days),
              ...(canRun === undefined ? {} : { canRunContinuouslyMinutes: canRun }),
            },
            fitness: { results: [] },
          },
        });
      }

const baseCells: PlanCell[] = [];
index = 0;
for (const level of LEVELS)
  for (const days of FEW_DAY_SETS)
    for (const volumeKm of VOLUMES_KM)
      for (const ceilingKm of CEILINGS_KM)
        for (const weeks of BASE_WEEKS)
          for (const withResult of [false, true])
            for (const volume of ['steady', 'progressive'] as const) {
              if (index++ % SAMPLE !== 0) continue;
              baseCells.push({
                name: [
                  `L${level}`,
                  days.join(','),
                  `${volumeKm ?? 'no'} km`,
                  `ceiling ${ceilingKm} km`,
                  weeks === undefined ? 'open-ended' : `${weeks} weeks`,
                  withResult ? '5K result' : 'no result',
                  volume,
                ].join(' '),
                req: {
                  ...common,
                  kind: 'base',
                  startDate: addDays(bench.startDate, index % 7),
                  runner: runnerOn(level, days),
                  fitness: {
                    results: withResult
                      ? [{ distanceM: 5000, timeS: 2400 - level * 150, date: '2026-11-15' }]
                      : [],
                    ...(volumeKm === undefined ? {} : { weeklyVolumeKm: volumeKm }),
                  },
                  style: { ...bench.style, volume },
                  base: { ceilingKm, ...(weeks === undefined ? {} : { weeks }) },
                },
              });
            }

const recoveryCells: PlanCell[] = [];
index = 0;
for (const level of LEVELS)
  for (const days of FEW_DAY_SETS)
    for (const distance of DISTANCES)
      for (let weekday = 0; weekday < 7; weekday++)
        for (const volumeKm of VOLUMES_KM)
          for (const withResult of [false, true]) {
            if (index++ % 7 !== 0) continue;
            const raceDate = addDays(bench.startDate, weekday);
            recoveryCells.push({
              name: [
                `L${level}`,
                days.join(','),
                `after a ${distance} on ${WEEKDAYS[weekday]}`,
                `${volumeKm ?? 'no'} km`,
                withResult ? '5K result' : 'no result',
              ].join(' '),
              req: {
                ...common,
                kind: 'recovery',
                startDate: addDays(raceDate, 1),
                runner: runnerOn(level, days),
                fitness: {
                  results: withResult
                    ? [{ distanceM: 5000, timeS: 2400 - level * 150, date: '2026-11-15' }]
                    : [],
                  ...(volumeKm === undefined ? {} : { weeklyVolumeKm: volumeKm }),
                },
                recoveringFrom: { distance, date: raceDate },
              },
            });
          }

function errorOf(req: PlanRequest): unknown {
  try {
    generatePlan(req);
  } catch (e) {
    return e;
  }
  return undefined;
}

function failures(cells: readonly (Cell | PlanCell)[]): string[] {
  return cells.flatMap(({ name, req }) =>
    UNITS.flatMap((unit) => {
      try {
        generatePlan({ ...req, unit });
        return [];
      } catch (e) {
        return [`${name} in ${unit}: ${String(e)}`];
      }
    }),
  );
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

  it('samples every level and day set for plans without a race', () => {
    for (const cells of [runWalkCells, baseCells, recoveryCells]) {
      for (const level of LEVELS) {
        expect(cells.some((c) => c.req.runner.level === level)).toBe(true);
      }
      for (const days of FEW_DAY_SETS) {
        expect(cells.some((c) => c.req.runner.availableDays.join() === days.join())).toBe(true);
      }
    }
    for (const weeks of BASE_WEEKS) {
      expect(baseCells.some((c) => c.req.kind === 'base' && c.req.base.weeks === weeks)).toBe(true);
    }
    for (const ceilingKm of CEILINGS_KM) {
      expect(
        baseCells.some((c) => c.req.kind === 'base' && c.req.base.ceilingKm === ceilingKm),
      ).toBe(true);
    }
    for (const day of WEEKDAYS) {
      expect(recoveryCells.some((c) => c.name.includes(`on ${day} `))).toBe(true);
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

    it('run/walk plans hold for every sampled runner shape', () => {
      expect(failures(runWalkCells.filter((c) => c.req.runner.level === level))).toEqual([]);
    });

    it('base plans hold for every sampled runner shape, open-ended or not', () => {
      expect(failures(baseCells.filter((c) => c.req.runner.level === level))).toEqual([]);
    });
  });

  it.each(DISTANCES)('%s plans hold on two run days a week', (distance) => {
    expect(failures(twoDayCells.filter((c) => c.req.race.distance === distance))).toEqual([]);
  });

  it('rejects a race plan on one run day a week with a typed request error', () => {
    for (const level of LEVELS)
      for (const distance of DISTANCES) {
        const { req } = request(
          level,
          ['sat'],
          distance,
          WEEKS_OUT[distance][1] as number,
          5,
          25,
          false,
          'balanced',
        );
        const e = errorOf(req);
        expect(e).toBeInstanceOf(InvalidRequestError);
        expect((e as InvalidRequestError).field).toBe('runner.runsPerWeek');
      }
  });

  it.each(DISTANCES)('recovery after a %s holds for every sampled runner shape', (distance) => {
    const cells = recoveryCells.filter(
      (c) => c.req.kind === 'recovery' && c.req.recoveringFrom.distance === distance,
    );
    expect(failures(cells)).toEqual([]);
  });
});
