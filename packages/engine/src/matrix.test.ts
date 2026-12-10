import { addDays, WEEKDAYS } from './dates.js';
import { EngineError, PlanInvariantError } from './errors.js';
import { benchmarkRequest } from './fixtures/requests.js';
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

describe('generation matrix', () => {
  it.each(cells)('$name passes every check or throws a request error', ({ req }) => {
    try {
      generatePlan(req);
    } catch (e) {
      expect(e).not.toBeInstanceOf(PlanInvariantError);
      expect(e).toBeInstanceOf(EngineError);
    }
  });
});
