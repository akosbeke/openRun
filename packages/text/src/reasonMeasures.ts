import { FEET_PER_METRE, metresPer } from '@plansays/engine';
import type { DistanceUnit } from '@plansays/engine';
import type { Format } from './format.js';

// The values of a reason, which the engine gives in km, °C and metres, in the runner's unit
export const reasonMeasures = (f: Format) => ({
  // 16.1 -> "16.1 km" or "10 mi"
  distance: (km: number, unit: DistanceUnit): string =>
    f.measure(f.trimmed(Math.round((km * 10000) / metresPer(unit)) / 10, 1), unit),
  heat: (celsius: number, unit: DistanceUnit): string =>
    unit === 'mi'
      ? f.temperature(Math.round((celsius * 9) / 5 + 32), 'F')
      : f.temperature(celsius, 'C'),
  altitude: (metres: number, unit: DistanceUnit): string =>
    unit === 'mi' ? f.elevation(metres * FEET_PER_METRE, 'ft') : f.elevation(metres, 'm'),
});
