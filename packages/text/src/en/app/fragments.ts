import type { SkipReason } from '@openrun/engine';
import type { NearDay } from '../../codes.js';
import type { Plural } from '../../plural.js';

// Pieces of a sentence, for the entries of this package. They are not in Text, as the app never joins
// texts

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

// How long ago something was, in its largest whole unit; a time still to come is just now
export function agoText(plural: Plural, minutes: number): string {
  if (minutes < 1) return 'just now';
  if (minutes < 60) {
    return plural(minutes, { one: `${minutes} minute ago`, other: `${minutes} minutes ago` });
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return plural(hours, { one: `${hours} hour ago`, other: `${hours} hours ago` });
  }
  const days = Math.floor(hours / 24);
  return plural(days, { one: `${days} day ago`, other: `${days} days ago` });
}
