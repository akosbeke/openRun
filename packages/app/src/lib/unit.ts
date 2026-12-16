import { createContext, useContext } from 'react';
import { metresPer } from '@openrun/engine';
import type { DistanceUnit } from '@openrun/engine';
import type { PlanStorage } from './planStore';

export const UNIT_KEY = 'openrun.unit';

const MILE_REGIONS = ['US', 'GB', 'LR', 'MM'];

// Undefined until the runner has chosen one
export function loadUnit(storage: Pick<PlanStorage, 'getItem'>): DistanceUnit | undefined {
  const stored = storage.getItem(UNIT_KEY);
  return stored === 'km' || stored === 'mi' ? stored : undefined;
}

export function saveUnit(storage: Pick<PlanStorage, 'setItem'>, unit: DistanceUnit): boolean {
  return storage.setItem(UNIT_KEY, unit);
}

export function unitForRegion(region: string | undefined): DistanceUnit {
  return region !== undefined && MILE_REGIONS.includes(region) ? 'mi' : 'km';
}

export function toKm(value: number, unit: DistanceUnit): number {
  return (value * metresPer(unit)) / 1000;
}

// To two decimals, so a distance typed in either unit shows as typed
export function fromKm(km: number, unit: DistanceUnit): number {
  return Number(((km * 1000) / metresPer(unit)).toFixed(2));
}

export const UnitContext = createContext<DistanceUnit>('km');

export const useUnit = (): DistanceUnit => useContext(UnitContext);
