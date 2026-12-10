import { parseIsoDate } from './dates.js';
import { InvalidRequestError } from './errors.js';
import {
  AGE_RANGE,
  LTHR_RANGE,
  MAX_CUSTOM_DISTANCE_M,
  MAX_HR_RANGE,
  MAX_RESULTS,
  MIN_BASE_WEEKS,
} from './tables.js';
import type { PlanRequest } from './types.js';

type Obj = Record<string, unknown>;

const WEEKDAY_SET: ReadonlySet<unknown> = new Set([
  'mon',
  'tue',
  'wed',
  'thu',
  'fri',
  'sat',
  'sun',
]);
const STANDARD_DISTANCES = ['5k', '10k', 'half', 'marathon'];

function fail(field: string, message: string): never {
  throw new InvalidRequestError(field, message);
}

function object(v: unknown, path: string): Obj {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) fail(path, 'must be an object');
  return v as Obj;
}

function array(v: unknown, path: string): unknown[] {
  if (!Array.isArray(v)) fail(path, 'must be an array');
  return v;
}

function oneOf<T extends string>(v: unknown, path: string, allowed: readonly T[]): T {
  if (typeof v !== 'string' || !allowed.includes(v as T)) {
    fail(path, `must be one of ${allowed.join(', ')}`);
  }
  return v as T;
}

function bool(v: unknown, path: string): boolean {
  if (typeof v !== 'boolean') fail(path, 'must be a boolean');
  return v;
}

function text(v: unknown, path: string): string {
  if (typeof v !== 'string') fail(path, 'must be a string');
  return v;
}

function num(
  v: unknown,
  path: string,
  min = -Infinity,
  max = Infinity,
  exclusiveMin = false,
): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) fail(path, 'must be a finite number');
  if (v < min || v > max || (exclusiveMin && v === min)) {
    fail(
      path,
      `must be ${exclusiveMin ? 'greater than' : 'at least'} ${min}${max < Infinity ? ` and at most ${max}` : ''}`,
    );
  }
  return v;
}

function int(v: unknown, path: string, min: number, max = Infinity): number {
  if (!Number.isInteger(v)) fail(path, 'must be an integer');
  return num(v, path, min, max);
}

function date(v: unknown, path: string): number {
  try {
    return parseIsoDate(text(v, path));
  } catch (e) {
    if (e instanceof InvalidRequestError && e.field === 'date') fail(path, e.message);
    throw e;
  }
}

function optional(
  o: Obj,
  key: string,
  check: (v: unknown, path: string) => unknown,
  path: string,
): void {
  if (o[key] !== undefined) check(o[key], `${path}.${key}`);
}

function weekdays(v: unknown, path: string): string[] {
  const days = array(v, path);
  days.forEach((d, i) => oneOf(d, `${path}[${i}]`, [...WEEKDAY_SET] as string[]));
  if (new Set(days).size !== days.length) fail(path, 'must not repeat a day');
  return days as string[];
}

function distance(v: unknown, path: string): void {
  if (typeof v === 'string') {
    oneOf(v, path, STANDARD_DISTANCES);
  } else if (typeof v === 'object' && v !== null && 'customM' in v) {
    num((v as Obj).customM, `${path}.customM`, 0, MAX_CUSTOM_DISTANCE_M, true);
  } else {
    fail(path, 'must be a standard distance or { customM }');
  }
}

function hrZones(v: unknown, path: string): void {
  const zones = array(v, path);
  if (zones.length !== 5) fail(path, 'must have 5 zones');
  let prev: Obj | undefined;
  zones.forEach((z, i) => {
    const p = `${path}[${i}]`;
    const zone = object(z, p);
    const min = num(zone.min, `${p}.min`);
    const max = num(zone.max, `${p}.max`);
    if (min >= max) fail(p, 'min must be below max');
    if (prev && (min < (prev.min as number) || max <= (prev.max as number))) {
      fail(p, 'zones must ascend');
    }
    prev = zone;
  });
}

function runner(v: unknown): void {
  const r = object(v, 'runner');
  int(r.level, 'runner.level', 1, 5);
  const runs = int(r.runsPerWeek, 'runner.runsPerWeek', 1, 7);
  const days = weekdays(r.availableDays, 'runner.availableDays');
  if (runs > days.length) fail('runner.runsPerWeek', 'cannot exceed the number of available days');
  if (!days.includes(oneOf(r.longRunDay, 'runner.longRunDay', [...WEEKDAY_SET] as string[]))) {
    fail('runner.longRunDay', 'must be one of the available days');
  }
  bool(r.injuryHistory, 'runner.injuryHistory');
  optional(r, 'injuryNotes', text, 'runner');
  optional(r, 'age', (x, p) => int(x, p, AGE_RANGE.min, AGE_RANGE.max), 'runner');
  optional(r, 'maxHr', (x, p) => num(x, p, MAX_HR_RANGE.min, MAX_HR_RANGE.max), 'runner');
  optional(r, 'lthr', (x, p) => num(x, p, LTHR_RANGE.min, LTHR_RANGE.max), 'runner');
  optional(r, 'hrZones', hrZones, 'runner');
  optional(r, 'canRunContinuouslyMinutes', (x, p) => num(x, p, 0), 'runner');
}

function fitness(v: unknown, startDay: number): void {
  const f = object(v, 'fitness');
  const results = array(f.results, 'fitness.results');
  if (results.length > MAX_RESULTS) fail('fitness.results', `at most ${MAX_RESULTS} results`);
  results.forEach((x, i) => {
    const p = `fitness.results[${i}]`;
    const res = object(x, p);
    num(res.distanceM, `${p}.distanceM`, 0, Infinity, true);
    num(res.timeS, `${p}.timeS`, 0, Infinity, true);
    if (date(res.date, `${p}.date`) > startDay) fail(`${p}.date`, 'must not be after startDate');
  });
  optional(f, 'weeklyVolumeKm', (x, p) => num(x, p, 0), 'fitness');
  optional(f, 'longestRunKm', (x, p) => num(x, p, 0), 'fitness');
}

function style(v: unknown): void {
  const s = object(v, 'style');
  oneOf(s.volume, 'style.volume', ['steady', 'progressive']);
  oneOf(s.difficulty, 'style.difficulty', ['comfortable', 'balanced', 'challenging']);
}

function strength(v: unknown): void {
  const s = object(v, 'strength');
  const enabled = bool(s.enabled, 'strength.enabled');
  const sessions = int(s.sessionsPerWeek, 'strength.sessionsPerWeek', 0, 4);
  const days = weekdays(s.availableDays, 'strength.availableDays');
  oneOf(s.legDay, 'strength.legDay', ['withHardRuns', 'separate']);
  if (enabled && sessions > days.length) {
    fail('strength.sessionsPerWeek', 'cannot exceed the number of strength days');
  }
}

export function validateRequest(req: unknown): PlanRequest {
  const r = object(req, '');
  const kind = oneOf(r.kind, 'kind', ['race', 'runWalk', 'base', 'recovery']);
  const startDay = date(r.startDate, 'startDate');
  runner(r.runner);
  fitness(r.fitness, startDay);
  style(r.style);
  strength(r.strength);

  if (kind === 'race') {
    const race = object(r.race, 'race');
    if (date(race.date, 'race.date') <= startDay) fail('race.date', 'must be after startDate');
    distance(race.distance, 'race.distance');
    oneOf(race.elevation, 'race.elevation', ['flat', 'rolling', 'hilly']);
    optional(race, 'name', text, 'race');
  } else if (kind === 'base') {
    const base = object(r.base, 'base');
    num(base.ceilingKm, 'base.ceilingKm', 0, Infinity, true);
    optional(base, 'weeks', (x, p) => int(x, p, MIN_BASE_WEEKS), 'base');
  } else if (kind === 'recovery') {
    const from = object(r.recoveringFrom, 'recoveringFrom');
    distance(from.distance, 'recoveringFrom.distance');
    if (date(from.date, 'recoveringFrom.date') > startDay) {
      fail('recoveringFrom.date', 'must not be after startDate');
    }
  }
  return req as PlanRequest;
}
