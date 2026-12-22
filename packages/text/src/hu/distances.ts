import type { NamedDistance } from '../codes.js';

export const DISTANCE_LABELS: Record<NamedDistance, string> = {
  '1k': '1 km',
  mile: '1 mérföld',
  '5k': '5 km',
  '10k': '10 km',
  half: 'Félmaraton',
  marathon: 'Maraton',
};

export const DISTANCE_TITLES = DISTANCE_LABELS;

export const DISTANCES_IN_SENTENCE: Record<NamedDistance, string> = {
  ...DISTANCE_LABELS,
  half: 'félmaraton',
  marathon: 'maraton',
};
