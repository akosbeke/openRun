import { metresPer } from '@openrun/engine';
import type { DistanceUnit } from '@openrun/engine';

// A least distance in the unit, rounded up to a tenth that the engine takes. The engine compares
// whole metres, so 2.5 mi (4023.36 m) is taken where the least is 4023 m
export const leastDistance = (metres: number, unit: DistanceUnit): number =>
  Math.ceil(((metres - 0.5) * 10) / metresPer(unit)) / 10;
