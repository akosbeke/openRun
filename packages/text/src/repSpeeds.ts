import type { DistanceUnit, PlannedRep } from '@plansays/engine';
import type { Format } from './format.js';

type Band = PlannedRep['band'];

// "12.5–13.4 km/h", or one speed when both show the same
export const speedRange =
  (f: Format) =>
  (from: number, to: number, unit: DistanceUnit): string => {
    const speeds = [...new Set([from, to])].map((kph) => f.speedNumber(kph, unit));
    return f.measure(speeds.join('–'), f.speedUnit(unit));
  };

// The band as paces, the fastest first
export const paceTarget =
  (f: Format) =>
  ({ minKph, maxKph }: Band, unit: DistanceUnit): string =>
    `${f.pace(3600 / maxKph, unit)}–${f.pace(3600 / minKph, unit)}`;
