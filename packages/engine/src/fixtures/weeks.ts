import type { Adjustment, Plan, RunSession, Step, Week } from '../types.js';
import { MILE_M } from '../units.js';

export const runsOf = (w: Week): RunSession[] =>
  w.sessions.filter((s): s is RunSession => s.kind === 'run');
const stepsIn = (s: RunSession): Step[] => s.blocks.flatMap((b) => b.steps);

// Distances of the steps sized in the plan's unit: warm-ups, cool-downs and easy or long running
export function sizedMetres(w: Week): number[] {
  return runsOf(w)
    .flatMap((s) => (s.quality ? [s.warmup, s.cooldown] : stepsIn(s)))
    .flatMap((step) => (step?.goal.type === 'distance' ? [step.goal.metres] : []));
}
export const isWhole = (metres: number, stepM: number): boolean =>
  Math.abs(metres / stepM - Math.round(metres / stepM)) < 1e-6;
export const inHalfMiles = (w: Week): boolean =>
  sizedMetres(w).every((m) => isWhole(m, MILE_M / 2));

export const totals = ({ plannedDurationS, plannedDistanceM }: Week) => ({
  plannedDurationS,
  plannedDistanceM,
});

// The weeks a plan marks as adjusted, by index
export const marksOf = (p: Pick<Plan, 'weeks'>): Record<number, Adjustment> =>
  Object.fromEntries(p.weeks.flatMap((w) => (w.adjustment ? [[w.index, w.adjustment]] : [])));
