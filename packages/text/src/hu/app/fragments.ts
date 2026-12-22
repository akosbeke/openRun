import type { StrengthSession } from '@openrun/engine';

// Pieces of a sentence, for the entries of this package

export const INTENSITIES_IN_SENTENCE: Record<StrengthSession['intensity'], string> = {
  light: 'könnyű',
  moderate: 'közepes',
  heavy: 'nehéz',
};
