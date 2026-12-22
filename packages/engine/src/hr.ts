import { InvalidRequestError, UnknownFieldError } from './errors.js';
import { parseIsoDate } from './dates.js';
import {
  AGE_RANGE,
  HR_ZONES_FROM_LTHR,
  HR_ZONES_FROM_MAX,
  MAX_HR_AGE_BASE,
  MAX_HR_RANGE,
  REST_HR_RANGE,
  ZONE_LIMIT_RANGE,
} from './tables.js';
import type {
  Effort,
  HrSetting,
  HrZone,
  HrZones,
  IsoDate,
  ResolvedZones,
  Runner,
  ZoneLimits,
  ZoneRange,
} from './types.js';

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

const SETTING_FIELDS = ['birthDate', 'maxHr', 'restHr', 'limits'];

function checkBirthDate(birthDate: IsoDate): void {
  try {
    parseIsoDate(birthDate);
  } catch (e) {
    if (e instanceof InvalidRequestError)
      throw new InvalidRequestError('hr.birthDate', e.message, { code: 'birth-date' });
    throw e;
  }
}

function ageOn(birthDate: IsoDate, today: IsoDate): number {
  checkBirthDate(birthDate);
  const [by = 0, bm = 0, bd = 0] = birthDate.split('-').map(Number);
  const [ty = 0, tm = 0, td = 0] = today.split('-').map(Number);
  const age = ty - by - (tm < bm || (tm === bm && td < bd) ? 1 : 0);
  if (age < AGE_RANGE.min || age > AGE_RANGE.max) {
    throw new InvalidRequestError(
      'hr.birthDate',
      `birth date must give an age of ${AGE_RANGE.min}-${AGE_RANGE.max}, got ${age}`,
      { code: 'birth-date' },
    );
  }
  return age;
}

const isWholeIn = (n: unknown, range: { min: number; max: number }): n is number =>
  typeof n === 'number' && Number.isInteger(n) && n >= range.min && n <= range.max;

// A limit out of range is reported on itself, a rule between limits on hr.limits and the rule
// against the max on hr, the parent of both
function checkedLimits(v: unknown, maxHr: number | undefined): ZoneLimits {
  if (!Array.isArray(v) || v.length !== 4) {
    throw new InvalidRequestError('hr.limits', 'limits must be four numbers');
  }
  const bad = (v as unknown[]).findIndex((n) => !isWholeIn(n, ZONE_LIMIT_RANGE));
  if (bad !== -1) {
    throw new InvalidRequestError(
      `hr.limits[${bad}]`,
      `limit must be a whole number from ${ZONE_LIMIT_RANGE.min} to ${ZONE_LIMIT_RANGE.max}`,
      { code: 'zone-limit-range', params: ZONE_LIMIT_RANGE },
    );
  }
  const [a, b, c, d] = v as [number, number, number, number];
  if (!(a < b && b < c && c < d))
    throw new InvalidRequestError('hr.limits', 'limits must increase', { code: 'zones-order' });
  if (maxHr !== undefined && d >= maxHr) {
    throw new InvalidRequestError('hr', 'limits must stay below the max heart rate', {
      code: 'zones-above-max',
    });
  }
  return [a, b, c, d];
}

// Without `today`, the birth date's age is not checked: the edit does not touch it, or the day is
// not known
function checkSetting(v: unknown, today: IsoDate | undefined): HrSetting {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) {
    throw new InvalidRequestError('hr', 'hr must be an object');
  }
  const o = v as Record<string, unknown>;
  for (const key of Object.keys(o)) {
    if (!SETTING_FIELDS.includes(key)) {
      throw new UnknownFieldError(`hr.${key}`, `unknown field hr.${key}`);
    }
  }
  const out: { birthDate?: IsoDate; maxHr?: number; restHr?: number; limits?: ZoneLimits } = {};
  if (o.birthDate !== undefined) {
    if (typeof o.birthDate !== 'string') {
      throw new InvalidRequestError('hr.birthDate', 'birth date must be a YYYY-MM-DD date');
    }
    if (today === undefined) checkBirthDate(o.birthDate);
    else ageOn(o.birthDate, today);
    out.birthDate = o.birthDate;
  }
  if (o.maxHr !== undefined) {
    const m = o.maxHr;
    if (!isWholeIn(m, MAX_HR_RANGE)) {
      throw new InvalidRequestError(
        'hr.maxHr',
        `max heart rate must be a whole number from ${MAX_HR_RANGE.min} to ${MAX_HR_RANGE.max}`,
        { code: 'max-hr-range', params: MAX_HR_RANGE },
      );
    }
    out.maxHr = m;
  }
  if (o.restHr !== undefined) {
    if (!isWholeIn(o.restHr, REST_HR_RANGE)) {
      throw new InvalidRequestError(
        'hr.restHr',
        `resting heart rate must be a whole number from ${REST_HR_RANGE.min} to ${REST_HR_RANGE.max}`,
        { code: 'rest-hr-range', params: REST_HR_RANGE },
      );
    }
    out.restHr = o.restHr;
  }
  if (o.limits !== undefined) out.limits = checkedLimits(o.limits, out.maxHr);
  return out;
}

export function checkHrSetting(v: unknown, today: IsoDate): HrSetting {
  return checkSetting(v, today);
}

// A stored setting, read on any later day: its birth date is a day, whatever age it gives now
export function checkHrShape(v: unknown): HrSetting {
  return checkSetting(v, undefined);
}

export function resolveZones(
  setting: HrSetting,
  healthBirthDate: IsoDate | undefined,
  today: IsoDate,
): ResolvedZones | undefined {
  const birthDate = setting.birthDate ?? healthBirthDate;
  let maxHr: number;
  let maxHrFrom: ResolvedZones['maxHrFrom'];
  if (setting.maxHr !== undefined) {
    maxHr = setting.maxHr;
    maxHrFrom = 'set';
  } else if (birthDate !== undefined) {
    maxHr = MAX_HR_AGE_BASE - ageOn(birthDate, today);
    maxHrFrom = 'age';
  } else {
    return undefined;
  }
  if (setting.limits !== undefined) {
    return { maxHr, maxHrFrom, limits: setting.limits, limitsFrom: 'set' };
  }
  const [z1, z2, z3, z4] = HR_ZONES_FROM_MAX;
  const limit = ([, hi]: Fractions) => Math.round(hi * maxHr);
  return {
    maxHr,
    maxHrFrom,
    limits: [limit(z1), limit(z2), limit(z3), limit(z4)],
    limitsFrom: 'max',
  };
}

export function setMaxHr(setting: HrSetting, maxHr: number | undefined): HrSetting {
  return checkSetting({ birthDate: setting.birthDate, restHr: setting.restHr, maxHr }, undefined);
}

export function setRestHr(setting: HrSetting, restHr: number | undefined): HrSetting {
  return checkSetting({ ...setting, restHr }, undefined);
}

export function setZoneLimits(setting: HrSetting, limits: ZoneLimits | undefined): HrSetting {
  return checkSetting({ ...setting, limits }, undefined);
}

export function setBirthDate(
  setting: HrSetting,
  birthDate: IsoDate | undefined,
  today: IsoDate,
): HrSetting {
  // An age-derived max moves with the birth date, so edited limits would go stale; they are reset
  // to the defaults.
  const limits = setting.maxHr === undefined ? undefined : setting.limits;
  return checkSetting({ ...setting, birthDate, limits }, today);
}
