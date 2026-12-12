import { daysBetween } from './dates.js';
import { ESTIMATED_VDOT_SPREAD, FORECAST_FULL_WEEKS, FORECAST_GAIN } from './tables.js';
import type { IsoDate, Level } from './types.js';
import { predictRaceTimeS } from './vdot.js';

export interface RaceForecastInput {
  readonly vdot: number;
  readonly estimated: boolean;
  readonly level: Level;
  readonly basisDate: IsoDate;
  readonly raceDate: IsoDate;
  readonly distanceM: number;
}

// Expected race-day range: today's VDOT plus the gain a runner at this level makes in the weeks
// left, widened when the starting fitness is only estimated.
export function raceForecast(input: RaceForecastInput): {
  fastS: number;
  slowS: number;
  weeks: number;
} {
  const { vdot, estimated, level, basisDate, raceDate, distanceM } = input;
  const { rateLow, rateHigh, maxGain } = FORECAST_GAIN[level];
  const weeks = Math.max(0, daysBetween(basisDate, raceDate) / 7);
  const effectiveWeeks =
    Math.min(weeks, FORECAST_FULL_WEEKS) + Math.max(0, weeks - FORECAST_FULL_WEEKS) / 2;
  const gainLow = Math.min(effectiveWeeks * rateLow, maxGain);
  const gainHigh = Math.min(effectiveWeeks * rateHigh, maxGain);
  const spread = estimated ? ESTIMATED_VDOT_SPREAD : 0;
  const fastS = Math.floor(predictRaceTimeS(vdot + gainHigh + spread, distanceM) / 10) * 10;
  let slowS = Math.ceil(predictRaceTimeS(vdot + gainLow - spread, distanceM) / 10) * 10;
  if (!estimated) slowS = Math.min(slowS, Math.round(predictRaceTimeS(vdot, distanceM)));
  return { fastS, slowS, weeks: Math.round(weeks) };
}
