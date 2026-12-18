import type { Reason, ReasonParams, WeekScopedCode } from './types.js';

type WeekScopedReason = Extract<Reason, { code: WeekScopedCode }>;

// A week-specific reason before the week it belongs to is known
export type UnscopedReason = {
  [C in WeekScopedCode]: { readonly code: C; readonly params: Omit<ReasonParams[C], 'week'> };
}[WeekScopedCode];

const WEEK_SCOPED: Record<WeekScopedCode, true> = {
  QUALITY_REDUCED: true,
  STRENGTH_DOWNGRADED: true,
  STRENGTH_DROPPED: true,
  RUNS_REDUCED: true,
  TIME_TRIAL_SKIPPED: true,
  AWAY_EASY: true,
  EASING: true,
  RETURN: true,
  TUNE_UP: true,
  TUNE_UP_BEFORE: true,
  TUNE_UP_AFTER: true,
  SHORTENED: true,
  EASED_FOR_ACTIVITY: true,
  QUALITY_FIT_TO_WEEK: true,
  MOVED_HARD_ADJACENT: true,
  MOVED_STRENGTH_AFTER_LONG: true,
  MOVED_STRENGTH_BEFORE_HARD: true,
  MOVED_RUN_UNAVAILABLE: true,
};

export const isWeekScoped = (reason: Reason): reason is WeekScopedReason =>
  Object.hasOwn(WEEK_SCOPED, reason.code);

export function inWeek(reason: UnscopedReason, week: number): Reason {
  return { ...reason, params: { ...reason.params, week } } as Reason;
}

export function withWeek<R extends WeekScopedReason>(reason: R, week: number): R {
  return { ...reason, params: { ...reason.params, week } };
}

// The week a reason describes, or undefined for a plan-wide reason
export function weekOfReason(reason: Reason): number | undefined {
  return isWeekScoped(reason) ? reason.params.week : undefined;
}
