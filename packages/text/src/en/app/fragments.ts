import { distanceMetres } from '@plansays/engine';
import type {
  Distance,
  DistanceUnit,
  ProblemCode,
  SkipReason,
  StrengthSession,
} from '@plansays/engine';
import { ago } from '../../ago.js';
import type { NearDay } from '../../codes.js';
import type { Format } from '../../format.js';
import type { Plural } from '../../plural.js';
import { DISTANCES_IN_SENTENCE } from '../distances.js';

// Pieces of a sentence, for the entries of this package. They are not in Text, as the app never
// builds a sentence from texts

// The sentences an area keeps for itself, by the code of the problem
export type OwnProblems = Partial<Record<ProblemCode, unknown>>;

export const NEAR_DAYS_IN_SENTENCE: Record<NearDay, string> = {
  yesterday: 'yesterday',
  today: 'today',
  tomorrow: 'tomorrow',
};

export const SKIP_REASONS_IN_SENTENCE: Record<SkipReason, string> = {
  ill: 'ill',
  injured: 'injured',
  noTime: 'no time',
  tiredOrSore: 'tired or sore',
  other: 'other',
};

export const INTENSITIES_IN_SENTENCE: Record<StrengthSession['intensity'], string> = {
  light: 'light',
  moderate: 'moderate',
  heavy: 'heavy',
};

// "a 10 km race", but "an 8 km race": by how the number is said
export const withArticle = (what: string): string =>
  /^(8|11|18|8\d)(?!\d)/.test(what) ? `an ${what}` : `a ${what}`;

// "a half marathon", "an 8 km race"
export function raceInSentence(distance: Distance, unit: DistanceUnit, f: Format): string {
  if (distance === 'half' || distance === 'marathon') {
    return withArticle(DISTANCES_IN_SENTENCE[distance]);
  }
  return withArticle(`${f.raceDistance(distanceMetres(distance), unit)} race`);
}

export function agoText(plural: Plural, minutes: number): string {
  const since = ago(minutes);
  if (since.unit === 'now') return 'just now';
  const { n, unit } = since;
  return plural(n, { one: `${n} ${unit} ago`, other: `${n} ${unit}s ago` });
}
