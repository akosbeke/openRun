import type { NamedDistance } from '../codes.js';

// Short, as on a button or beside a time
export const DISTANCE_LABELS: Record<NamedDistance, string> = {
  '1k': '1K',
  mile: '1 mile',
  '5k': '5K',
  '10k': '10K',
  half: 'Half',
  marathon: 'Marathon',
};

// In full, on its own
export const DISTANCE_TITLES: Record<NamedDistance, string> = {
  ...DISTANCE_LABELS,
  half: 'Half marathon',
};

export const DISTANCES_IN_SENTENCE: Record<NamedDistance, string> = {
  ...DISTANCE_LABELS,
  half: 'half marathon',
  marathon: 'marathon',
};
