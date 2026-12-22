import { RECORD_DISTANCES_M, distanceMetres } from '@openrun/engine';
import type { StandardDistance } from '@openrun/engine';
import type { NamedDistance } from './codes.js';

export const RACES: readonly StandardDistance[] = ['5k', '10k', 'half', 'marathon'];
// In the order of RECORD_DISTANCES_M
const RECORDS: readonly NamedDistance[] = ['1k', 'mile', ...RACES];

// The race over about this distance: a result typed as 21.1 km is of a half marathon
export const raceNear = (metres: number): StandardDistance | undefined =>
  RACES.find((d) => Math.abs(distanceMetres(d) - metres) < 50);

export function recordDistance(metres: number): NamedDistance {
  const record = RECORDS[RECORD_DISTANCES_M.indexOf(metres)];
  if (record === undefined) throw new Error(`Not a record distance: ${metres}`);
  return record;
}
