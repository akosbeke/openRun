import type { Level, StandardDistance } from './types.js';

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
export const MAX_BASE_WEEKS = 52;
export const MAX_WEEKLY_VOLUME_KM = 300;
export const MAX_LONGEST_RUN_KM = 100;
export const MAX_CEILING_KM = 250;
export const MAX_CONTINUOUS_MINUTES = 600;
export const MAX_RESULT_DISTANCE_M = 100_000;
export const MAX_RESULT_TIME_S = 172_800;
export const MAX_TEXT_LENGTH = 500;
export const LEVEL_RANGE = { min: 1, max: 5 } as const;
export const RUNS_PER_WEEK_RANGE = { min: 1, max: 7 } as const;
export const STRENGTH_SESSIONS_RANGE = { min: 0, max: 4 } as const;
export const HR_ZONE_COUNT = 5;

export interface LevelLimits {
  defaultStartKm: number;
  startCapKm: number;
  maxGrowth: number;
  longRunShareCap: number;
  longRunCapMin: number;
  maxQuality: number;
  defaultVdot: number;
}

export const LEVEL_LIMITS: Record<Level, LevelLimits> = {
  1: {
    defaultStartKm: 8,
    startCapKm: 15,
    maxGrowth: 0.06,
    longRunShareCap: 0.45,
    longRunCapMin: 90,
    maxQuality: 1,
    defaultVdot: 28,
  },
  2: {
    defaultStartKm: 15,
    startCapKm: 25,
    maxGrowth: 0.08,
    longRunShareCap: 0.45,
    longRunCapMin: 150,
    maxQuality: 1,
    defaultVdot: 33,
  },
  3: {
    defaultStartKm: 25,
    startCapKm: 40,
    maxGrowth: 0.1,
    longRunShareCap: 0.42,
    longRunCapMin: 180,
    maxQuality: 2,
    defaultVdot: 38,
  },
  4: {
    defaultStartKm: 35,
    startCapKm: 60,
    maxGrowth: 0.1,
    longRunShareCap: 0.42,
    longRunCapMin: 180,
    maxQuality: 2,
    defaultVdot: 45,
  },
  5: {
    defaultStartKm: 50,
    startCapKm: 90,
    maxGrowth: 0.1,
    longRunShareCap: 0.38,
    longRunCapMin: 195,
    maxQuality: 2,
    defaultVdot: 52,
  },
};

// A result older than this (days before the start date) triggers a RESULT_OLD warning.
export const RESULT_OLD_DAYS = 84;
// Plan by time up to this level, or when VDOT is below the threshold.
export const PLAN_BY_TIME_MAX_LEVEL = 2;
export const PLAN_BY_TIME_VDOT_BELOW = 30;
// Fraction of VDOT used to convert time-based volume to km.
export const CONVERSION_PACE_FRACTION = 0.7;
// Goal distance for plans without a race.
export const DEFAULT_GOAL_DISTANCE_M = 5000;

export const TAPER_WEEKS: Record<StandardDistance, number> = {
  '5k': 1,
  '10k': 1,
  half: 2,
  marathon: 3,
};
// floor: hard minimum; min: recommended minimum; max: longest plan before suggesting a later start.
export const PLAN_WEEKS: Record<StandardDistance, { floor: number; min: number; max: number }> = {
  '5k': { floor: 4, min: 6, max: 16 },
  '10k': { floor: 4, min: 6, max: 18 },
  half: { floor: 6, min: 8, max: 20 },
  marathon: { floor: 8, min: 12, max: 24 },
};
export const BUILD_PEAK_TARGET: Record<StandardDistance, number> = {
  '5k': 6,
  '10k': 8,
  half: 10,
  marathon: 12,
};
export const PEAK_WEEKS: Record<StandardDistance, number> = {
  '5k': 1,
  '10k': 2,
  half: 2,
  marathon: 3,
};
export const MIN_BUILD_PEAK: Record<StandardDistance, number> = {
  '5k': 4,
  '10k': 4,
  half: 5,
  marathon: 6,
};
