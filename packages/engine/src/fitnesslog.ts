import { InvalidRequestError } from './errors.js';
import { isoDate } from './operations.js';
import { fitnessBasis } from './profile.js';
import { MAX_FITNESS_ENTRIES, MAX_FITNESS_LABEL_LENGTH, VDOT_RANGE } from './tables.js';
import type { IsoDate, Plan, PlanKind, RaceResult } from './types.js';
import { PLAN_KINDS, array, num, object, oneOf, raceResult } from './validate.js';
import { predictRaceTimeS } from './vdot.js';

export type FitnessCause =
  | { readonly kind: 'plan'; readonly planKind: PlanKind } // a plan became current, or a seeded plan
  | { readonly kind: 'change'; readonly label: string; readonly changeId: string } // an applied change (HistoryEntry id)
  | { readonly kind: 'raceResult' }; // a goal-race result recalibrated the recovery

export interface FitnessEntry {
  readonly date: IsoDate;
  readonly vdot: number;
  readonly cause: FitnessCause;
  readonly basis?: RaceResult; // absent when estimated from level
  readonly seeded?: true;
}

export interface RaceEstimate {
  readonly distanceM: number;
  readonly timeS: number;
}

export const ESTIMATE_DISTANCES_M: readonly number[] = [5000, 10000, 21097.5, 42195];

const CAUSE_KINDS = [
  'plan',
  'change',
  'raceResult',
] as const satisfies readonly FitnessCause['kind'][];

export function raceEstimates(vdot: number): RaceEstimate[] {
  return ESTIMATE_DISTANCES_M.map((distanceM) => ({
    distanceM,
    timeS: predictRaceTimeS(vdot, distanceM),
  }));
}

export function fitnessEntry(
  plan: Plan,
  date: IsoDate,
  cause: FitnessCause,
): FitnessEntry | undefined {
  const { vdot, vdotEstimated } = plan.profile;
  if (vdot === undefined) return undefined;
  const basis = vdotEstimated ? undefined : fitnessBasis(plan.request);
  return { date, vdot, cause, ...(basis !== undefined && { basis }) };
}

function cause(v: unknown, path: string): FitnessCause {
  const kind = oneOf(object(v, path).kind, `${path}.kind`, CAUSE_KINDS);
  switch (kind) {
    case 'plan': {
      const c = object(v, path, ['kind', 'planKind']);
      return { kind, planKind: oneOf(c.planKind, `${path}.planKind`, PLAN_KINDS) };
    }
    case 'change': {
      const c = object(v, path, ['kind', 'label', 'changeId']);
      return {
        kind,
        label: nonEmpty(c.label, `${path}.label`, MAX_FITNESS_LABEL_LENGTH),
        changeId: nonEmpty(c.changeId, `${path}.changeId`),
      };
    }
    case 'raceResult':
      object(v, path, ['kind']);
      return { kind };
  }
}

function nonEmpty(v: unknown, path: string, maxLength = Infinity): string {
  if (typeof v !== 'string' || v === '')
    throw new InvalidRequestError(path, 'must be a non-empty string');
  if (v.length > maxLength) {
    throw new InvalidRequestError(path, `must be at most ${maxLength} characters`);
  }
  return v;
}

export function checkFitnessLog(v: unknown): FitnessEntry[] {
  const changeIds = new Set<string>();
  let previous: IsoDate | undefined;
  return array(v, 'fitness', MAX_FITNESS_ENTRIES).map((x, i) => {
    const p = `fitness[${i}]`;
    const e = object(x, p, ['date', 'vdot', 'cause', 'basis', 'seeded']);
    const date = isoDate(e.date, `${p}.date`);
    if (previous !== undefined && date < previous) {
      throw new InvalidRequestError(`${p}.date`, 'must not be before the previous entry');
    }
    previous = date;
    const c = cause(e.cause, `${p}.cause`);
    if (c.kind === 'change') {
      if (changeIds.has(c.changeId)) {
        throw new InvalidRequestError(`${p}.cause.changeId`, 'must not repeat');
      }
      changeIds.add(c.changeId);
    }
    if (e.seeded !== undefined && (e.seeded !== true || c.kind !== 'plan')) {
      throw new InvalidRequestError(`${p}.seeded`, 'must be true, and only on a plan entry');
    }
    if (c.kind === 'raceResult' && e.basis === undefined) {
      throw new InvalidRequestError(`${p}.basis`, 'is required for a race result');
    }
    return {
      date,
      vdot: num(e.vdot, `${p}.vdot`, VDOT_RANGE.min, VDOT_RANGE.max),
      cause: c,
      ...(e.basis !== undefined && { basis: raceResult(e.basis, `${p}.basis`) }),
      ...(e.seeded !== undefined && { seeded: true as const }),
    };
  });
}
