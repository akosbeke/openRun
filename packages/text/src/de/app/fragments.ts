import type { SkipReason } from '@openrun/engine';
import type { NearDay } from '../../codes.js';

// Pieces of a sentence, for the entries of this package. INTENSITIES and the names in every case are
// in grammar.ts

export const NEAR_DAYS_IN_SENTENCE: Record<NearDay, string> = {
  yesterday: 'gestern',
  today: 'heute',
  tomorrow: 'morgen',
};

// After "Ausgelassen · ", so nouns and adjectives can mix
export const SKIP_REASONS_IN_SENTENCE: Record<SkipReason, string> = {
  ill: 'krank',
  injured: 'verletzt',
  noTime: 'keine Zeit',
  tiredOrSore: 'müde, Muskelkater',
  other: 'Sonstiges',
};
