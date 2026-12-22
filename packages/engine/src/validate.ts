import { parseIsoDate, WEEKDAYS } from './dates.js';
import { InvalidRequestError, UnknownFieldError } from './errors.js';
import type { Problem, ProblemDate } from './problem.js';
import { STANDARD_DISTANCES } from './phases.js';
import {
  AGE_RANGE,
  CONVERSION_PACE_FRACTION,
  HR_ZONE_COUNT,
  LEVEL_RANGE,
  LTHR_RANGE,
  MAX_BASE_WEEKS,
  MAX_CEILING_KM,
  MAX_CONTINUOUS_MINUTES,
  MAX_CUSTOM_DISTANCE_M,
  MAX_HR_RANGE,
  MAX_LONGEST_RUN_KM,
  MAX_RESULT_DISTANCE_M,
  MAX_RESULT_TIME_S,
  MAX_RESULTS,
  MAX_TEXT_LENGTH,
  MAX_WEEKLY_VOLUME_KM,
  MIN_BASE_WEEKS,
  MIN_RACE_RUNS_PER_WEEK,
  RUNS_PER_WEEK_RANGE,
  STRENGTH_MINUTES,
  STRENGTH_SESSIONS_RANGE,
  GOAL_PACE_RANGE_S_PER_KM,
  VDOT_RANGE,
} from './tables.js';
import type {
  Distance,
  DistanceUnit,
  Fitness,
  HrZones,
  Level,
  PlanKind,
  PlanRequest,
  RaceResult,
  RunDays,
  Runner,
  Style,
  StrengthMinutes,
  StrengthPrefs,
  Weekday,
  ZoneRange,
} from './types.js';
import { distanceMetres, paceAtFraction, vdotFromResult } from './vdot.js';

type Obj = Record<string, unknown>;

function fail(field: string, message: string, problem?: Problem): never {
  throw new InvalidRequestError(field, message, problem);
}

function knownFields(o: Obj, path: string, keys: readonly string[]): void {
  for (const key of Object.keys(o)) {
    if (!keys.includes(key)) {
      throw new UnknownFieldError(path === '' ? key : `${path}.${key}`, 'is not a known field');
    }
  }
}

// `keys` lists the fields the object may have; any other field is rejected
export function object(v: unknown, path: string, keys?: readonly string[]): Obj {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) fail(path, 'must be an object');
  if (keys) knownFields(v as Obj, path, keys);
  return v as Obj;
}

export function array(v: unknown, path: string, maxLength: number): unknown[] {
  if (!Array.isArray(v)) fail(path, 'must be an array');
  if (v.length > maxLength) fail(path, `must have at most ${maxLength} items`);
  for (let i = 0; i < v.length; i++) {
    if (!(i in v)) fail(`${path}[${i}]`, 'must not be missing');
  }
  return v;
}

export function oneOf<T extends string>(v: unknown, path: string, allowed: readonly T[]): T {
  if (typeof v !== 'string' || !allowed.includes(v as T)) {
    fail(path, `must be one of ${allowed.join(', ')}`);
  }
  return v as T;
}

export function bool(v: unknown, path: string): boolean {
  if (typeof v !== 'boolean') fail(path, 'must be a boolean');
  return v;
}

function text(v: unknown, path: string, tooLong: Problem): string {
  if (typeof v !== 'string') fail(path, 'must be a string');
  if (v.length > MAX_TEXT_LENGTH)
    fail(path, `must be at most ${MAX_TEXT_LENGTH} characters`, tooLong);
  return v;
}

// exclusiveMin rejects min itself; problem: what a number out of range means to the runner
export function num(
  v: unknown,
  path: string,
  min: number,
  max: number,
  exclusiveMin = false,
  problem?: Problem,
): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) fail(path, 'must be a finite number');
  if (v < min || v > max || (exclusiveMin && v === min)) {
    fail(
      path,
      `must be ${exclusiveMin ? 'greater than' : 'at least'} ${min} and at most ${max}`,
      problem,
    );
  }
  return v;
}

export function int(v: unknown, path: string, min: number, max: number, problem?: Problem): number {
  if (!Number.isInteger(v)) fail(path, 'must be an integer');
  return num(v, path, min, max, false, problem);
}

// named: the date a problem with it is about
export function date(v: unknown, path: string, named: ProblemDate = 'date'): number {
  if (typeof v !== 'string') fail(path, 'must be a string');
  try {
    return parseIsoDate(v);
  } catch (e) {
    if (e instanceof InvalidRequestError && e.field === 'date') {
      const { problem } = e;
      if (problem?.code === 'bad-date') {
        fail(path, e.message, { ...problem, params: { ...problem.params, date: named } });
      }
      if (problem?.code === 'date-year') {
        fail(path, e.message, { ...problem, params: { ...problem.params, date: named } });
      }
    }
    throw e;
  }
}

function optional<T>(
  o: Obj,
  key: string,
  path: string,
  check: (v: unknown, path: string) => T,
): T | undefined {
  return o[key] === undefined ? undefined : check(o[key], `${path}.${key}`);
}

function weekdays(v: unknown, path: string): Weekday[] {
  const days = array(v, path, WEEKDAYS.length).map((d, i) => oneOf(d, `${path}[${i}]`, WEEKDAYS));
  if (new Set(days).size !== days.length) fail(path, 'must not repeat a day');
  return days;
}

function distance(v: unknown, path: string): Distance {
  if (typeof v === 'string') return oneOf(v, path, STANDARD_DISTANCES);
  if (typeof v === 'object' && v !== null && Object.hasOwn(v, 'customM')) {
    knownFields(v as Obj, path, ['customM']);
    const maxM = MAX_CUSTOM_DISTANCE_M;
    const customM = num((v as Obj).customM, `${path}.customM`, 0, maxM, true, {
      code: 'race-distance-range',
      params: { maxM },
    });
    return { customM };
  }
  return fail(path, 'must be a standard distance or { customM }');
}

function hrZones(v: unknown, path: string): HrZones {
  const raw = array(v, path, HR_ZONE_COUNT);
  if (raw.length !== HR_ZONE_COUNT) fail(path, `must have ${HR_ZONE_COUNT} zones`);
  const zones: ZoneRange[] = [];
  raw.forEach((z, i) => {
    const p = `${path}[${i}]`;
    const zone = object(z, p, ['min', 'max']);
    const min = num(zone.min, `${p}.min`, 0, MAX_HR_RANGE.max, true);
    const max = num(zone.max, `${p}.max`, 0, MAX_HR_RANGE.max, true);
    if (min >= max) fail(p, 'min must be below max');
    const prev = zones[i - 1];
    if (prev && (min < prev.min || max <= prev.max)) fail(p, 'zones must ascend');
    zones.push({ min, max });
  });
  return zones as unknown as HrZones;
}

// The fields of a runner that say when they run; `path` prefixes the field names in errors
export function runDays(r: Obj, path: string): RunDays {
  const runsPerWeek = int(
    r.runsPerWeek,
    `${path}.runsPerWeek`,
    RUNS_PER_WEEK_RANGE.min,
    RUNS_PER_WEEK_RANGE.max,
  );
  const availableDays = weekdays(r.availableDays, `${path}.availableDays`);
  if (runsPerWeek > availableDays.length) {
    fail(`${path}.runsPerWeek`, 'cannot exceed the number of available days', {
      code: 'runs-exceed-days',
    });
  }
  const longRunDay = oneOf(r.longRunDay, `${path}.longRunDay`, WEEKDAYS);
  if (!availableDays.includes(longRunDay)) {
    fail(`${path}.longRunDay`, 'must be one of the available days', { code: 'long-run-day' });
  }
  return { availableDays, longRunDay, runsPerWeek };
}

function runner(v: unknown): Runner {
  const r = object(v, 'runner', [
    'level',
    'runsPerWeek',
    'availableDays',
    'longRunDay',
    'injuryHistory',
    'injuryNotes',
    'age',
    'maxHr',
    'lthr',
    'hrZones',
    'canRunContinuouslyMinutes',
  ]);
  const level = int(r.level, 'runner.level', LEVEL_RANGE.min, LEVEL_RANGE.max) as Level;
  const { runsPerWeek, availableDays, longRunDay } = runDays(r, 'runner');
  const injuryHistory = bool(r.injuryHistory, 'runner.injuryHistory');
  const injuryNotes = optional(r, 'injuryNotes', 'runner', (x, p) =>
    text(x, p, { code: 'notes-too-long', params: { maxChars: MAX_TEXT_LENGTH } }),
  );
  const age = optional(r, 'age', 'runner', (x, p) => int(x, p, AGE_RANGE.min, AGE_RANGE.max));
  const maxHr = optional(r, 'maxHr', 'runner', (x, p) =>
    num(x, p, MAX_HR_RANGE.min, MAX_HR_RANGE.max),
  );
  const lthr = optional(r, 'lthr', 'runner', (x, p) => num(x, p, LTHR_RANGE.min, LTHR_RANGE.max));
  const zones = optional(r, 'hrZones', 'runner', hrZones);
  const minutes = optional(r, 'canRunContinuouslyMinutes', 'runner', (x, p) =>
    num(x, p, 0, MAX_CONTINUOUS_MINUTES),
  );
  return {
    level,
    runsPerWeek,
    availableDays,
    longRunDay,
    injuryHistory,
    ...(injuryNotes !== undefined && { injuryNotes }),
    ...(age !== undefined && { age }),
    ...(maxHr !== undefined && { maxHr }),
    ...(lthr !== undefined && { lthr }),
    ...(zones !== undefined && { hrZones: zones }),
    ...(minutes !== undefined && { canRunContinuouslyMinutes: minutes }),
  };
}

export const RESULT_SOURCES: readonly NonNullable<RaceResult['source']>[] = [
  'timeTrial',
  'tuneUp',
  'training',
];

export function raceResult(v: unknown, p: string, named?: ProblemDate): RaceResult {
  const res = object(v, p, ['distanceM', 'timeS', 'date', 'source']);
  const distanceM = num(res.distanceM, `${p}.distanceM`, 0, MAX_RESULT_DISTANCE_M, true, {
    code: 'result-distance',
    params: { maxM: MAX_RESULT_DISTANCE_M },
  });
  const timeS = num(res.timeS, `${p}.timeS`, 0, MAX_RESULT_TIME_S, true, {
    code: 'result-time',
    params: { maxS: MAX_RESULT_TIME_S },
  });
  const dateStr = res.date as string;
  date(dateStr, `${p}.date`, named);
  const source = optional<NonNullable<RaceResult['source']>>(res, 'source', p, (x, q) =>
    oneOf(x, q, RESULT_SOURCES),
  );
  const vdot = vdotFromResult(distanceM, timeS);
  if (!(vdot >= VDOT_RANGE.min && vdot <= VDOT_RANGE.max)) {
    fail(p, 'is not a realistic running result', { code: 'result-unrealistic' });
  }
  return { distanceM, timeS, date: dateStr, ...(source !== undefined && { source }) };
}

function fitness(v: unknown): Fitness {
  const f = object(v, 'fitness', ['results', 'weeklyVolumeKm', 'longestRunKm', 'conversionPace']);
  const results = array(f.results, 'fitness.results', MAX_RESULTS).map((x, i) =>
    raceResult(x, `fitness.results[${i}]`, 'result'),
  );
  const weeklyVolumeKm = optional(f, 'weeklyVolumeKm', 'fitness', (x, p) =>
    num(x, p, 0, MAX_WEEKLY_VOLUME_KM, false, {
      code: 'weekly-volume-max',
      params: { maxKm: MAX_WEEKLY_VOLUME_KM },
    }),
  );
  const longestRunKm = optional(f, 'longestRunKm', 'fitness', (x, p) =>
    num(x, p, 0, MAX_LONGEST_RUN_KM, false, {
      code: 'longest-run-max',
      params: { maxKm: MAX_LONGEST_RUN_KM },
    }),
  );
  const conversionPace = optional(f, 'conversionPace', 'fitness', (x, p) =>
    num(
      x,
      p,
      paceAtFraction(VDOT_RANGE.max, CONVERSION_PACE_FRACTION),
      paceAtFraction(VDOT_RANGE.min, CONVERSION_PACE_FRACTION),
    ),
  );
  return {
    results,
    ...(weeklyVolumeKm !== undefined && { weeklyVolumeKm }),
    ...(longestRunKm !== undefined && { longestRunKm }),
    ...(conversionPace !== undefined && { conversionPace }),
  };
}

export function style(v: unknown, path = 'style'): Style {
  const s = object(v, path, ['volume', 'difficulty']);
  return {
    volume: oneOf(s.volume, `${path}.volume`, ['steady', 'progressive']),
    difficulty: oneOf(s.difficulty, `${path}.difficulty`, [
      'comfortable',
      'balanced',
      'challenging',
    ]),
  };
}

export function distanceUnit(v: unknown, path = 'unit'): DistanceUnit {
  return oneOf(v, path, ['km', 'mi']);
}

function strength(v: unknown): StrengthPrefs {
  const s = object(v, 'strength', [
    'enabled',
    'sessionsPerWeek',
    'availableDays',
    'legDay',
    'focus',
    'minutes',
    'equipment',
  ]);
  const enabled = bool(s.enabled, 'strength.enabled');
  const sessionsPerWeek = int(
    s.sessionsPerWeek,
    'strength.sessionsPerWeek',
    STRENGTH_SESSIONS_RANGE.min,
    STRENGTH_SESSIONS_RANGE.max,
  ) as StrengthPrefs['sessionsPerWeek'];
  const availableDays = weekdays(s.availableDays, 'strength.availableDays');
  const legDay = oneOf(s.legDay, 'strength.legDay', ['withHardRuns', 'separate']);
  const focus = oneOf(s.focus, 'strength.focus', ['overall', 'running']);
  if (!STRENGTH_MINUTES.includes(s.minutes as StrengthMinutes)) {
    fail('strength.minutes', `must be one of ${STRENGTH_MINUTES.join(', ')}`);
  }
  const minutes = s.minutes as StrengthMinutes;
  const equipment = oneOf(s.equipment, 'strength.equipment', ['gym', 'dumbbells', 'none']);
  if (enabled && sessionsPerWeek > availableDays.length) {
    fail('strength.sessionsPerWeek', 'cannot exceed the number of strength days', {
      code: 'strength-exceeds-days',
    });
  }
  return { enabled, sessionsPerWeek, availableDays, legDay, focus, minutes, equipment };
}

const REQUEST_FIELDS = [
  'kind',
  'startDate',
  'runner',
  'fitness',
  'style',
  'strength',
  'unit',
] as const;
const KIND_FIELDS: Record<PlanRequest['kind'], readonly string[]> = {
  race: ['race'],
  runWalk: [],
  base: ['base'],
  recovery: ['recoveringFrom'],
};

export const PLAN_KINDS: readonly PlanKind[] = ['race', 'runWalk', 'base', 'recovery'];

export const GOAL_PACE_PROBLEM: Problem = {
  code: 'goal-pace',
  params: {
    fastSPerKm: GOAL_PACE_RANGE_S_PER_KM.fast,
    slowSPerKm: GOAL_PACE_RANGE_S_PER_KM.slow,
  },
};

export function checkedGoalTimeS(goalTimeS: unknown, distanceM: number, field: string): number {
  const { fast, slow } = GOAL_PACE_RANGE_S_PER_KM;
  const problem = GOAL_PACE_PROBLEM;
  if (typeof goalTimeS !== 'number' || !Number.isInteger(goalTimeS) || goalTimeS <= 0) {
    throw new InvalidRequestError(field, 'must be a positive whole number', problem);
  }
  const pace = goalTimeS / (distanceM / 1000);
  if (pace < fast || pace > slow) {
    throw new InvalidRequestError(field, 'must give a pace from 2:30 to 15:00 per km', problem);
  }
  return goalTimeS;
}

export function validateRequest(req: unknown): PlanRequest {
  const r = object(req, '');
  const kind = oneOf(r.kind, 'kind', PLAN_KINDS);
  knownFields(r, '', [...REQUEST_FIELDS, ...KIND_FIELDS[kind]]);
  const startDate = r.startDate as string;
  const startDay = date(startDate, 'startDate', 'planStart');
  const unit = r.unit === undefined ? undefined : distanceUnit(r.unit);
  const common = {
    startDate,
    runner: runner(r.runner),
    fitness: fitness(r.fitness),
    style: style(r.style),
    strength: strength(r.strength),
    ...(unit !== undefined && { unit }),
  };

  if (kind === 'race') {
    if (common.runner.runsPerWeek < MIN_RACE_RUNS_PER_WEEK) {
      fail('runner.runsPerWeek', `must be at least ${MIN_RACE_RUNS_PER_WEEK} for a race plan`, {
        code: 'race-min-runs',
        params: { min: MIN_RACE_RUNS_PER_WEEK },
      });
    }
    const race = object(r.race, 'race', ['date', 'distance', 'elevation', 'name', 'goalTimeS']);
    const raceDate = race.date as string;
    const raceDay = date(raceDate, 'race.date', 'race');
    if (raceDay <= startDay)
      fail('race.date', 'must be after startDate', { code: 'race-before-start' });
    // A result may come from inside the plan (recalibration), never from after the race
    common.fitness.results.forEach((res, i) => {
      if (parseIsoDate(res.date) > raceDay) {
        fail(`fitness.results[${i}].date`, 'must not be after race.date', {
          code: 'result-after-race',
        });
      }
    });
    const name = optional(race, 'name', 'race', (x, p) =>
      text(x, p, { code: 'name-too-long', params: { maxChars: MAX_TEXT_LENGTH } }),
    );
    const distanceValue = distance(race.distance, 'race.distance');
    const goalTimeS = optional(race, 'goalTimeS', 'race', (x, p) =>
      checkedGoalTimeS(x, distanceMetres(distanceValue), p),
    );
    return {
      ...common,
      kind,
      race: {
        date: raceDate,
        distance: distanceValue,
        elevation: oneOf(race.elevation, 'race.elevation', ['flat', 'rolling', 'hilly']),
        ...(name !== undefined && { name }),
        ...(goalTimeS !== undefined && { goalTimeS }),
      },
    };
  }
  if (kind === 'base') {
    const base = object(r.base, 'base', ['ceilingKm', 'weeks']);
    const ceilingKm = num(base.ceilingKm, 'base.ceilingKm', 0, MAX_CEILING_KM, true);
    const weeks = optional(base, 'weeks', 'base', (x, p) =>
      int(x, p, MIN_BASE_WEEKS, MAX_BASE_WEEKS),
    );
    return { ...common, kind, base: { ceilingKm, ...(weeks !== undefined && { weeks }) } };
  }
  if (kind === 'recovery') {
    const from = object(r.recoveringFrom, 'recoveringFrom', ['distance', 'date']);
    const fromDate = from.date as string;
    const dist = distance(from.distance, 'recoveringFrom.distance');
    if (date(fromDate, 'recoveringFrom.date', 'race') > startDay) {
      fail('recoveringFrom.date', 'must not be after startDate', { code: 'recovery-before-race' });
    }
    return { ...common, kind, recoveringFrom: { distance: dist, date: fromDate } };
  }
  return { ...common, kind };
}
