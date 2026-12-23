import type { SkipReason, StrengthSession } from '@plansays/engine';
import { ago } from '../../ago.js';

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

export const PREVIEW = 'Előnézet';
export const ALL_ACTIVITIES = 'Összes tevékenység';

// The tab with the runs, in every form a text needs, so that its name changes in one place
export const ACTIVITY_TAB = {
  title: 'Napló',
  to: 'a naplóhoz',
  in: 'a naplóban',
} as const;

const AGO = { minute: 'perce', hour: 'órája', day: 'napja' } as const;

// "5 perce", after a colon
export function agoText(minutes: number): string {
  const since = ago(minutes);
  return since.unit === 'now' ? 'az imént' : `${since.n} ${AGO[since.unit]}`;
}
