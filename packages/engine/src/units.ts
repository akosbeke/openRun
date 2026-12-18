import type { DistanceUnit } from './types.js';

export const MILE_M = 1609.344;
export const FEET_PER_METRE = 3.28084;
// Speeds (km/h) a rep can be logged at. Here and not in tables.ts, which imports this file.
export const REP_KPH_RANGE = { min: 3, max: 25 } as const;

export function metresPer(unit: DistanceUnit): number {
  return unit === 'mi' ? MILE_M : 1000;
}

// One km/h or mph, in km/h
export function kphPer(unit: DistanceUnit): number {
  return metresPer(unit) / 1000;
}

// Moves a speed by tenths of the unit's km/h or mph, from its nearest tenth
export function stepSpeed(kph: number, tenths: number, unit: DistanceUnit): number {
  const perTenth = kphPer(unit) / 10;
  const min = Math.ceil(REP_KPH_RANGE.min / perTenth);
  const max = Math.floor(REP_KPH_RANGE.max / perTenth);
  const stepped = Math.round(kph / perTenth) + tenths;
  return (Math.min(max, Math.max(min, stepped)) / 10) * kphPer(unit);
}
