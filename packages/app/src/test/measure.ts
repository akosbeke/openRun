import type { Measure } from '@plansays/text';

// The parts of a measure as a runner reads them
export const wordsOf = (parts: Measure | undefined): string | undefined =>
  parts?.map((p) => p.text).join(' ');
