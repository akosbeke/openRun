import { daysBetween } from './dates.js';
import { hrZones } from './hr.js';
import {
  CONVERSION_PACE_FRACTION,
  DEFAULT_GOAL_DISTANCE_M,
  LEVEL_LIMITS,
  PLAN_BY_TIME_MAX_LEVEL,
  PLAN_BY_TIME_VDOT_BELOW,
  RESULT_OLD_DAYS,
} from './tables.js';
import type { PlanRequest, Profile, RaceResult, Reason } from './types.js';
import { distanceMetres, paceAtFraction, paceZones, vdotFromResult } from './vdot.js';

export function goalDistanceM(req: PlanRequest): number {
  return req.kind === 'race' ? distanceMetres(req.race.distance) : DEFAULT_GOAL_DISTANCE_M;
}

function closestResult(results: readonly RaceResult[], goalM: number): RaceResult | undefined {
  return results.reduce<RaceResult | undefined>((best, r) => {
    if (!best) return r;
    const diff = Math.abs(r.distanceM - goalM) - Math.abs(best.distanceM - goalM);
    return diff < 0 || (diff === 0 && r.date > best.date) ? r : best;
  }, undefined);
}

// The result the plan's fitness comes from: the one closest to the goal distance
export function fitnessBasis(req: PlanRequest): RaceResult | undefined {
  return req.kind === 'runWalk'
    ? undefined
    : closestResult(req.fitness.results, goalDistanceM(req));
}

export function buildProfile(req: PlanRequest): { profile: Profile; warnings: Reason[] } {
  const zones = hrZones(req.runner);
  const hr = zones ? { hrZones: zones } : {};

  if (req.kind === 'runWalk') {
    return { profile: { vdotEstimated: false, planBy: 'time', ...hr }, warnings: [] };
  }

  const warnings: Reason[] = [];
  const result = fitnessBasis(req);
  let vdot: number;
  if (result) {
    vdot = vdotFromResult(result.distanceM, result.timeS);
    const days = daysBetween(result.date, req.startDate);
    if (days > RESULT_OLD_DAYS) warnings.push({ code: 'RESULT_OLD', params: { days } });
  } else {
    vdot = LEVEL_LIMITS[req.runner.level].defaultVdot;
  }

  const planBy =
    req.runner.level <= PLAN_BY_TIME_MAX_LEVEL || vdot < PLAN_BY_TIME_VDOT_BELOW
      ? 'time'
      : 'distance';
  return {
    profile: {
      vdot,
      vdotEstimated: !result,
      paces: paceZones(vdot),
      planBy,
      conversionPace: req.fitness.conversionPace ?? paceAtFraction(vdot, CONVERSION_PACE_FRACTION),
      ...hr,
    },
    warnings,
  };
}
