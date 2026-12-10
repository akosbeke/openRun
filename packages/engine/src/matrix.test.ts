import { addDays, WEEKDAYS } from './dates.js';
import { EngineError, PlanInvariantError } from './errors.js';
import { benchmarkRequest } from './fixtures/requests.js';
import type { Rule } from './checks.js';
import { generatePlan } from './generate.js';
import type { Level, PlanRequest, StandardDistance } from './types.js';

type RaceRequest = Extract<PlanRequest, { kind: 'race' }>;
const bench = benchmarkRequest() as RaceRequest;

const WEEKS_OUT: Record<StandardDistance, number> = { '5k': 10, '10k': 12, half: 14, marathon: 18 };
const LEVELS: readonly Level[] = [1, 2, 3, 4, 5];

function request(
  level: Level,
  distance: StandardDistance,
  weekday: number,
  canRunContinuouslyMinutes?: number,
): RaceRequest {
  // The race falls in week N, counted from the Monday start
  const date = addDays(bench.startDate, 7 * (WEEKS_OUT[distance] - 1) + weekday);
  return {
    ...bench,
    runner: {
      ...bench.runner,
      level,
      ...(canRunContinuouslyMinutes === undefined ? {} : { canRunContinuouslyMinutes }),
    },
    fitness: { results: [] },
    race: { date, distance, elevation: 'flat' },
  };
}

const cells = LEVELS.flatMap((level) =>
  (Object.keys(WEEKS_OUT) as StandardDistance[]).flatMap((distance) =>
    WEEKDAYS.map((day, weekday) => ({
      name: `level ${level} ${distance} on ${day}`,
      req: request(level, distance, weekday),
    })),
  ),
);
cells.push(
  ...WEEKDAYS.map((day, weekday) => ({
    name: `run/walk beginner 5k on ${day}`,
    req: request(1, '5k', weekday, 10),
  })),
);

// Cells that still break a shape rule, by root cause (see task-15 report); each must still fail
// with its rule, so a fix shows up here and the entry is removed.
const RACE_TIME_IN_TAPER =
  'race time counted in a taper week that only holds about half the volume';
const EASY_FLOOR_IN_SMALL_WEEK = 'easy-run floor and 5-minute rounding exceed a very small week';
const TIME_TRIAL_IN_SMALL_WEEK = 'the fixed 5 km time trial is too big for a very small week';
const FOUR_RUNS_FOR_LEVEL_5 =
  'four runs a week cannot hold level-5 volume without a 3-hour easy run';
const KNOWN_GAPS: readonly [string, Rule, string, string][] = [
  ['level 1 5k', 'taper', 'tue wed', EASY_FLOOR_IN_SMALL_WEEK],
  ['level 1 5k', 'taper', 'fri sat sun', RACE_TIME_IN_TAPER],
  ['level 1 10k', 'longRunShare', 'mon tue wed', EASY_FLOOR_IN_SMALL_WEEK],
  ['level 1 10k', 'taper', 'thu fri sat sun', RACE_TIME_IN_TAPER],
  ['level 1 half', 'growth', 'mon tue wed thu fri sat sun', TIME_TRIAL_IN_SMALL_WEEK],
  ['level 1 marathon', 'taper', 'thu fri sat sun', RACE_TIME_IN_TAPER],
  ['level 2 half', 'taper', 'thu fri sat sun', RACE_TIME_IN_TAPER],
  ['level 2 marathon', 'taper', 'thu fri sat sun', RACE_TIME_IN_TAPER],
  ['level 3 half', 'taper', 'sun', RACE_TIME_IN_TAPER],
  ['level 3 marathon', 'taper', 'thu fri sat sun', RACE_TIME_IN_TAPER],
  ['level 4 marathon', 'taper', 'fri sat sun', RACE_TIME_IN_TAPER],
  ['level 5 5k', 'longRunCap', 'mon tue wed thu fri sat sun', FOUR_RUNS_FOR_LEVEL_5],
  ['level 5 10k', 'longRunCap', 'thu fri sat sun', FOUR_RUNS_FOR_LEVEL_5],
  ['level 5 half', 'longRunCap', 'mon tue wed thu fri sat sun', FOUR_RUNS_FOR_LEVEL_5],
  ['level 5 marathon', 'longRunCap', 'mon tue wed thu fri sat sun', FOUR_RUNS_FOR_LEVEL_5],
];
const knownGap = new Map(
  KNOWN_GAPS.flatMap(([cell, rule, days]) =>
    days.split(' ').map((day): [string, Rule] => [`${cell} on ${day}`, rule]),
  ),
);

describe('generation matrix', () => {
  it.each(cells)('$name passes every check or throws a request error', ({ name, req }) => {
    const gap = knownGap.get(name);
    try {
      generatePlan(req);
    } catch (e) {
      if (gap && e instanceof PlanInvariantError) {
        expect(e.rule).toBe(gap);
        return;
      }
      expect(e).not.toBeInstanceOf(PlanInvariantError);
      expect(e).toBeInstanceOf(EngineError);
      return;
    }
    expect(gap).toBeUndefined();
  });
});
