import { kphPer, metresPer } from '@openrun/engine';
import type { DistanceUnit } from '@openrun/engine';

// What the engine takes at most or at least, in the unit it is shown in. Rounded to the side that the
// engine takes

// Up to a tenth. The engine compares whole metres, so 2.5 mi (4023.36 m) is taken where the least is
// 4023 m
export const leastDistance = (metres: number, unit: DistanceUnit): number =>
  Math.ceil(((metres - 0.5) * 10) / metresPer(unit)) / 10;

export const mostDistance = (metres: number, unit: DistanceUnit): number =>
  Math.floor(metres / metresPer(unit));

// In whole seconds per km or mile
export const goalPaceLimits = (
  { fastSPerKm, slowSPerKm }: { readonly fastSPerKm: number; readonly slowSPerKm: number },
  unit: DistanceUnit,
): { fast: number; slow: number } => ({
  fast: Math.ceil(fastSPerKm * kphPer(unit)),
  slow: Math.floor(slowSPerKm * kphPer(unit)),
});

// In tenths of a km/h or mph
export const repSpeedLimits = (
  { minKph, maxKph }: { readonly minKph: number; readonly maxKph: number },
  unit: DistanceUnit,
): { least: number; most: number } => ({
  least: Math.ceil((minKph * 10) / kphPer(unit)) / 10,
  most: Math.floor((maxKph * 10) / kphPer(unit)) / 10,
});
