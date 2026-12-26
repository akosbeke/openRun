import { InvalidRequestError, checkHrSetting } from '@plansays/engine';
import type { HrSetting, IsoDate } from '@plansays/engine';
import { describeError } from '@plansays/training';
import type { PlanStorage } from './planStore';

export const HR_KEY = 'plansays.hr';

export function loadHrSetting(storage: Pick<PlanStorage, 'getItem'>, today: IsoDate): HrSetting {
  const stored = storage.getItem(HR_KEY);
  if (stored === null) return {};
  try {
    return checkHrSetting(JSON.parse(stored), today);
  } catch (e) {
    if (e instanceof InvalidRequestError || e instanceof SyntaxError) {
      console.warn(`Ignoring the saved heart-rate setting: ${describeError(e)}`);
      return {};
    }
    throw e;
  }
}

export function saveHrSetting(storage: Pick<PlanStorage, 'setItem'>, setting: HrSetting): boolean {
  return storage.setItem(HR_KEY, JSON.stringify(setting));
}
