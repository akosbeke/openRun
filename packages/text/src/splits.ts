import { metresPer } from '@plansays/engine';
import type { DistanceUnit, Split } from '@plansays/engine';
import type { Format } from './format.js';

// A split that shows as 1.00 has its number, like every full km or mile
export const splitName =
  (f: Format) =>
  ({ index, distanceM }: Pick<Split, 'index' | 'distanceM'>, unit: DistanceUnit): string => {
    const length = Number((distanceM / metresPer(unit)).toFixed(2));
    return length === 1 ? String(index) : f.decimal(length, 2);
  };

// The change in pace, so a faster split is −
export const splitChange =
  (f: Format) =>
  (deltaS: number | undefined, unit: DistanceUnit): string => {
    if (deltaS === undefined) return '';
    const sign = deltaS > 0 ? '−' : deltaS < 0 ? '+' : '±';
    return `${sign}${f.pace(Math.abs(deltaS), unit)}`;
  };
