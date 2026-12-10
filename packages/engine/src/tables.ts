// Fractions of VDOT (VO2max) used for each pace zone. Marathon pace comes from race prediction.
export const PACE_FRACTIONS = {
  easyCeiling: 0.74,
  threshold: 0.88,
  interval: 0.975,
  repetition: 1.05,
} as const;
