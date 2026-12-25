import { ACTIVITY_TYPES, PROBLEM_CODES, RUN_NAME_IDS } from '@plansays/engine';
import type {
  ActivitySession,
  ChangeNote,
  PlanKind,
  PlanRequest,
  Problem,
  RaceSession,
  Reason,
  ReasonCode,
  RunSession,
  Runner,
  Session,
  StepCode,
  StepLabel,
  StrengthPrefs,
  StrengthSession,
  TuneUpSession,
  WeekTotals,
} from '@plansays/engine';
import type { Grants } from './accessList.js';
import type { LostData, SyncedOperation } from './codes.js';
import { EXERCISE_NAMES } from './en/exercises.js';
import type { Format } from './format.js';
import type { LostCounts } from './lostData.js';
import type { Text } from './text.js';

// Values for the entries that take some, the same for every language, so that each entry can be read
// and checked as text. Several where a language can change with the value: 1, 2, 5 and 10 differ in
// plurals, endings and articles

type Call = (...args: never[]) => unknown;
type Some<A> = readonly [A, ...A[]];

// Some<A>: the entry is one text. By name: it holds many texts, each by its code
type Cases<A> = Some<A> | { readonly [code: string]: Some<A> };

type HasCall<T> = T extends Call
  ? true
  : T extends string | readonly unknown[]
    ? false
    : true extends { [K in keyof T]: HasCall<T[K]> }[keyof T]
      ? true
      : false;

// An entry with values and no example here does not compile
type Examples<T> = T extends (...args: infer A) => infer R
  ? [R] extends [boolean]
    ? 'notText'
    : Cases<A>
  : { readonly [K in keyof T as HasCall<T[K]> extends true ? K : never]: Examples<T[K]> };

type Shown = Omit<Text, 'format'> & {
  readonly format: Omit<Format, 'unbroken' | `${string}Parts`>;
};

const byCode = <C extends string, A extends readonly unknown[] | []>(
  codes: readonly C[],
  args: (code: C) => Some<A>,
): Record<C, Some<A>> =>
  Object.fromEntries(codes.map((code) => [code, args(code)])) as Record<C, Some<A>>;

const keysOf = <K extends string>(record: Record<K, unknown>): K[] => Object.keys(record) as K[];

const TODAY = '2026-12-09'; // a Wednesday
const CONTEXT = { unit: 'km', today: TODAY } as const;

const RUNNER: Runner = {
  level: 4,
  runsPerWeek: 4,
  availableDays: ['mon', 'tue', 'thu', 'sat'],
  longRunDay: 'sat',
  injuryHistory: false,
  age: 35,
};

const STRENGTH: StrengthPrefs = {
  enabled: true,
  sessionsPerWeek: 2,
  availableDays: ['wed', 'thu'],
  legDay: 'withHardRuns',
  focus: 'overall',
  minutes: 45,
  equipment: 'gym',
};

const ANSWERS = {
  startDate: '2026-11-23',
  runner: RUNNER,
  fitness: { results: [] },
  style: { volume: 'progressive', difficulty: 'balanced' },
  strength: STRENGTH,
} as const;

const RACE = { date: '2027-01-24', distance: '10k', elevation: 'flat' } as const;
const NAMED = 'Balaton Félmaraton';

const PLANS: { [K in PlanKind]: Extract<PlanRequest, { kind: K }> } = {
  race: { ...ANSWERS, kind: 'race', race: RACE },
  runWalk: { ...ANSWERS, kind: 'runWalk' },
  base: { ...ANSWERS, kind: 'base', base: { ceilingKm: 50 } },
  recovery: {
    ...ANSWERS,
    kind: 'recovery',
    recoveringFrom: { distance: 'marathon', date: '2026-11-22' },
  },
};
const NAMED_PLAN: PlanRequest = {
  ...PLANS.race,
  race: { ...RACE, distance: 'half', name: NAMED },
};

const RUN: RunSession = {
  kind: 'run',
  id: 'run',
  date: '2026-12-08',
  templateId: 'reps-400',
  nameId: 'reps-400',
  purpose: 'speed',
  quality: true,
  effort: 5,
  why: [],
  estimatedDurationS: 2700,
  estimatedDistanceM: 8000,
  blocks: [],
};
const RACE_DAY: RaceSession = {
  kind: 'race',
  id: 'race',
  date: '2027-01-24',
  distanceM: 10_000,
  targetTimeS: 2980,
  effort: 5,
  why: [],
};
const TUNE_UP: TuneUpSession = {
  kind: 'tuneUp',
  id: 'tuneUp',
  date: '2026-12-27',
  distanceM: 5000,
  targetTimeS: 1450,
  goal: false,
  effort: 5,
  why: [],
};
const STRENGTH_DAY: StrengthSession = {
  kind: 'strength',
  id: 'strength',
  date: '2026-12-10',
  type: 'lower',
  intensity: 'moderate',
  minutes: 45,
  slot: 'A',
  why: [],
};
const HIKE: ActivitySession = {
  kind: 'activity',
  id: 'activity',
  date: '2026-12-12',
  type: 'hike',
  minutes: 150,
  effort: 3,
  why: [],
};
const weekOf = (hours: number, plannedDistanceM?: number): WeekTotals => ({
  plannedDurationS: hours * 3600,
  ...(plannedDistanceM !== undefined && { plannedDistanceM }),
});
const WEEK_CHANGES: Some<[number, WeekTotals, WeekTotals, 'km']> = [
  [6, weekOf(4, 39_000), weekOf(5.5, 55_000), 'km'],
  [1, weekOf(4), weekOf(2.5), 'km'],
];
const LOGGED = { type: 'swim', amount: { seconds: 2400 } } as const;
const LOGGED_RIDE = { type: 'cycle', amount: { metres: 24_300 } } as const;

const PACED = { pace: { fast: 240, slow: 250 }, effort: 5 } as const;
const ZONE_LIMITS = [120, 140, 155, 170] as const;
const USED_AT = '2026-12-09T09:05:42.000Z';
const GRANTS: Grants = {
  plan: 'change',
  runs: 'see',
  fitness: 'none',
  profile: 'none',
  strength: 'none',
};

const PROBLEM: Problem = { code: 'plan-too-short', params: { minWeeks: 6, availableWeeks: 4 } };
const GENERAL: Problem = { code: 'general' };

type With<T, C> = Extract<T, { readonly code: C; readonly params: unknown }>;
type ParamsByCode<T extends { readonly code: string }, C extends T['code']> = {
  readonly [K in C]: Some<With<T, K>['params']>;
};
type CodeWithParams = Extract<Problem, { readonly params: unknown }>['code'];

const PROBLEMS: ParamsByCode<Problem, CodeWithParams> = {
  'bad-date': [
    { date: 'date', why: 'format' },
    { date: 'start', why: 'format' },
    { date: 'race', why: 'format' },
    { date: 'result', why: 'format' },
    { date: 'run', why: 'format' },
  ],
  'date-year': [{ date: 'race', maxYear: 9000 }],
  'date-past': [{ date: 'start' }, { date: 'race' }],
  'date-outside-plan': [{ date: 'date' }],
  'plan-too-short': [
    { minWeeks: 6, availableWeeks: 0 },
    { minWeeks: 6, availableWeeks: 1 },
    { minWeeks: 10, availableWeeks: 5 },
  ],
  'plan-too-long': [{ start: '2027-02-01' }],
  'race-distance-range': [{ maxM: 100_000 }],
  'goal-pace': [{ fastSPerKm: 150, slowSPerKm: 600 }],
  'name-too-long': [{ maxChars: 60 }],
  'notes-too-long': [{ maxChars: 500 }],
  'weekly-volume-max': [{ maxKm: 300 }],
  'longest-run-max': [{ maxKm: 100 }],
  'race-min-runs': [{ min: 3 }],
  'no-layout': [{ runs: 1 }, { runs: 5 }],
  'result-distance': [{ maxM: 100_000 }],
  'result-time': [{ maxS: 86_400 }],
  'no-week-left': [{ after: 'today' }, { after: 'result' }],
  'move-after-plan': [{ until: '2027-01-24' }],
  'only-run': [{ action: 'shorten' }, { action: 'ease' }],
  'time-trial': [{ action: 'shorten' }, { action: 'ease' }],
  'session-logged': [{ action: 'shorten' }, { action: 'ease' }],
  'shorten-min-time': [{ minutes: 15 }],
  'shorten-min-distance': [{ metres: 3000 }],
  'trip-too-long': [{ days: 28 }],
  'ease-days': [{ min: 3, max: 14 }],
  'ease-back-too-soon': [{ days: 7 }],
  'heat-range': [{ minC: 16, maxC: 50 }],
  'second-hot-day': [{ date: '2026-12-15' }],
  'stay-too-long': [{ days: 60 }],
  'altitude-range': [{ minM: 1001, maxM: 5000 }],
  'repeated-week': [{ what: 'days' }, { what: 'style' }, { what: 'unit' }],
  'no-goal-race': [{ for: 'goalTime' }, { for: 'tuneUp' }],
  'tune-up-near-race': [{ days: 7 }, { days: 10 }, { days: 14 }, { days: 21 }],
  'tune-up-near-another': [{ days: 7 }, { days: 10 }, { days: 14 }],
  'tune-up-too-short': [{ minM: 3000 }],
  'tune-up-not-shorter': [{ minM: 3000, raceM: 10_000 }],
  'tune-up-name': [{ minChars: 1, maxChars: 60 }],
  'activity-minutes': [{ min: 5, max: 1440 }],
  'activity-day-full': [{ max: 3 }],
  'max-hr-range': [{ min: 100, max: 240 }],
  'rest-hr-range': [{ min: 30, max: 100 }],
  'zone-limit-range': [{ min: 60, max: 240 }],
  'effort-range': [{ min: 1, max: 10 }],
  'rep-speeds-too-many': [{ count: 1 }, { count: 6 }],
  'rep-speeds-count': [{ count: 1 }, { count: 6 }],
  'rep-speed-range': [{ minKph: 4, maxKph: 25 }],
  'rep-speed-step': [{ step: 0.1, unit: 'km' }],
};

// Each of the values with its code. The compiler can't follow a code to its own values, so the types
// of PROBLEMS and REASONS check them
const withCode = <T extends Problem | Reason>(
  code: T['code'],
  values: readonly unknown[] | null,
): Some<[T, 'km']> => {
  const said: unknown = values === null ? [{ code }] : values.map((params) => ({ code, params }));
  return (said as T[]).map((v): [T, 'km'] => [v, 'km']) as [[T, 'km'], ...[T, 'km'][]];
};

const HARD_WEEKS: readonly Reason[] = [4, 5, 9, 10, 11].map((week) => ({
  code: 'QUALITY_REDUCED',
  params: { from: 2, to: 1, week },
}));

// null: a reason without values
const REASONS: {
  readonly [C in ReasonCode]: With<Reason, C> extends never
    ? null
    : Some<With<Reason, C>['params']>;
} = {
  PHASE_PURPOSE: [
    { phase: 'leadIn' },
    { phase: 'runWalk' },
    { phase: 'base' },
    { phase: 'build' },
    { phase: 'peak' },
    { phase: 'taper' },
    { phase: 'recovery' },
  ],
  SESSION_PURPOSE: [
    { nameId: 'intervals-1000', purpose: 'vo2max' },
    { nameId: 'tempo-continuous', purpose: 'threshold' },
    { nameId: 'reps-400', purpose: 'speed' },
    { nameId: 'long-easy', purpose: 'endurance' },
    { nameId: 'marathon-pace', purpose: 'raceSpecific' },
    { nameId: 'recovery-run', purpose: 'recovery' },
    { nameId: 'easy', purpose: 'aerobic' },
    { nameId: 'time-trial-5k', purpose: 'test' },
  ],
  CUTBACK_WEEK: null,
  TIME_TRIAL_RECALIBRATE: null,
  TIME_TRIAL_ESTIMATED_FITNESS: null,
  TAPER_WEEK: null,
  RACE_DAY: null,
  RACE_FORECAST: [{ weeks: 1 }, { weeks: 12 }],
  LEAD_IN_WEEK: null,
  PLAN_SHORT: [{ weeks: 5, recommended: 10 }],
  RESULT_OLD: [{ days: 100 }],
  RUN_WALK_PLAN_SUGGESTED: [
    { weeksNeeded: 9, weeksAvailable: 0 },
    { weeksNeeded: 9, weeksAvailable: 1 },
    { weeksNeeded: 9, weeksAvailable: 5 },
  ],
  QUALITY_REDUCED: [
    { from: 2, to: 1, week: 7 },
    { from: 2, to: 0, week: 5 },
    { from: 1, to: 0, week: 1 },
  ],
  STRENGTH_DOWNGRADED: [
    {
      from: { type: 'lower', intensity: 'moderate' },
      to: { type: 'core', intensity: 'light' },
      week: 5,
    },
    {
      from: { type: 'full', intensity: 'heavy' },
      to: { type: 'upper', intensity: 'moderate' },
      week: 10,
    },
  ],
  STRENGTH_DROPPED: [
    { type: 'lower', week: 2 },
    { type: 'core', week: 5 },
  ],
  STRENGTH_PLACEMENT: [
    { type: 'lower', reason: 'withHardRun' },
    { type: 'upper', reason: 'qualityDay' },
    { type: 'full', reason: 'restDay' },
    { type: 'core', reason: 'easyDay' },
  ],
  INJURY_GROWTH_REDUCED: null,
  RUN_WALK_WEEK: [{ row: 1 }, { row: 5 }],
  VOLUME_LIMITED_BY_RUNS: [{ runsPerWeek: 4 }, { runsPerWeek: 1 }],
  RUNS_REDUCED: [{ from: 4, to: 3, week: 7 }],
  TIME_TRIAL_SKIPPED: [{ week: 5 }],
  AWAY_EASY: [{ week: 5 }],
  EASING: [{ week: 5 }],
  RETURN: [{ week: 5 }],
  TUNE_UP: [{ week: 5 }],
  TUNE_UP_BEFORE: [{ week: 5 }],
  TUNE_UP_AFTER: [{ week: 5 }],
  SHORTENED: [
    { week: 5, easy: false },
    { week: 5, easy: true },
  ],
  EASED_FOR_ACTIVITY: [{ week: 5 }],
  MOVED_FOR_ACTIVITY: [{ type: 'hike', date: '2026-12-12' }],
  SHORTENED_FOR_ACTIVITY: [{ type: 'swim', date: '2026-12-10' }],
  ACTIVITY_CLASH_KEPT: [{ type: 'cycle', date: '2026-12-13' }],
  ACTIVITY_NEAR_RACE: [{ type: 'hike', date: '2026-12-12' }],
  PLANNED_ACTIVITY: [{ type: 'hike' }, { type: 'other' }],
  MOVED_HARD_ADJACENT: [{ week: 5, first: '2026-12-08', second: '2026-12-09' }],
  MOVED_STRENGTH_AFTER_LONG: [{ week: 5, date: '2026-12-13' }],
  MOVED_STRENGTH_BEFORE_HARD: [{ week: 5, date: '2026-12-07' }],
  MOVED_RUN_UNAVAILABLE: [{ week: 5, date: '2026-12-09' }],
  START_VOLUME_RAISED: [
    { fromKm: 10, toKm: 16, stated: true },
    { fromKm: 10, toKm: 16, stated: false },
  ],
  QUALITY_FIT_TO_WEEK: [
    { from: 2, to: 1, week: 5 },
    { from: 1, to: 0, week: 2 },
  ],
  STYLE_RECOMMENDED: [
    { basis: 'runWalk' },
    { basis: 'recovery' },
    { basis: 'newer' },
    { basis: 'injury' },
    { basis: 'regular' },
    { basis: 'experienced' },
  ],
  REALIGN_LATE: [
    { daysOff: 10, goal: true },
    { daysOff: 10, goal: false },
    { daysOff: 60, goal: true },
  ],
  HOT_DAY: [
    { celsius: 27, pct: 3.1, paces: true },
    { celsius: 32, pct: 5, paces: false },
  ],
  ALTITUDE: [
    { metres: 1500, pct: 3, paces: true, reps: false },
    { metres: 2100, pct: 6.6, paces: true, reps: true },
    { metres: 3000, pct: 12, paces: false, reps: false },
  ],
};

const CHANGES: { readonly [K in ChangeNote['kind']]: Some<ChangeNote & { readonly kind: K }> } = {
  move: [
    { kind: 'move', session: 'easy', fromDate: '2026-12-10', toDate: '2026-12-12' },
    { kind: 'move', session: 'strength', fromDate: '2026-12-10', toDate: '2026-12-09' },
    { kind: 'move', session: 'long-easy', fromDate: '2026-12-07', toDate: '2026-12-06' },
  ],
  movedToRunDay: [
    { kind: 'movedToRunDay', session: 'easy', fromDate: '2026-12-10', toDate: '2026-12-12' },
  ],
  shorten: [
    {
      kind: 'shorten',
      session: 'long-easy',
      date: '2026-12-12',
      target: { metres: 5200, unit: 'km' },
    },
    { kind: 'shorten', session: 'run-walk', date: '2026-12-12', target: { seconds: 1800 } },
  ],
  easeOff: [{ kind: 'easeOff', start: '2026-12-10', days: 5 }],
  goAway: [
    { kind: 'goAway', start: '2026-12-21', end: '2026-12-23', running: 'none' },
    { kind: 'goAway', start: '2026-12-28', end: '2027-01-03', running: 'easy' },
  ],
  days: [{ kind: 'days', from: '2026-12-14' }],
  style: [{ kind: 'style', from: '2026-12-14' }],
  unit: [
    { kind: 'unit', from: '2026-12-14', unit: 'km' },
    { kind: 'unit', from: '2026-12-14', unit: 'mi' },
  ],
  tuneUp: [
    { kind: 'tuneUp', date: '2026-12-27', distanceM: 5000 },
    { kind: 'tuneUp', date: '2026-12-27', distanceM: 21_097.5, name: NAMED },
    { kind: 'tuneUp', date: '2026-12-27', distanceM: 1609 },
  ],
  goalTime: [{ kind: 'goalTime', timeS: 2980 }, { kind: 'goalTime' }],
  easeBackIn: [{ kind: 'easeBackIn' }],
  pacesFromTraining: [{ kind: 'pacesFromTraining' }],
  addActivity: [
    { kind: 'addActivity', date: '2026-12-12', type: 'hike' },
    { kind: 'addActivity', date: '2026-12-12', type: 'other' },
  ],
  removeActivity: [{ kind: 'removeActivity', date: '2026-12-12', type: 'hike' }],
  hotDay: [
    { kind: 'hotDay', date: TODAY, value: 27, unit: 'C' },
    { kind: 'hotDay', date: '2026-12-15', value: 27, unit: 'C' },
  ],
  notHot: [
    { kind: 'notHot', date: TODAY },
    { kind: 'notHot', date: '2026-12-15' },
  ],
  altitude: [{ kind: 'altitude', start: '2026-12-21', end: '2026-12-25', value: 1500, unit: 'm' }],
  raceTime: [{ kind: 'raceTime', distanceM: 10_000, timeS: 2980 }],
  shortenAfter: [
    { kind: 'shortenAfter', session: 'long-easy', date: '2026-12-12', type: 'hike' },
    { kind: 'shortenAfter', session: 'long-easy', date: '2026-12-12', type: 'swim' },
  ],
  easeAfter: [
    { kind: 'easeAfter', session: 'long-easy', date: '2026-12-12', type: 'hike' },
    { kind: 'easeAfter', session: 'long-easy', date: '2026-12-12', type: 'swim' },
  ],
};

const OPERATIONS: Record<SyncedOperation, null> = {
  undo: null,
  dismissSuggestion: null,
  logSession: null,
  startPlan: null,
  lineUp: null,
  removeLined: null,
  dismissGoal: null,
  setRaceResult: null,
  advance: null,
  setUnit: null,
  setHr: null,
  setStartTime: null,
  recordRuns: null,
  deleteRuns: null,
  linkRun: null,
  unlinkRun: null,
  recordActivities: null,
  deleteActivities: null,
  importRuns: null,
};

// How many of each can't be read
const LOST: Record<LostData, Some<number>> = {
  run: [3, 1],
  activity: [2, 1],
  track: [5, 1],
  pastPlan: [1, 2],
  history: [2, 1],
  log: [2, 1],
  nextPlan: [1],
  linedUp: [1],
  raceResult: [1],
  racePlanId: [1],
  fitness: [1],
  startTimes: [1],
  unit: [1],
  theme: [1],
  language: [1],
  heartRate: [1],
  runs: [1],
  activities: [1],
  pastPlans: [1],
};

const WATCH_STEPS: { readonly [C in StepCode]: Some<[StepLabel & { readonly step: C }]> } = {
  warmup: [
    [{ step: 'warmup' }],
    [{ step: 'warmup', kph: 9.5, unit: 'km' }],
    [{ step: 'warmup', maxKph: 9.7, unit: 'km' }],
  ],
  run: [
    [{ step: 'run' }],
    [{ step: 'run', kph: 11.4, unit: 'km' }],
    [{ step: 'run', maxKph: 11.4, unit: 'km' }],
  ],
  walk: [[{ step: 'walk' }], [{ step: 'walk', kph: 5.5, unit: 'km' }]],
  recover: [
    [{ step: 'recover' }],
    [{ step: 'recover', kph: 8, unit: 'km' }],
    [{ step: 'recover', maxKph: 8, unit: 'km' }],
  ],
  cooldown: [
    [{ step: 'cooldown' }],
    [{ step: 'cooldown', kph: 9.5, unit: 'km' }],
    [{ step: 'cooldown', maxKph: 9.7, unit: 'km' }],
  ],
};

// The other kinds have the names of runName, tuneUpName and activityName
type NamedHere = Exclude<Session['kind'], 'run' | 'tuneUp' | 'activity'>;

const SESSION_NAMES: { readonly [K in NamedHere]: Some<[Session & { readonly kind: K }, 'km']> } = {
  race: [
    [{ ...RACE_DAY, distanceM: 5000 }, 'km'],
    [RACE_DAY, 'km'],
    [{ ...RACE_DAY, distanceM: 21_097.5 }, 'km'],
    [{ ...RACE_DAY, distanceM: 42_195 }, 'km'],
    [{ ...RACE_DAY, distanceM: 15_000 }, 'km'],
  ],
  strength: [[STRENGTH_DAY, 'km']],
};

const MOVED = { code: 'MOVED_FOR_ACTIVITY', type: 'hike' } as const;

export const EXAMPLES: Examples<Shown> = {
  activityName: byCode(ACTIVITY_TYPES, (type) => [[type]]),
  activityNoun: byCode(ACTIVITY_TYPES, (type) => [[type]]),
  exercise: byCode(keysOf(EXERCISE_NAMES), (id) => [[id]]),
  runName: byCode(RUN_NAME_IDS, (id) => [[id]]),
  sessionName: SESSION_NAMES,
  tuneUpName: [
    [{ distanceM: 5000 }, 'km'],
    [{ distanceM: 21_097.5 }, 'km'],
    [{ distanceM: 7500 }, 'km'],
  ],
  sourceName: [[{ bundleId: 'com.apple.health' }]],
  watchLimit: [['6:10/km']],
  watchStep: WATCH_STEPS,
  problem: byCode(PROBLEM_CODES, (code) =>
    withCode<Problem>(code, code in PROBLEMS ? PROBLEMS[code as CodeWithParams] : null),
  ),
  reason: byCode(keysOf(REASONS), (code) => withCode<Reason>(code, REASONS[code])),
  // Weeks that share one sentence
  warnings: [
    [HARD_WEEKS, 'km'],
    [
      [
        { code: 'RUNS_REDUCED', params: { from: 4, to: 3, week: 1 } },
        { code: 'RUNS_REDUCED', params: { from: 4, to: 3, week: 2 } },
        { code: 'TIME_TRIAL_SKIPPED', params: { week: 5 } },
        { code: 'TIME_TRIAL_SKIPPED', params: { week: 9 } },
      ],
      'km',
    ],
    [
      [2, 3].flatMap((week): Reason[] => [
        { code: 'QUALITY_FIT_TO_WEEK', params: { from: 2, to: 1, week } },
        {
          code: 'STRENGTH_DOWNGRADED',
          params: {
            from: { type: 'lower', intensity: 'moderate' },
            to: { type: 'core', intensity: 'light' },
            week,
          },
        },
        { code: 'STRENGTH_DROPPED', params: { type: 'lower', week } },
      ]),
      'km',
    ],
  ],
  change: byCode(keysOf(CHANGES), (kind) => {
    const [first, ...others] = CHANGES[kind] as Some<ChangeNote>;
    return [
      [first, CONTEXT],
      ...others.map((note): [ChangeNote, typeof CONTEXT] => [note, CONTEXT]),
    ];
  }),

  format: {
    decimal: [[1234.5, 1]],
    trimmed: [[7.5, 2]],
    whole: [[1234], [12_345]],
    measure: [['8', 'km']],
    pace: [[330, 'km']],
    paceUnit: [['km'], ['mi']],
    paceWithUnit: [[330, 'km']],
    paceCeiling: [[370, 'km']],
    paceRange: [[{ fast: 290, slow: 300 }, 'km']],
    speed: [[300, 'km']],
    speedCeiling: [[370, 'km']],
    speedRange: [[{ fast: 290, slow: 300 }, 'km']],
    speedNumber: [[11.4, 'km']],
    speedUnit: [['km'], ['mi']],
    distance: [
      [5200, 'km'],
      [8046.72, 'mi'],
    ],
    runDistance: [[5230, 'km']],
    raceDistance: [
      [10_000, 'km'],
      [21_097.5, 'km'],
      [42_195, 'km'],
      [21_097.5, 'mi'],
    ],
    volume: [
      [52_500, 'km'],
      [1_234_000, 'km'],
    ],
    climb: [[42, 'km']],
    distanceNumber: [[5200, 'km']],
    volumeNumber: [[1_234_000, 'km']],
    stepGoal: [
      [{ type: 'distance', metres: 400 }, 'km'],
      [{ type: 'time', seconds: 90 }, 'km'],
      [{ type: 'time', seconds: 600 }, 'km'],
      [{ type: 'open' }, 'km'],
    ],
    duration: [[2700], [3900]],
    minutes: [[90]],
    totalTime: [[526_800]],
    activityTime: [[2400], [9000]],
    hoursMinutes: [[2400], [3600], [9000]],
    about: [[2700]],
    raceTime: [[1450], [5400]],
    raceRange: [[2950, 3050]],
    heartRate: [[152]],
    heartRateRange: [[140, 152]],
    sets: [
      [3, { reps: 8 }],
      [3, { seconds: 40 }],
    ],
    temperature: [[27, 'C']],
    elevation: [[1500, 'm']],
    vdot: [[44]],
    timeOfDay: [[9, 5]],
    date: {
      day: [['2026-12-21', 'day']],
      short: [['2026-12-21', 'short']],
      shortYear: [['2026-12-21', 'shortYear']],
      long: [['2026-12-21', 'long']],
      full: [
        ['2026-12-21', 'full'],
        ['2026-01-21', 'full'],
        ['2026-02-21', 'full'],
        ['2026-03-21', 'full'],
        ['2026-04-21', 'full'],
        ['2026-05-21', 'full'],
        ['2026-06-21', 'full'],
        ['2026-07-21', 'full'],
        ['2026-08-21', 'full'],
        ['2026-09-21', 'full'],
        ['2026-10-21', 'full'],
        ['2026-11-21', 'full'],
      ],
      dayMonth: [['2026-12-21', 'dayMonth']],
      dayMonthYear: [['2026-12-21', 'dayMonthYear']],
      monthYear: [['2026-12-21', 'monthYear']],
      weekday: [
        ['2026-12-21', 'weekday'],
        ['2026-12-22', 'weekday'],
        ['2026-12-23', 'weekday'],
        ['2026-12-24', 'weekday'],
        ['2026-12-25', 'weekday'],
        ['2026-12-26', 'weekday'],
        ['2026-12-27', 'weekday'],
      ],
      weekdayDay: [['2026-12-21', 'weekdayDay']],
      weekdayShort: [['2026-12-21', 'weekdayShort']],
      dayName: [['2026-12-21', 'dayName']],
      dayNameShort: [['2026-12-21', 'dayNameShort']],
    },
    dateRange: [
      ['2026-12-21', '2026-12-27'],
      ['2026-12-28', '2027-01-03'],
    ],
    weekday: {
      narrow: [
        ['mon', 'narrow'],
        ['tue', 'narrow'],
        ['wed', 'narrow'],
        ['thu', 'narrow'],
        ['fri', 'narrow'],
        ['sat', 'narrow'],
        ['sun', 'narrow'],
      ],
      long: [
        ['mon', 'long'],
        ['tue', 'long'],
        ['wed', 'long'],
        ['thu', 'long'],
        ['fri', 'long'],
        ['sat', 'long'],
        ['sun', 'long'],
      ],
    },
    month: {
      short: [
        [0, 'short'],
        [1, 'short'],
        [2, 'short'],
        [3, 'short'],
        [4, 'short'],
        [5, 'short'],
        [6, 'short'],
        [7, 'short'],
        [8, 'short'],
        [9, 'short'],
        [10, 'short'],
        [11, 'short'],
      ],
      narrow: [
        [2, 'narrow'],
        [8, 'narrow'],
        [0, 'narrow'],
        [1, 'narrow'],
        [3, 'narrow'],
        [4, 'narrow'],
        [5, 'narrow'],
        [6, 'narrow'],
        [7, 'narrow'],
        [9, 'narrow'],
        [10, 'narrow'],
        [11, 'narrow'],
      ],
    },
  },

  shared: {
    weekdayTitle: [['2026-12-21'], ['2026-12-24']],
    runDays: {
      tooFew: [
        [4, 3],
        [2, 1],
      ],
    },
    raceCountdown: [[84], [47], [5], [1], [0], [-10]],
    planName: [
      [PLANS.race, 'km'],
      [PLANS.runWalk, 'km'],
      [PLANS.base, 'km'],
      [PLANS.recovery, 'km'],
    ],
  },

  welcome: {
    how: { why: [[true], [false]], asksNext: [[true], [false]] },
    without: { later: [[true], [false]] },
  },

  setup: {
    progress: [
      [2, 9],
      [5, 10],
    ],
    base: { weeks: [[1], [8]] },
    runWalk: { canRun: [[10], [1]] },
    start: { planLength: [[1], [12]] },
    strength: {
      tooFewDays: [
        [2, 1],
        [4, 2],
      ],
    },
    preview: {
      dates: [['2026-11-23', '2027-01-24']],
      planLength: [[1], [12]],
      leftOut: [['5 km', '2027-01-04']],
    },
    builtFrom: {
      race: [
        [RACE, 'km'],
        [{ ...RACE, distance: 'half', elevation: 'hilly', name: NAMED }, 'km'],
        [{ ...RACE, distance: { customM: 15_000 }, elevation: 'rolling' }, 'km'],
      ],
      base: [
        [{ ceilingKm: 50 }, 'km'],
        [{ ceilingKm: 42.5, weeks: 8 }, 'km'],
        [{ ceilingKm: 42.5, weeks: 1 }, 'km'],
      ],
      recovery: [
        [{ distance: 'marathon', date: '2026-11-22' }, 'km'],
        [{ distance: '5k', date: '2026-11-21' }, 'km'],
      ],
      you: [[RUNNER], [{ ...RUNNER, level: 1, injuryHistory: true }]],
      week: [[RUNNER], [{ ...RUNNER, runsPerWeek: 3 }]],
      fitness: [
        [{ results: [] }, 'km'],
        [
          {
            results: [{ distanceM: 10_000, timeS: 3120, date: '2026-11-15' }],
            weeklyVolumeKm: 34,
            longestRunKm: 11,
          },
          'km',
        ],
      ],
      runWalk: [[0], [5]],
      start: [['2026-11-23'], ['2026-12-01']],
      strength: [
        [STRENGTH],
        [
          {
            ...STRENGTH,
            sessionsPerWeek: 1,
            focus: 'running',
            equipment: 'none',
            legDay: 'separate',
          },
        ],
        [{ ...STRENGTH, equipment: 'dumbbells' }],
        [{ ...STRENGTH, enabled: false }],
      ],
      style: [
        [{ volume: 'steady', difficulty: 'comfortable' }],
        [{ volume: 'progressive', difficulty: 'balanced' }],
        [{ volume: 'progressive', difficulty: 'challenging' }],
      ],
    },
    startProblem: {
      'plan-too-short': [[{ code: 'plan-too-short', params: { minWeeks: 6, availableWeeks: 4 } }]],
    },
  },

  plan: {
    session: {
      size: [
        [RUN, 'km'],
        [HIKE, 'km'],
      ],
      nameAndSize: [
        [RUN, 'km'],
        [RACE_DAY, 'km'],
        [STRENGTH_DAY, 'km'],
      ],
      title: [
        [RUN, 'km'],
        [{ ...TUNE_UP, name: NAMED, distanceM: 21_097.5 }, 'km'],
      ],
      titleHasLength: 'notText',
      note: [[STRENGTH_DAY], [TUNE_UP], [{ ...TUNE_UP, goal: true }]],
      activityNote: [
        ['upcoming', undefined],
        ['upcoming', 1],
        ['upcoming', 3],
        ['upcoming', 5],
        ['done', undefined],
        ['done', 3],
        ['past', 5],
        ['done', 1],
        ['done', 5],
      ],
      forActivity: [[MOVED], [{ code: 'SHORTENED_FOR_ACTIVITY', type: 'swim' }]],
      dayLabel: [
        ['2026-12-07', 'rest', [], 'km'],
        ['2026-12-07', 'outsidePlan', [], 'km'],
        [
          '2026-12-08',
          [
            { session: RUN, state: 'done' },
            { session: { ...STRENGTH_DAY, date: '2026-12-08' }, state: 'missed' },
          ],
          [LOGGED],
          'km',
        ],
      ],
      rowLabel: [
        [{ session: RUN, state: 'upcoming' }, MOVED, [], 'km'],
        [{ session: STRENGTH_DAY, state: 'skipped' }, undefined, [LOGGED_RIDE], 'km'],
        [{ session: { ...RUN, nameId: 'easy' }, state: 'waiting' }, undefined, [], 'km'],
        [{ session: HIKE, state: 'upcoming', startTime: '9:00' }, undefined, [], 'km'],
        [{ session: TUNE_UP, state: 'upcoming' }, undefined, [], 'km'],
      ],
      effortShape: [[[2, 4, 1, 5, 3]]],
      strengthLength: [[STRENGTH_DAY], [{ ...STRENGTH_DAY, intensity: 'heavy' }]],
      tuneUpTarget: [[TUNE_UP], [{ ...TUNE_UP, goal: true }]],
      page: { result: [[2980]] },
      log: [
        [{ sessionId: 'run', date: TODAY, status: 'done' }],
        [{ sessionId: 'run', date: TODAY, status: 'done', where: 'treadmill', effort: 7 }],
        [{ sessionId: 'run', date: TODAY, status: 'done', where: 'outdoors', effort: 5 }],
        [{ sessionId: 'run', date: TODAY, status: 'skipped' }],
        [{ sessionId: 'run', date: TODAY, status: 'skipped', skipReason: 'ill' }],
        [{ sessionId: 'run', date: TODAY, status: 'skipped', skipReason: 'injured' }],
        [{ sessionId: 'run', date: TODAY, status: 'skipped', skipReason: 'noTime' }],
        [{ sessionId: 'run', date: TODAY, status: 'skipped', skipReason: 'tiredOrSore' }],
        [{ sessionId: 'run', date: TODAY, status: 'skipped', skipReason: 'other' }],
      ],
      runsOnDay: [[2], [1]],
      hrZone: [[2]],
      times: [[1], [6]],
      strengthItem: [
        [{ exerciseId: 'back-squat', sets: 3, reps: 8 }],
        [{ exerciseId: 'side-plank', sets: 3, seconds: 40, perSide: true }],
      ],
    },
    today: { outsidePlan: [['2026-11-23', '2027-01-24']] },
    header: {
      race: [
        [PLANS.race, '2026-12-27', TODAY, 'km'],
        [NAMED_PLAN, '2027-01-24', TODAY, 'km'],
      ],
      weeks: [
        [PLANS.recovery, 3, 'km'],
        [PLANS.recovery, 1, 'km'],
      ],
      openEnded: [[PLANS.base, 'km']],
    },
    overview: {
      week: [
        [1, { metres: 34_000 }, 'km'],
        [5, { seconds: 7200 }, 'km'],
      ],
      phase: [
        ['taper', 9, 9],
        ['build', 5, 8],
      ],
    },
    week: {
      title: [[1]],
      days: [[1], [2], [5], [10]],
      distanceDone: [[24_300, 40_000, 'km']],
      timeDone: [[4500, 7200]],
      ofPlan: [[6, 10]],
      earlier: [[1], [5]],
    },
    rows: {
      nextRecovery: [[1], [3]],
      nextStarts: [[PLANS.base, '2027-01-25', 'km']],
      fitness: [[10_000, 3113, 'km']],
      lastChange: [['2026-12-21']],
    },
    next: {
      recovery: [[1], [3]],
      starts: [[PLANS.base, '2027-01-25', 'km']],
      notBuilt: [
        [GENERAL, 'km'],
        [PROBLEM, 'km'],
      ],
      notExtended: [
        [GENERAL, 'km'],
        [PROBLEM, 'km'],
      ],
      notRestored: [
        [GENERAL, 'km'],
        [PROBLEM, 'km'],
      ],
    },
    past: { distanceDone: [[310_000, 342_000, 'km']], raceTime: [[2980]] },
    details: {
      hrZone: [[2]],
      vdot: [
        [44, false],
        [44, true],
      ],
    },
    changes: { undoesLater: [[1], [2]] },
    climb: [[42, 'km']],
  },

  adjust: {
    proposal: {
      weeks: [
        [3, 3],
        [3, 6],
      ],
      changesInWeek: [[1], [2], [5], [10]],
      moreWeeks: [[1], [5]],
      names: [
        [[], 'km'],
        [[HIKE, RACE_DAY], 'km'],
      ],
      sizes: [[[HIKE, RACE_DAY], 'km']],
      weekChange: WEEK_CHANGES,
      weekChangeSpoken: WEEK_CHANGES,
      recheck: { behind: [[1], [2]] },
    },
    suggestion: {
      activity: {
        summary: [
          [
            { type: 'hike', durationS: 10_800 },
            { when: 'yesterday', comparison: 'harder', run: 'long', runDay: 'today' },
          ],
          [
            { type: 'cycle', durationS: 5400 },
            { when: 'today', comparison: 'aboutAs', run: 'quality', runDay: 'tomorrow' },
          ],
          [
            { type: 'swim', durationS: 3000 },
            { when: 'today', comparison: 'nearly', run: 'long', runDay: 'tomorrow' },
          ],
        ],
      },
      missed: {
        summary: [
          [{ missed: 1, since: '2026-12-07', fullWeek: false }],
          [{ missed: 3, since: '2026-12-01', fullWeek: false }],
          [{ missed: 4, since: '2026-12-01', fullWeek: true }],
        ],
      },
      pace: {
        summary: [
          ['up', 44],
          ['down', 41.5],
        ],
      },
      skip: {
        summary: [
          [RUN, 'ill', TODAY, 'km'],
          [{ ...RUN, date: TODAY }, 'tiredOrSore', TODAY, 'km'],
          [RUN, 'injured', TODAY, 'km'],
        ],
      },
    },
    startProblem: { beforePlan: [['2026-12-01'], ['2026-12-14']] },
    startMonday: [
      ['2026-12-21', undefined],
      ['2026-12-21', 'today'],
      ['2026-12-21', 'nextWeek'],
    ],
    altitude: { hint: [[2500, 'm']] },
    move: {
      day: [
        [[], 'km'],
        [[RUN, STRENGTH_DAY], 'km'],
      ],
    },
    shorten: {
      between: [
        [{ leastM: 3000, mostM: 8000 }, 'km'],
        [{ leastS: 900, mostS: 3300 }, 'km'],
      ],
      enterBetween: [[{ leastM: 3000, mostM: 8000 }, 'km']],
    },
    heat: {
      title: [
        [TODAY, TODAY],
        ['2026-12-15', TODAY],
      ],
      hint: [[16, 30, 'C']],
    },
    log: { rep: [[1], [5]] },
  },

  health: {
    history: { reading: { count: [[120, 480]], note: [[undefined], ['2024-03']] } },
    importFailed: [
      ['runs', 9, 5],
      ['activities', 18, 30],
    ],
    notification: {
      effort: [['easy'], ['reps-400'], ['threshold-speed'], ['long-fast-finish']],
      treadmill: [['reps-400']],
      missedRuns: { body: [['14:02', '2026-12-13']] },
    },
  },

  progress: {
    dropped: [[1], [5]],
    monthTotal: [
      [52_500, '2026-12-01', 'km'],
      [80_000, '2026-08-01', 'km'],
    ],
    since: [
      ['2024-03-01', false],
      ['2024-03-12', true],
    ],
    volume: {
      title: [
        ['week', { start: '2026-12-07', end: '2026-12-13' }],
        ['month', { start: '2026-12-01', end: '2026-12-31' }],
        ['year', { start: '2026-01-01', end: '2026-12-31' }],
        ['all', { start: '2024-01-01', end: '2026-12-31' }],
      ],
      bar: [
        ['week', '2026-12-07', false],
        ['month', '2026-12-07', false],
        ['year', '2026-09-01', false],
        ['all', '2026-01-01', false],
      ],
      label: [
        [
          'week',
          { start: '2026-12-07', end: '2026-12-13' },
          [
            { start: '2026-12-07', distanceM: 8000 },
            { start: '2026-12-08', distanceM: 5200 },
          ],
          'km',
        ],
        [
          'month',
          { start: '2026-12-01', end: '2026-12-31' },
          [
            { start: '2026-12-01', distanceM: 34_000 },
            { start: '2026-12-07', distanceM: 40_000 },
          ],
          'km',
        ],
        [
          'year',
          { start: '2026-01-01', end: '2026-12-31' },
          [{ start: '2026-01-01', distanceM: 120_000 }],
          'km',
        ],
        ['all', { start: '2024-01-01', end: '2026-12-31' }, [], 'km'],
        ['week', { start: '2026-12-07', end: '2026-12-13' }, [], 'mi'],
        ['month', { start: '2026-12-01', end: '2026-12-31' }, [], 'mi'],
        ['year', { start: '2026-01-01', end: '2026-12-31' }, [], 'mi'],
        ['all', { start: '2024-01-01', end: '2026-12-31' }, [], 'mi'],
        [
          'all',
          { start: '2024-01-01', end: '2026-12-31' },
          [{ start: '2026-01-01', distanceM: 1_240_000 }],
          'km',
        ],
      ],
    },
    records: {
      distance: [[1000], [1609.344], [5000], [10_000], [21_097.5], [42_195]],
      date: [
        ['2026-09-22', TODAY],
        ['2025-09-22', TODAY],
      ],
    },
    run: {
      effort: [[7]],
      reps: { name: [[3]], target: [[{ minKph: 14.8, maxKph: 15.4 }, 'km']] },
      splits: {
        name: [
          [{ index: 3, distanceM: 1000 }, 'km'],
          [{ index: 9, distanceM: 420 }, 'km'],
        ],
        change: [
          [4, 'km'],
          [-7, 'km'],
        ],
      },
      heartRate: {
        chart: [
          ['distance', 152, 171],
          ['time', 152, 171],
        ],
      },
      zones: { short: [[2]], name: [[2]], share: [[35]] },
      unlink: {
        from: [['easy']],
        body: [
          ['easy', true],
          ['easy', false],
        ],
      },
      delete: { body: [[true], [false]] },
    },
    fitness: {
      source: {
        ownLine: [
          [{ from: 'level' }, 'ownLine', 'km'],
          [{ from: 'timeTrial', date: '2026-12-06' }, 'ownLine', 'km'],
          [{ from: 'training', date: '2026-12-06' }, 'ownLine', 'km'],
          [
            { from: 'tuneUp', race: { distanceM: 5000, date: '2026-12-06' }, inPlan: true },
            'ownLine',
            'km',
          ],
          [{ from: 'entered', race: { distanceM: 21_097.5, date: '2026-10-11' } }, 'ownLine', 'km'],
        ],
        inSentence: [
          [{ from: 'level' }, 'inSentence', 'km'],
          [{ from: 'timeTrial', date: '2026-12-06' }, 'inSentence', 'km'],
        ],
      },
      timeTrialCheck: [['2026-12-20']],
      tenKChange: [
        [179, '2026-09-22'],
        [-45, '2026-09-22'],
      ],
      trend: [
        [
          [
            { timeS: 3120, date: '2026-09-22' },
            { timeS: 2980, date: '2026-12-06' },
          ],
        ],
      ],
      cause: [
        [{ kind: 'plan', planKind: 'race' }, CONTEXT],
        [{ kind: 'plan', planKind: 'recovery' }, CONTEXT],
        [{ kind: 'raceResult' }, CONTEXT],
      ],
      basis: [
        [undefined, 'km'],
        [{ distanceM: 10_000, timeS: 2980, date: '2026-12-06' }, 'km'],
        [{ distanceM: 5000, timeS: 1450, date: '2026-12-06', source: 'timeTrial' }, 'km'],
        [{ distanceM: 21_097.5, timeS: 6600, date: '2026-12-06', source: 'tuneUp' }, 'km'],
        [{ distanceM: 10_000, timeS: 2980, date: '2026-12-06', source: 'training' }, 'km'],
      ],
    },
    paceCheck: {
      noData: [['2026-12-01']],
      since: [['2026-12-01']],
      notCounted: [
        ['2026-12-08', 'heat'],
        ['2026-12-08', 'altitude'],
        ['2026-12-08', 'both'],
      ],
      noPaces: [['2026-12-08']],
      effort: [[7]],
      session: [
        [
          { date: '2026-12-08', effort: 7, fastestKph: 15.2, slowestKph: 14.6 },
          { minKph: 14.8, maxKph: 15.4 },
          'km',
        ],
        [
          { date: '2026-12-08', fastestKph: 15.2, slowestKph: 14.6 },
          { minKph: 14.8, maxKph: 15.4 },
          'km',
        ],
      ],
    },
  },

  settings: {
    zonesRow: { max: [[185]] },
    footer: [['1.0.0']],
    zones: {
      maxHr: {
        fromAge: [
          [35, false],
          [35, true],
        ],
      },
      restHr: { notSet: [[60]] },
      name: [[2]],
      limit: [[1], [4]],
      ranges: [[[111, 130, 148, 167]]],
    },
  },

  data: {
    changeName: byCode(keysOf(OPERATIONS), (op) => [[{ op }, CONTEXT]]),
    server: {
      signedInAs: [['anna@example.com']],
      status: {
        synced: [[0], [5], [60], [2880], [1], [600], [1440]],
        waiting: [[0], [1], [3]],
        offline: [[0], [3]],
        updateServer: [[0], [1], [3]],
      },
      web: {
        status: {
          offline: [[0], [1], [3]],
          updateApp: [[0], [1], [3]],
          signedOut: [[0], [1], [3]],
          replaced: [[0], [1], [3]],
        },
      },
      disconnect: { title: [['run.example.com']], waiting: [[1], [3]] },
      keepWhich: {
        has: [
          [{ plan: { request: PLANS.race, unit: 'km' }, race: '2027-01-24', runs: 34 }, 5],
          [{ runs: 1 }, undefined],
        ],
      },
      recheck: {
        notice: [
          [{ note: { kind: 'easeBackIn' } }, 0, CONTEXT],
          [{ op: 'undo' }, 2, CONTEXT],
          [{ op: 'undo' }, 1, CONTEXT],
        ],
        start: [
          [PLANS.race, 'km'],
          [PLANS.runWalk, 'km'],
          [PLANS.base, 'km'],
          [PLANS.recovery, 'km'],
        ],
      },
    },
    restore: {
      saved: [['2026-12-08']],
      plan: [
        [{ request: PLANS.race, end: '2027-01-24' }, 'km'],
        [{ request: PLANS.base }, 'km'],
      ],
      toPastPlans: [[{ request: PLANS.race, end: '2027-01-24' }, 'km']],
      noPlan: [
        ['none', true],
        ['none', false],
        ['unreadable', true],
      ],
      pastPlans: [[2]],
      runs: [
        [12, 0],
        [12, 214],
      ],
      activities: [
        [3, false],
        [3, true],
        [0, true],
      ],
      startTimes: [[1], [3]],
      unlogged: [[1], [3]],
      lost: byCode(keysOf(LOST), (kind) => {
        const [first, ...others] = LOST[kind];
        return [[{ [kind]: first }], ...others.map((n): [LostCounts] => [{ [kind]: n }])];
      }),
    },
    remove: { disconnects: [['run.example.com']] },
    notice: {
      deleted: [
        ['iPhone'],
        ['iPhone', 'watch'],
        ['iPhone', 'calendar'],
        ['iPhone', 'watchAndCalendar'],
        ['browser'],
      ],
      refused: [
        [{ note: { kind: 'easeBackIn' } }, 'notAllowed', CONTEXT, 'iPhone'],
        [{ op: 'undo' }, 'noLongerFits', CONTEXT, 'iPhone'],
        [{ note: { kind: 'easeBackIn' } }, GENERAL, CONTEXT, 'iPhone'],
        [{ note: { kind: 'easeBackIn' } }, GENERAL, CONTEXT, 'browser'],
        [{ op: 'logSession' }, { code: 'log-session-gone' }, CONTEXT, 'iPhone'],
      ],
    },
    otherVersion: { older: { body: [['iPhone'], ['browser']] } },
  },

  garmin: {
    connectedAs: [['Anna']],
    sent: [[0], [1], [6]],
    refused: [[1], [2]],
    unsent: [[1], [2]],
  },
  // Last, like their sections in the review list
  server: {
    signIn: { tooManyTries: [[15]] },
    field: { choosePassword: [[10]], newPassword: [[10]] },
    problem: {
      noName: [[{ code: 'noName' }]],
      nameTooLong: [[{ code: 'nameTooLong', most: 64 }]],
      nameCharacters: [[{ code: 'nameCharacters' }]],
      nameTaken: [[{ code: 'nameTaken' }]],
      passwordTooShort: [[{ code: 'passwordTooShort', least: 10 }]],
      wrongPassword: [[{ code: 'wrongPassword' }]],
      wrongCurrentPassword: [[{ code: 'wrongCurrentPassword' }]],
    },
    message: { tooManyTries: [[15], [1]] },
    newPassword: { sub: [['Anna']], disconnects: [['Anna']] },
    connect: {
      device: { asks: [['iPhone', 'Anna']] },
      assistant: { asks: [['Claude']], goesBack: [['claude.ai']] },
      failed: { tooManyAssistants: [[20]] },
    },
    account: {
      device: [
        ['iPhone', USED_AT],
        ['iPhone', null],
      ],
      assistant: [
        ['Claude', GRANTS, '2026-12-01T18:30:00.000Z', USED_AT],
        ['Claude', GRANTS, USED_AT, null],
      ],
      access: [[GRANTS], [{ ...GRANTS, plan: 'none', runs: 'none' }]],
      calendar: { made: [[USED_AT]] },
    },
  },

  coach: {
    session: [
      [RUN, 'km'],
      [RACE_DAY, 'km'],
      [{ ...RACE_DAY, name: `"${NAMED}"` }, 'km'],
      [TUNE_UP, 'km'],
      [{ ...TUNE_UP, goal: true }, 'km'],
      [STRENGTH_DAY, 'km'],
      [HIKE, 'km'],
    ],
    day: [
      ['2026-12-08', [], [RUN], 'km'],
      ['2026-12-08', [RUN, STRENGTH_DAY], [], 'km'],
    ],
    target: [
      [PACED, 'km'],
      [{ paceCeiling: 370, effort: 2 }, 'km'],
      [{ hrZone: 2, effort: 2 }, 'km'],
      [{ effort: 2 }, 'km'],
      [{ hrZone: 1, effort: 1 }, 'km', ZONE_LIMITS],
      [{ hrZone: 2, effort: 2 }, 'km', ZONE_LIMITS],
      [{ hrZone: 5, effort: 5 }, 'km', ZONE_LIMITS],
    ],
    step: [
      [{ kind: 'run', goal: { type: 'distance', metres: 800 }, target: PACED }, 'km'],
      [
        {
          kind: 'recover',
          goal: { type: 'time', seconds: 90 },
          target: { hrZone: 1, effort: 1 },
        },
        'km',
      ],
    ],
    targetChange: {
      run: [['easy', { paceCeiling: 370, effort: 2 }, { hrZone: 2, effort: 2 }, 'km']],
      goalTime: [
        [undefined, 2980],
        [2980, undefined],
      ],
      tuneUpTime: [
        [
          { targetTimeS: 1450, goal: true },
          { targetTimeS: 1430, goal: true },
        ],
        [
          { targetTimeS: 1450, goal: false },
          { targetTimeS: 1430, goal: false },
        ],
      ],
    },
    newFitness: [[44.6]],
    undo: [[`"${NAMED}"`]],
    hiddenActivity: [
      [{ when: 'yesterday', comparison: 'harder', run: 'long', runDay: 'today' }],
      [{ when: 'today', comparison: 'aboutAs', run: 'quality', runDay: 'tomorrow' }],
      [{ when: 'today', comparison: 'nearly', run: 'long', runDay: 'tomorrow' }],
    ],
  },
};
