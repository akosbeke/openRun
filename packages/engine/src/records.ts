import { ACTIVITY_TYPES } from './activityrecord.js';
import { mondayOf, weekdayOf, windowEnd } from './dates.js';
import { EngineFaultError, InvalidRequestError } from './errors.js';
import {
  ALTITUDE_MAX_DAYS,
  ALTITUDE_MAX_M,
  ALTITUDE_MIN_M,
  EASE_MAX_DAYS,
  EASE_MIN_DAYS,
  HEAT_MAX_C,
  HEAT_MIN_C,
  MAX_ACTIVITY_S,
  MIN_PLANNED_ACTIVITY_MIN,
  MIN_RACE_RUNS_PER_WEEK,
  MISSED_MIN_DAYS_OFF,
  REALIGN_MAX_DAYS_OFF,
} from './tables.js';
import type { DistanceUnit, IsoDate, Plan, PlanRecord, PlanKind, RunDays, Style } from './types.js';
import { date, distanceUnit, int, object, oneOf, runDays, style } from './validate.js';

type DaysRecord = Extract<PlanRecord, { kind: 'days' }>;
type StyleRecord = Extract<PlanRecord, { kind: 'style' }>;
type UnitRecord = Extract<PlanRecord, { kind: 'unit' }>;
type DatedRecord = Extract<PlanRecord, { from: IsoDate }>;

const RECORD_FIELDS = {
  away: ['kind', 'trip'],
  easing: ['kind', 'window'],
  days: ['kind', 'from', 'days'],
  style: ['kind', 'from', 'style'],
  unit: ['kind', 'from', 'unit'],
  realign: ['kind', 'from', 'daysOff'],
  heat: ['kind', 'date', 'celsius'],
  altitude: ['kind', 'window', 'metres'],
  activity: ['kind', 'date', 'type', 'minutes', 'effort'],
} as const satisfies Record<PlanRecord['kind'], readonly string[]>;

// The days in effect for the week of `date`: the last days record from that Monday or earlier
// Relies on records checked by checkPlan: sorted by `from`
export function runDaysOn(plan: Plan, date: IsoDate): RunDays {
  const monday = mondayOf(date);
  const record = plan.adjustments
    ?.filter((a): a is DaysRecord => a.kind === 'days' && a.from <= monday)
    .at(-1);
  if (record) return record.days;
  const { availableDays, longRunDay, runsPerWeek } = plan.request.runner;
  return { availableDays, longRunDay, runsPerWeek };
}

// The style in effect for the week of `date`: the last style record from that Monday or earlier
// Relies on records checked by checkPlan: sorted by `from` per kind
export function styleOn(plan: Plan, date: IsoDate): Style {
  const monday = mondayOf(date);
  const record = plan.adjustments
    ?.filter((a): a is StyleRecord => a.kind === 'style' && a.from <= monday)
    .at(-1);
  return record?.style ?? plan.request.style;
}

// The unit in effect for the week of `date`: the last unit record from that Monday or earlier
// Relies on records checked by checkPlan: sorted by `from` per kind
export function unitOn(plan: Plan, date: IsoDate): DistanceUnit {
  const monday = mondayOf(date);
  const record = plan.adjustments
    ?.filter((a): a is UnitRecord => a.kind === 'unit' && a.from <= monday)
    .at(-1);
  return record?.unit ?? plan.request.unit ?? 'km';
}

export function sameRunDays(a: RunDays, b: RunDays): boolean {
  return (
    a.longRunDay === b.longRunDay &&
    a.runsPerWeek === b.runsPerWeek &&
    a.availableDays.length === b.availableDays.length &&
    a.availableDays.every((d) => b.availableDays.includes(d))
  );
}

// The same rules the request validator applies to a runner's days
export function checkRunDays(days: unknown, kind: PlanKind, field: string): RunDays {
  const checked = runDays(
    object(days, field, ['availableDays', 'longRunDay', 'runsPerWeek']),
    field,
  );
  if (kind === 'race' && checked.runsPerWeek < MIN_RACE_RUNS_PER_WEEK) {
    throw new InvalidRequestError(
      `${field}.runsPerWeek`,
      `must be at least ${MIN_RACE_RUNS_PER_WEEK} for a race plan`,
      { code: 'race-min-runs', params: { min: MIN_RACE_RUNS_PER_WEEK } },
    );
  }
  return checked;
}

// Shape only: records are not compared with races, tune-ups or sessions
export function checkRecords(plan: Plan): void {
  const { adjustments } = plan;
  if (adjustments === undefined) return;
  if (!Array.isArray(adjustments)) {
    throw new InvalidRequestError('adjustments', 'must be an array');
  }
  const planStart = plan.weeks[0]?.startDate;
  const lastStart = plan.weeks.at(-1)?.startDate;
  const previousFrom: Partial<Record<DatedRecord['kind'], IsoDate>> = {};
  const hotDays = new Set<IsoDate>();
  const stays: { start: IsoDate; end: IsoDate }[] = [];
  (adjustments as unknown[]).forEach((entry, i) => {
    const path = `adjustments[${i}]`;
    const kind = oneOf(
      object(entry, path).kind,
      `${path}.kind`,
      Object.keys(RECORD_FIELDS) as PlanRecord['kind'][],
    );
    const record = object(entry, path, RECORD_FIELDS[kind]);
    if (kind === 'away') {
      const trip = object(record.trip, `${path}.trip`, ['start', 'end', 'running']);
      const start = date(trip.start, `${path}.trip.start`);
      const end = date(trip.end, `${path}.trip.end`);
      oneOf(trip.running, `${path}.trip.running`, ['none', 'easy']);
      if (start > end) {
        throw new InvalidRequestError(`${path}.trip`, 'must end on or after its start');
      }
    } else if (kind === 'easing') {
      const window = object(record.window, `${path}.window`, ['start', 'days']);
      date(window.start, `${path}.window.start`);
      int(window.days, `${path}.window.days`, EASE_MIN_DAYS, EASE_MAX_DAYS);
    } else if (kind === 'days' || kind === 'style' || kind === 'unit') {
      date(record.from, `${path}.from`);
      const from = record.from as IsoDate;
      if (weekdayOf(from) !== 'mon') {
        throw new InvalidRequestError(`${path}.from`, 'must be a Monday');
      }
      if (
        planStart === undefined ||
        lastStart === undefined ||
        from < planStart ||
        from > lastStart
      ) {
        throw new InvalidRequestError(`${path}.from`, 'must fall within the plan');
      }
      const previous = previousFrom[kind];
      if (previous !== undefined && from <= previous) {
        throw new InvalidRequestError(
          `${path}.from`,
          `must come after the previous ${kind} record`,
        );
      }
      previousFrom[kind] = from;
      if (kind === 'days') checkRunDays(record.days, plan.request.kind, `${path}.days`);
      else if (kind === 'style') style(record.style, `${path}.style`);
      else distanceUnit(record.unit, `${path}.unit`);
    } else if (kind === 'realign') {
      date(record.from, `${path}.from`);
      int(record.daysOff, `${path}.daysOff`, MISSED_MIN_DAYS_OFF, REALIGN_MAX_DAYS_OFF);
    } else if (kind === 'heat') {
      date(record.date, `${path}.date`);
      int(record.celsius, `${path}.celsius`, HEAT_MIN_C, HEAT_MAX_C);
      const day = record.date as IsoDate;
      if (hotDays.has(day))
        throw new InvalidRequestError(path, `is a second hot day on ${day}`, {
          code: 'second-hot-day',
          params: { date: day },
        });
      hotDays.add(day);
    } else if (kind === 'altitude') {
      const window = object(record.window, `${path}.window`, ['start', 'days']);
      date(window.start, `${path}.window.start`);
      int(window.days, `${path}.window.days`, 1, ALTITUDE_MAX_DAYS);
      int(record.metres, `${path}.metres`, ALTITUDE_MIN_M, ALTITUDE_MAX_M);
      const start = window.start as IsoDate;
      const end = windowEnd({ start, days: window.days as number });
      if (stays.some((s) => s.start <= end && start <= s.end)) {
        throw new InvalidRequestError(path, 'overlaps another altitude stay', {
          code: 'altitude-overlap',
        });
      }
      stays.push({ start, end });
    } else if (kind === 'activity') {
      date(record.date, `${path}.date`);
      oneOf(record.type, `${path}.type`, ACTIVITY_TYPES);
      int(record.minutes, `${path}.minutes`, MIN_PLANNED_ACTIVITY_MIN, MAX_ACTIVITY_S / 60);
      if (record.effort !== undefined) int(record.effort, `${path}.effort`, 1, 5);
    } else {
      const unknown: never = kind;
      throw new EngineFaultError('unchecked-record', `Unchecked record kind ${String(unknown)}`);
    }
  });
}
