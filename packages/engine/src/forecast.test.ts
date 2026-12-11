import { benchmarkRequest } from './fixtures/requests.js';
import { explain } from './explain.js';
import { raceForecast } from './forecast.js';
import { generatePlan } from './generate.js';
import { FORECAST_GAIN } from './tables.js';
import type { IsoDate, Level, PlanRequest, RaceSession, Reason } from './types.js';
import { predictRaceTimeS } from './vdot.js';

const addWeeks = (date: IsoDate, weeks: number): IsoDate =>
  new Date(Date.parse(date) + weeks * 7 * 86_400_000).toISOString().slice(0, 10);

const BASIS: IsoDate = '2026-01-05';
function forecast(
  weeks: number,
  over: { vdot?: number; level?: Level; estimated?: boolean } = {},
): ReturnType<typeof raceForecast> {
  return raceForecast({
    vdot: over.vdot ?? 38,
    estimated: over.estimated ?? false,
    level: over.level ?? 4,
    basisDate: BASIS,
    raceDate: addWeeks(BASIS, weeks),
    distanceM: 10000,
  });
}

function raceOf(req: PlanRequest): RaceSession {
  const race = generatePlan(req)
    .weeks.flatMap((w) => w.sessions)
    .find((s): s is RaceSession => s.kind === 'race');
  if (!race) throw new Error('no race session');
  return race;
}

type RaceReq = Extract<PlanRequest, { kind: 'race' }>;
const bench = (): RaceReq => benchmarkRequest() as RaceReq;

describe('race forecast', () => {
  it('stops gaining at the level cap', () => {
    expect(forecast(30).fastS).toBe(forecast(60).fastS);
  });

  it('counts weeks past 12 at half rate', () => {
    const { rateLow } = FORECAST_GAIN[3]; // the high rate hits the level cap by then
    const expected = Math.ceil(predictRaceTimeS(38 + 14 * rateLow, 10000) / 10) * 10;
    expect(forecast(16, { level: 3 }).slowS).toBe(expected);
  });

  it('gives newer runners a larger expected gain', () => {
    expect(forecast(10, { level: 1 }).fastS).toBeLessThan(forecast(10, { level: 5 }).fastS);
  });

  it('widens the range when the start is estimated', () => {
    const known = forecast(10);
    const estimated = forecast(10, { estimated: true });
    expect(estimated.fastS).toBeLessThan(known.fastS);
    expect(estimated.slowS).toBeGreaterThan(known.slowS);
  });

  it('rounds both ends to 10 seconds', () => {
    const { fastS, slowS } = forecast(9);
    expect(fastS % 10).toBe(0);
    expect(slowS % 10).toBe(0);
  });

  it('never puts the slow end behind today for a real result', () => {
    const { slowS } = forecast(0);
    expect(slowS).toBeLessThanOrEqual(Math.round(predictRaceTimeS(38, 10000)));
  });

  it('spans at most 8 minutes for a level-3 10K with no result', () => {
    const req = bench();
    const race = raceOf({
      ...req,
      runner: { ...req.runner, level: 3 },
      fitness: { ...req.fitness, results: [] },
    });
    const { fastS, slowS } = race.forecast as NonNullable<RaceSession['forecast']>;
    expect(slowS - fastS).toBeLessThanOrEqual(480);
  });

  it('counts weeks from a result dated before the plan start', () => {
    const req = bench();
    const planWeeks = (Date.parse(req.race.date) - Date.parse(req.startDate)) / (7 * 86_400_000);
    const result = { distanceM: 10000, timeS: 3120, date: addWeeks(req.startDate, -4) };
    const race = raceOf({ ...req, fitness: { ...req.fitness, results: [result] } });
    expect(weeksOf(race)).toBe(Math.round(planWeeks + 4));
  });

  it('counts weeks from the result closest to the race distance', () => {
    const req = bench();
    const race = raceOf({
      ...req,
      race: { ...req.race, distance: 'marathon' },
      fitness: {
        ...req.fitness,
        results: [
          { distanceM: 5000, timeS: 1500, date: '2026-11-20' },
          { distanceM: 21097.5, timeS: 6600, date: '2026-09-27' },
        ],
      },
    });
    const days = (Date.parse(req.race.date) - Date.parse('2026-09-27')) / 86_400_000;
    expect(weeksOf(race)).toBe(Math.round(days / 7));
  });

  it('explains the forecast on the race session', () => {
    const race = raceOf(bench());
    const reason = race.why.find(
      (r): r is Extract<Reason, { code: 'RACE_FORECAST' }> => r.code === 'RACE_FORECAST',
    );
    expect(reason).toBeDefined();
    const weeks = (reason as { params: { weeks: number } }).params.weeks;
    expect(explain(reason as Reason)).toContain(`${weeks} weeks`);
  });
});

function weeksOf(race: RaceSession): number {
  const reason = race.why.find((r) => r.code === 'RACE_FORECAST') as
    { params: { weeks: number } } | undefined;
  if (!reason) throw new Error('no forecast reason');
  return reason.params.weeks;
}
