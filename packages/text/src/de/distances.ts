import type { NamedDistance } from '../codes.js';

// The same on a button, on its own and in a sentence. "ein Halbmarathon" is in grammar.ts, as a race
export const DISTANCE_LABELS: Record<NamedDistance, string> = {
  '1k': '1 km',
  mile: '1 Meile',
  '5k': '5 km',
  '10k': '10 km',
  half: 'Halbmarathon',
  marathon: 'Marathon',
};

export const DISTANCE_TITLES = DISTANCE_LABELS;
