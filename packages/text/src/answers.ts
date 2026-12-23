import { STANDARD_DISTANCES, distanceMetres, metresPer } from '@plansays/engine';
import type { Distance, DistanceUnit } from '@plansays/engine';
import type { Format } from './format.js';

// The answers a plan is built from, for the lines that say them

// "Level 4, age 35, no injuries in the last year."
export function factLine(facts: readonly string[]): string {
  const line = facts.join(', ');
  return `${line.charAt(0).toUpperCase()}${line.slice(1)}.`;
}

// As the runner typed it, to two decimals
export const typedDistance =
  (f: Format) =>
  (km: number, unit: DistanceUnit): string =>
    f.measure(f.trimmed((km * 1000) / metresPer(unit), 2), unit);

// The distance of a result as a distance of setup: a standard one, else its own length
export const resultDistance = (metres: number): Distance =>
  STANDARD_DISTANCES.find((d) => distanceMetres(d) === metres) ?? { customM: metres };
