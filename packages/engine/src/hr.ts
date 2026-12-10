import { InvalidRequestError } from './errors.js';
import { HR_ZONES_FROM_LTHR, HR_ZONES_FROM_MAX } from './tables.js';
import type { Effort, HrZone, HrZones, Runner } from './types.js';

export const HR_ZONE_FOR_EFFORT: Record<Effort, HrZone> = { 1: 1, 2: 2, 3: 3, 4: 4, 5: 5 };

function positive(field: string, value: number): number {
  if (!(value > 0) || !Number.isFinite(value)) {
    throw new InvalidRequestError(field, `${field} must be positive, got ${value}`);
  }
  return value;
}

function zonesFrom(table: readonly (readonly [number, number])[], base: number): HrZones {
  const [z1, z2, z3, z4, z5] = table.map(([lo, hi]) => ({
    min: Math.round(lo * base),
    max: Math.round(hi * base),
  }));
  return [z1, z2, z3, z4, z5] as unknown as HrZones;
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
    return zonesFrom(HR_ZONES_FROM_MAX, 220 - positive('runner.age', runner.age));
  }
  return undefined;
}
