import { createContext, useContext } from 'react';
import { Capacitor } from '@capacitor/core';
import { AppSettings } from '@openrun/capacitor-watch';
import { InvalidRequestError, changeUnit, metresPer, problemOf, unitOn } from '@openrun/engine';
import type { DistanceUnit, IsoDate, Plan } from '@openrun/engine';
import { changeMondays } from './dates';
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

// The unit the app starts in until one is chosen: the phone's region setting, or the region of the
// browser's language
export async function deviceUnit(): Promise<DistanceUnit> {
  try {
    const { region } = Capacitor.isNativePlatform()
      ? await AppSettings.region()
      : new Intl.Locale(navigator.language);
    return unitForRegion(region);
  } catch (e) {
    console.error('Could not read the region of this device', e);
    return 'km';
  }
}

// Whether the plan is still in the other unit and has weeks left to re-plan in this one. Tries the
// change, as a plan with only its race left has nothing to re-plan. Any other refusal counts as
// true, so the sheet can say why
export function planCanFollow(
  plan: Plan,
  unit: DistanceUnit,
  today: IsoDate,
  pendingIds: readonly string[],
): boolean {
  const from = changeMondays(plan, today, pendingIds)[0];
  const last = plan.weeks.at(-1);
  if (from === undefined || last === undefined) return false;
  if (plan.profile.planBy !== 'distance' || unitOn(plan, last.startDate) === unit) return false;
  try {
    changeUnit(plan, { from, unit }, today, pendingIds);
    return true;
  } catch (e) {
    if (e instanceof InvalidRequestError) {
      const { code } = problemOf(e);
      return code !== 'changes-nothing' && code !== 'no-effect';
    }
    throw e;
  }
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
