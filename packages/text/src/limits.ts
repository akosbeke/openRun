import { ceilingF, ceilingFt, floorF, floorFt, kphPer, metresPer } from '@openrun/engine';
import type { DistanceUnit } from '@openrun/engine';
import type { Format } from './format.js';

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

type Limits = { readonly least: string; readonly most: string };

// The limits as a runner reads them
export const limitTexts = (f: Format) => ({
  atMost: (metres: number, unit: DistanceUnit): string =>
    f.measure(f.trimmed(mostDistance(metres, unit), 0), unit),
  atLeast: (metres: number, unit: DistanceUnit): string =>
    f.measure(f.trimmed(leastDistance(metres, unit), 1), unit),
  // "16 °C" and "50 °C"
  heat: (minC: number, maxC: number, unit: DistanceUnit): Limits =>
    unit === 'mi'
      ? { least: f.temperature(floorF(minC), 'F'), most: f.temperature(ceilingF(maxC), 'F') }
      : { least: f.temperature(minC, 'C'), most: f.temperature(maxC, 'C') },
  // The unit once: "1,001" and "5,000 m"
  altitude: (minM: number, maxM: number, unit: DistanceUnit): Limits =>
    unit === 'mi'
      ? { least: f.whole(floorFt(minM)), most: f.elevation(ceilingFt(maxM), 'ft') }
      : { least: f.whole(minM), most: f.elevation(maxM, 'm') },
});
