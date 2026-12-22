import { RECORD_DISTANCES_M, STANDARD_DISTANCES, distanceMetres } from '@openrun/engine';
import type { StandardDistance } from '@openrun/engine';
import type { NamedDistance } from './codes.js';

// In the order of RECORD_DISTANCES_M
const RECORDS: readonly NamedDistance[] = ['1k', 'mile', ...STANDARD_DISTANCES];

// The race over about this distance: a result typed as 21.1 km is of a half marathon
export const raceNear = (metres: number): StandardDistance | undefined =>
  STANDARD_DISTANCES.find((d) => Math.abs(distanceMetres(d) - metres) < 50);

export function recordDistance(metres: number): NamedDistance {
  const record = RECORDS[RECORD_DISTANCES_M.indexOf(metres)];
  if (record === undefined) throw new Error(`Not a record distance: ${metres}`);
  return record;
}
