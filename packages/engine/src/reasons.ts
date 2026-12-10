import type { Reason, ReasonParams } from './types.js';

type WeekReasonCode =
  | 'QUALITY_REDUCED'
  | 'STRENGTH_DOWNGRADED'
  | 'STRENGTH_DROPPED'
  | 'RUNS_REDUCED'
  | 'QUALITY_FIT_TO_WEEK';

// A week-specific reason before the week it belongs to is known
export type UnscopedReason = {
  [C in WeekReasonCode]: { readonly code: C; readonly params: Omit<ReasonParams[C], 'week'> };
}[WeekReasonCode];

export function inWeek(reason: UnscopedReason, week: number): Reason {
  return { ...reason, params: { ...reason.params, week } } as Reason;
}

// The week a reason describes, or undefined for a plan-wide reason
export function weekOfReason(reason: Reason): number | undefined {
  return 'params' in reason && 'week' in reason.params ? reason.params.week : undefined;
}
