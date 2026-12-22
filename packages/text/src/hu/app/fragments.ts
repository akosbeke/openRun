import type { SkipReason, StrengthSession } from '@openrun/engine';

// Pieces of a sentence, for the entries of this package

export const INTENSITIES_IN_SENTENCE: Record<StrengthSession['intensity'], string> = {
  light: 'könnyű',
  moderate: 'közepes',
  heavy: 'nehéz',
};

export const SKIP_REASONS_IN_SENTENCE: Record<SkipReason, string> = {
  ill: 'betegség',
  injured: 'sérülés',
  noTime: 'időhiány',
  tiredOrSore: 'fáradtság, izomláz',
  other: 'egyéb',
};
