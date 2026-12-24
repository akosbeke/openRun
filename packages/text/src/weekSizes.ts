import type { DistanceUnit, WeekTotals } from '@plansays/engine';
import type { Format } from './format.js';

// The total of a week before a change and after it: its distance when both have one, else its time.
// number: the one before, without the unit where both have the same
export function weekSizes(
  f: Format,
  before: WeekTotals,
  after: WeekTotals,
  unit: DistanceUnit,
): { readonly number: string; readonly before: string; readonly after: string } {
  const [beforeM, afterM] = [before.plannedDistanceM, after.plannedDistanceM];
  if (beforeM !== undefined && afterM !== undefined) {
    return {
      number: f.distanceNumber(beforeM, unit),
      before: f.distance(beforeM, unit),
      after: f.distance(afterM, unit),
    };
  }
  const time = f.duration(before.plannedDurationS);
  return { number: time, before: time, after: f.duration(after.plannedDurationS) };
}
