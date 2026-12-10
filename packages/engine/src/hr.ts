import { InvalidRequestError } from './errors.js';
import { HR_ZONES_FROM_LTHR, HR_ZONES_FROM_MAX, MAX_HR_AGE_BASE } from './tables.js';
import type { Effort, HrZone, HrZones, Runner, ZoneRange } from './types.js';

export const HR_ZONE_FOR_EFFORT: Record<Effort, HrZone> = { 1: 1, 2: 2, 3: 3, 4: 4, 5: 5 };

function positive(field: string, value: number): number {
  if (!(Number.isFinite(value) && value > 0)) {
    throw new InvalidRequestError(field, `${field} must be positive, got ${value}`);
  }
  return value;
}

type Fractions = readonly [number, number];
type FractionTable = readonly [Fractions, Fractions, Fractions, Fractions, Fractions];

function zonesFrom(table: FractionTable, base: number): HrZones {
  const zone = ([lo, hi]: Fractions): ZoneRange => ({
    min: Math.round(lo * base),
    max: Math.round(hi * base),
  });
  return [zone(table[0]), zone(table[1]), zone(table[2]), zone(table[3]), zone(table[4])];
}

export function hrZones(runner: Runner): HrZones | undefined {
  if (runner.hrZones !== undefined) return runner.hrZones;
  if (runner.lthr !== undefined) {
    return zonesFrom(HR_ZONES_FROM_LTHR, positive('runner.lthr', runner.lthr));
  }
  if (runner.maxHr !== undefined) {
    return zonesFrom(HR_ZONES_FROM_MAX, positive('runner.maxHr', runner.maxHr));
  }
  if (runner.age !== undefined) {
    return zonesFrom(HR_ZONES_FROM_MAX, MAX_HR_AGE_BASE - positive('runner.age', runner.age));
  }
  return undefined;
}
