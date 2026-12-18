import { ACTIVITY_METS, DEFAULT_REST_HR, DEFAULT_VO2MAX, EFFORT_VO2_FRACTION } from './tables.js';
import { stepDurationS } from './steps.js';
import type { ActivityRecord, Effort, Profile, RunSession, Step } from './types.js';

export interface LoadHr {
  maxHr?: number;
  restHr?: number;
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

// Banister TRIMP (Morton, Fitz-Clarke & Banister 1990, J Appl Physiol 69:1171), male weighting for all
export function trimp(minutes: number, reserve: number): number {
  const x = clamp01(reserve);
  return minutes * x * 0.64 * Math.exp(1.92 * x);
}

// %HRR is taken to equal %VO2 reserve (Swain & Leutholtz 1997, Med Sci Sports Exerc 29:837)
function reserveFromVo2(vo2: number, vo2max: number): number {
  return (vo2 - 3.5) / (vo2max - 3.5);
}

export function activityLoad(
  a: Pick<ActivityRecord, 'type' | 'durationS' | 'avgHr'>,
  hr: LoadHr,
  vdot: number | undefined,
): number {
  const minutes = a.durationS / 60;
  const rest = hr.restHr ?? DEFAULT_REST_HR;
  if (a.avgHr !== undefined && hr.maxHr !== undefined && hr.maxHr > rest) {
    return trimp(minutes, (a.avgHr - rest) / (hr.maxHr - rest));
  }
  return trimp(minutes, reserveFromVo2(ACTIVITY_METS[a.type] * 3.5, vdot ?? DEFAULT_VO2MAX));
}

export function effortLoad(effort: Effort, seconds: number, vdot: number | undefined): number {
  const vo2max = vdot ?? DEFAULT_VO2MAX;
  return trimp(seconds / 60, reserveFromVo2(EFFORT_VO2_FRACTION[effort] * vo2max, vo2max));
}

export function runLoad(run: RunSession, profile: Profile): number {
  const load = (step: Step) =>
    effortLoad(step.target.effort, stepDurationS(step, profile), profile.vdot);
  const main = run.blocks.reduce(
    (sum, b) => sum + b.repeat * b.steps.reduce((s, step) => s + load(step), 0),
    0,
  );
  return (run.warmup ? load(run.warmup) : 0) + main + (run.cooldown ? load(run.cooldown) : 0);
}
