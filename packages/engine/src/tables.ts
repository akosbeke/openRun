// Fractions of VDOT (VO2max) used for each pace zone. Marathon pace comes from race prediction.
export const PACE_FRACTIONS = {
  easyCeiling: 0.74,
  threshold: 0.88,
  interval: 0.975,
  repetition: 1.05,
} as const;

// [low, high] fractions of LTHR for zones 1-5; each zone starts where the previous one ends.
export const HR_ZONES_FROM_LTHR = [
  [0.5, 0.85],
  [0.85, 0.9],
  [0.9, 0.95],
  [0.95, 1.0],
  [1.0, 1.1],
] as const;

// [low, high] fractions of max HR for zones 1-5.
export const HR_ZONES_FROM_MAX = [
  [0.5, 0.6],
  [0.6, 0.7],
  [0.7, 0.8],
  [0.8, 0.9],
  [0.9, 1.0],
] as const;

// Estimated max HR = this base minus age.
export const MAX_HR_AGE_BASE = 220;

// Plausible input ranges, enforced when validating requests.
export const AGE_RANGE = { min: 10, max: 100 } as const;
export const MAX_HR_RANGE = { min: 100, max: 230 } as const;
export const LTHR_RANGE = { min: 80, max: 220 } as const;
export const MAX_RESULTS = 2;
export const MAX_CUSTOM_DISTANCE_M = 100_000;
export const MIN_BASE_WEEKS = 4;
