import type { SkipReason } from '@plansays/engine';
import { ago } from '../../ago.js';
import type { NearDay } from '../../codes.js';
import { pluralIn } from '../../plural.js';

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

const plural = pluralIn('de');

// In the nominative and the accusative
export const daysText = (n: number): string => plural(n, { one: `${n} Tag`, other: `${n} Tage` });

export const weeksText = (n: number): string =>
  plural(n, { one: `${n} Woche`, other: `${n} Wochen` });

// "vor 5 Minuten"
export function agoText(minutes: number): string {
  const since = ago(minutes);
  if (since.unit === 'now') return 'gerade eben';
  const { n } = since;
  switch (since.unit) {
    case 'minute':
      return plural(n, { one: `vor ${n} Minute`, other: `vor ${n} Minuten` });
    case 'hour':
      return plural(n, { one: `vor ${n} Stunde`, other: `vor ${n} Stunden` });
    case 'day':
      return plural(n, { one: `vor ${n} Tag`, other: `vor ${n} Tagen` });
  }
}
