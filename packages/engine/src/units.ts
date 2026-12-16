import type { DistanceUnit } from './types.js';

export const MILE_M = 1609.344;

export function metresPer(unit: DistanceUnit): number {
  return unit === 'mi' ? MILE_M : 1000;
}
