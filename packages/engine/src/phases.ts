import { addDays, daysBetween, mondayOf, weekdayOf, WEEKDAYS } from './dates.js';
import { PlanTooLongError, PlanTooShortError } from './errors.js';
import {
  BUILD_PEAK_TARGET,
  MIN_BUILD_PEAK,
  PEAK_WEEKS,
  PLAN_WEEKS,
  PRE_RACE_REST_DAYS,
  TAPER_WEEKS,
} from './tables.js';
import type {
  Distance,
  IsoDate,
  PhaseName,
  PlanKind,
  PlanRequest,
  Reason,
  StandardDistance,
  Weekday,
} from './types.js';
import { distanceMetres } from './vdot.js';

type RaceRequest = Extract<PlanRequest, { kind: 'race' }>;

export const STANDARD_DISTANCES: readonly StandardDistance[] = ['5k', '10k', 'half', 'marathon'];

// The race falls on or before the last pre-race rest day of its week, so no run fits before it
export function isEarlyWeekRace(raceDate: IsoDate): boolean {
  return WEEKDAYS.indexOf(weekdayOf(raceDate)) <= PRE_RACE_REST_DAYS;
}

// The pre-race rest days take run days of the week starting weekStart, so the runs left may not
// hold its volume
export function restsBeforeRace(
  raceDate: IsoDate,
  availableDays: readonly Weekday[],
  weekStart: IsoDate,
): boolean {
  return availableDays.some((day) => {
    const daysOut = daysBetween(addDays(mondayOf(weekStart), WEEKDAYS.indexOf(day)), raceDate);
    return daysOut >= 1 && daysOut <= PRE_RACE_REST_DAYS;
  });
}

// The days before the first full week: a recovery plan is recovering from its first day
export const leadInPhase = (kind: PlanKind): PhaseName =>
  kind === 'recovery' ? 'recovery' : 'leadIn';

export function planCalendar(
  startDate: IsoDate,
  endDate: IsoDate,
): { leadIn?: { start: IsoDate; end: IsoDate }; weekStarts: IsoDate[] } {
  const offset = WEEKDAYS.indexOf(weekdayOf(startDate));
  const firstMonday = offset === 0 ? startDate : addDays(startDate, 7 - offset);
  const weekStarts: IsoDate[] = [];
  for (let d = firstMonday; d <= mondayOf(endDate); d = addDays(d, 7)) weekStarts.push(d);
  return offset === 0
    ? { weekStarts }
    : { leadIn: { start: startDate, end: addDays(firstMonday, -1) }, weekStarts };
}

// Nearest by absolute metres difference; a tie goes to the longer distance.
export function nearestStandard(distance: Distance): StandardDistance {
  if (typeof distance === 'string') return distance;
  const m = distanceMetres(distance);
  let best: StandardDistance = '5k';
  for (const candidate of STANDARD_DISTANCES) {
    const diff = Math.abs(distanceMetres(candidate) - m);
    const bestDiff = Math.abs(distanceMetres(best) - m);
    if (diff <= bestDiff) best = candidate;
  }
  return best;
}

export function racePhases(
  req: RaceRequest,
  runWalkWeeksNeeded: number,
): {
  phases: { name: PhaseName; startWeek: number; endWeek: number }[];
  warnings: Reason[];
} {
  const key = nearestStandard(req.race.distance);
  // Counted, not listed: a race years away must fail fast
  const n = daysBetween(mondayOf(addDays(req.startDate, 6)), mondayOf(req.race.date)) / 7 + 1;
  const { floor, min, max } = PLAN_WEEKS[key];
  if (n < floor) throw new PlanTooShortError(n, floor);
  if (n > max) throw new PlanTooLongError(addDays(mondayOf(req.race.date), -(max - 1) * 7));

  const warnings: Reason[] = [];
  const taper = TAPER_WEEKS[key];
  let buildPeak = Math.min(n - taper, BUILD_PEAK_TARGET[key]);
  let base = n - taper - buildPeak;

  while (runWalkWeeksNeeded > base && buildPeak > MIN_BUILD_PEAK[key]) {
    buildPeak -= 1;
    base += 1;
  }
  if (runWalkWeeksNeeded > base) {
    warnings.push({
      code: 'RUN_WALK_PLAN_SUGGESTED',
      params: { weeksNeeded: runWalkWeeksNeeded, weeksAvailable: base },
    });
  }
  if (n < min) warnings.push({ code: 'PLAN_SHORT', params: { weeks: n, recommended: min } });

  const runWalk = Math.min(runWalkWeeksNeeded, base);
  const peak = Math.min(PEAK_WEEKS[key], buildPeak);
  const lengths: [PhaseName, number][] = [
    ['runWalk', runWalk],
    ['base', base - runWalk],
    ['build', buildPeak - peak],
    ['peak', peak],
    ['taper', taper],
  ];
  const phases: { name: PhaseName; startWeek: number; endWeek: number }[] = [];
  let week = 1;
  for (const [name, length] of lengths) {
    if (length === 0) continue;
    phases.push({ name, startWeek: week, endWeek: week + length - 1 });
    week += length;
  }
  return { phases, warnings };
}
