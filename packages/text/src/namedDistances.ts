import { MILE_M, RECORD_DISTANCES_M, STANDARD_DISTANCES, distanceMetres } from '@plansays/engine';
import type { DistanceUnit, StandardDistance } from '@plansays/engine';
import type { NamedDistance } from './codes.js';
import type { Format } from './format.js';

// In the order of RECORD_DISTANCES_M
const RECORDS: readonly NamedDistance[] = ['1k', 'mile', ...STANDARD_DISTANCES];

// name: as the runner typed it
export type NamedRace = { readonly distanceM: number; readonly name?: string };

// The standard race over this distance, which a tool gives in whole metres
export const standardRace = (metres: number): StandardDistance | undefined =>
  STANDARD_DISTANCES.find((d) => Math.round(distanceMetres(d)) === Math.round(metres));

// A tune-up can also be over a mile
export const tuneUpDistance = (metres: number): StandardDistance | 'mile' | undefined =>
  Math.round(metres) === Math.round(MILE_M) ? 'mile' : standardRace(metres);

// Where the names of 5K and 10K are in km: "10 km-es verseny" and "Wettkampf über 10 km" have their
// length for a runner in km, "Félmaraton" and "Halbmarathon" do not
export const raceNameHasLength = ({ distanceM }: NamedRace, unit: DistanceUnit): boolean => {
  const race = standardRace(distanceM);
  return race === undefined || (unit === 'km' && race !== 'half' && race !== 'marathon');
};

// The race over about this distance: a result typed as 21.1 km is of a half marathon
const raceNear = (metres: number): StandardDistance | undefined =>
  STANDARD_DISTANCES.find((d) => Math.abs(distanceMetres(d) - metres) < 50);

// Its name, or the distance where it is none of these
export const nameOrDistance =
  (f: Format, names: Record<StandardDistance, string>) =>
  (metres: number, unit: DistanceUnit): string => {
    const race = raceNear(metres);
    return race ? names[race] : f.distance(metres, unit);
  };

export function recordDistance(metres: number): NamedDistance {
  const record = RECORDS[RECORD_DISTANCES_M.indexOf(metres)];
  if (record === undefined) throw new Error(`Not a record distance: ${metres}`);
  return record;
}
