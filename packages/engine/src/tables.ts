import type {
  ActivityType,
  DistanceUnit,
  Effort,
  Level,
  PhaseName,
  Purpose,
  StandardDistance,
  StrengthFocus,
  StrengthMinutes,
  StrengthSession,
  TemplateId,
} from './types.js';
import { MILE_M } from './units.js';

// Fractions of VDOT (VO2max) used for each pace zone. Marathon pace comes from race prediction.
export const PACE_FRACTIONS = {
  easyCeiling: 0.74,
  threshold: 0.88,
  interval: 0.975,
  repetition: 1.05,
} as const;

// [low, high] fractions of LTHR for zones 1-5; each zone starts where the previous one ends.
export const HR_ZONES_FROM_LTHR = [
  [0.5, 0.85],
  [0.85, 0.9],
  [0.9, 0.95],
  [0.95, 1.0],
  [1.0, 1.1],
] as const;

// [low, high] fractions of max HR for zones 1-5.
export const HR_ZONES_FROM_MAX = [
  [0.5, 0.65],
  [0.65, 0.81],
  [0.81, 0.89],
  [0.89, 0.97],
  [0.97, 1.0],
] as const;

export const MAX_HR_AGE_BASE = 220;

// Plausible input ranges, enforced when validating requests.
export const AGE_RANGE = { min: 10, max: 100 } as const;
export const MAX_HR_RANGE = { min: 100, max: 230 } as const;
// Plausible bpm for edited zone limits; each must also stay below the max heart rate.
export const ZONE_LIMIT_RANGE = { min: 60, max: 230 } as const;
export const LTHR_RANGE = { min: 80, max: 220 } as const;
// The engine makes at most a few dozen; the walks over a plan are linear in the repeats
export const MAX_REPEAT = 200;
export const MAX_RESULTS = 2;
export const MAX_FITNESS_ENTRIES = 1000;
// Sanity cap on recorded steps; no planned session comes close.
export const MAX_RECORDED_STEPS = 200;
// Custom race distances stop short of ultras, which the engine does not plan for.
// Stored notes are read with this: widen, never narrow
export const MAX_CUSTOM_DISTANCE_M = 50_000;
export const MIN_BASE_WEEKS = 4;
export const MAX_BASE_WEEKS = 52;
export const MAX_WEEKLY_VOLUME_KM = 300;
export const MAX_LONGEST_RUN_KM = 100;
// VDOT a result may imply. 90 sits above every road world record (marathon 2:00:35 is about 86);
// 15 admits a 5K of about 53 minutes. Outside it a result is a typo, not a run to plan from.
export const VDOT_RANGE = { min: 15, max: 90 } as const;
export const MAX_CEILING_KM = 250;
export const MAX_CONTINUOUS_MINUTES = 600;
// Stored notes are read with these: widen, never narrow
export const MAX_RESULT_DISTANCE_M = 100_000;
export const MAX_RESULT_TIME_S = 172_800;
export const MAX_TEXT_LENGTH = 500;
export const LEVEL_RANGE = { min: 1, max: 5 } as const;
export const RUNS_PER_WEEK_RANGE = { min: 1, max: 7 } as const;
// A race plan needs a run besides the race in race week, so one run a week is too few.
export const MIN_RACE_RUNS_PER_WEEK = 2;
export const STRENGTH_SESSIONS_RANGE = { min: 0, max: 4 } as const;
export const HR_ZONE_COUNT = 5;

export interface LevelLimits {
  defaultStartKm: number;
  startCapKm: number;
  maxGrowth: number;
  longRunShareCap: number;
  longRunCapMin: number;
  maxQuality: number;
  defaultVdot: number;
}

// ≈
export const LEVEL_LIMITS: Record<Level, LevelLimits> = {
  1: {
    defaultStartKm: 8,
    startCapKm: 15,
    maxGrowth: 0.06,
    longRunShareCap: 0.45,
    longRunCapMin: 90,
    maxQuality: 1,
    defaultVdot: 28,
  },
  2: {
    defaultStartKm: 15,
    startCapKm: 25,
    maxGrowth: 0.08,
    longRunShareCap: 0.45,
    longRunCapMin: 150,
    maxQuality: 1,
    defaultVdot: 33,
  },
  3: {
    defaultStartKm: 25,
    startCapKm: 40,
    maxGrowth: 0.1,
    longRunShareCap: 0.42,
    longRunCapMin: 180,
    maxQuality: 2,
    defaultVdot: 38,
  },
  4: {
    defaultStartKm: 35,
    startCapKm: 60,
    maxGrowth: 0.1,
    longRunShareCap: 0.42,
    longRunCapMin: 180,
    maxQuality: 2,
    defaultVdot: 45,
  },
  5: {
    defaultStartKm: 50,
    startCapKm: 90,
    maxGrowth: 0.1,
    longRunShareCap: 0.38,
    longRunCapMin: 195,
    maxQuality: 2,
    defaultVdot: 52,
  },
};

// A result older than this (days before the start date) triggers a RESULT_OLD warning.
export const RESULT_OLD_DAYS = 84;
// Plan by time up to this level, or when VDOT is below the threshold.
export const PLAN_BY_TIME_MAX_LEVEL = 2;
export const PLAN_BY_TIME_VDOT_BELOW = 30;
// Fraction of VDOT used to convert time-based volume to km.
export const CONVERSION_PACE_FRACTION = 0.7;
// Goal distance for plans without a race.
export const DEFAULT_GOAL_DISTANCE_M = 5000;

// ≈
export const TAPER_WEEKS: Record<StandardDistance, number> = {
  '5k': 1,
  '10k': 1,
  half: 2,
  marathon: 3,
};
// ≈ Plan length in weeks: floor is the shortest accepted (below it throws), min the shortest without
// a PLAN_SHORT warning, max the longest accepted (above it throws PlanTooLongError with a later
// start date)
export const PLAN_WEEKS: Record<StandardDistance, { floor: number; min: number; max: number }> = {
  '5k': { floor: 4, min: 6, max: 16 },
  '10k': { floor: 4, min: 6, max: 18 },
  half: { floor: 6, min: 8, max: 20 },
  marathon: { floor: 8, min: 12, max: 24 },
};
// ≈ Most build and peak weeks together; a longer plan starts with base weeks
export const BUILD_PEAK_TARGET: Record<StandardDistance, number> = {
  '5k': 6,
  '10k': 8,
  half: 10,
  marathon: 12,
};
// ≈
export const PEAK_WEEKS: Record<StandardDistance, number> = {
  '5k': 1,
  '10k': 2,
  half: 2,
  marathon: 3,
};
// ≈ Fewest build and peak weeks left when run/walk weeks take room from them
export const MIN_BUILD_PEAK: Record<StandardDistance, number> = {
  '5k': 4,
  '10k': 4,
  half: 5,
  marathon: 6,
};

// ≈ Starting weekly volume as a fraction of the runner's current volume, capped by startCapKm.
export const START_VOLUME_FACTOR = 0.9;
// ≈ Race-plan runners who can't yet run this long continuously start with run/walk weeks.
export const RACE_PLAN_CONTINUOUS_MIN = 20;
// ≈ Shortest easy run by level; easy runs split what is left after the long run and quality sessions.
export const MIN_EASY_RUN_S: Record<Level, number> = {
  1: 15 * 60,
  2: 15 * 60,
  3: 20 * 60,
  4: 20 * 60,
  5: 20 * 60,
};
// ≈ Longest easy run by level: past this an easy run turns into a second long run. Also caps the
// weekly volume at what the run count can hold (long run + the other runs at this length).
export const MAX_EASY_RUN_S: Record<Level, number> = {
  1: 60 * 60,
  2: 75 * 60,
  3: 90 * 60,
  4: 90 * 60,
  5: 90 * 60,
};
// ≈ What a quality slot counts for when working out what the runs besides the long run can hold: a
// short quality session. The other runs count at MAX_EASY_RUN_S.
export const QUALITY_CAPACITY_S = 30 * 60;
// ≈ Quality sessions that overrun the week's per-run time budget step their progress down by this.
export const QUALITY_FIT_STEP = 0.1;
// ≈ The shortest main set of a quality session sized by time, such as a progression run; as short as
// the shortest continuous tempo.
export const MIN_SIZED_QUALITY_S = 20 * 60;
// Race week: no runs on these days before the race; an easy run this many days out.
export const PRE_RACE_REST_DAYS = 2;
export const PRE_RACE_EASY_DAYS_OUT = 3;
// Race plans: a cutback-week time trial before build needs this many loaded weeks before it.
export const TIME_TRIAL_MIN_LOADED_WEEKS = 3;
// Weeks (1-based) that can hold the time trial of a runner whose fitness is estimated, in order of
// preference.
export const ESTIMATED_TIME_TRIAL_WEEKS: readonly number[] = [2, 3];

// ≈ Weekly volume growth per loaded week, before the injury-history reduction and the level cap.
// Progressive stays at 0.08: 1.09^5 ≈ 1.54 breaks the benchmark's peak of at most 1.5× the start.
export const GROWTH = { steady: 0.05, progressive: 0.08 } as const;
export const INJURY_GROWTH_REDUCTION = 0.03;
// Phases whose weeks count as loaded: they grow volume and lead to a cutback.
export const LOADED_PHASES: readonly PhaseName[] = ['base', 'build', 'peak'];
// A cutback comes after this many consecutive loaded weeks.
export const LOADED_WEEKS_BEFORE_CUTBACK = 3;
// ≈ Cutback week volume relative to the last loaded week; the one before a taper cuts less, and
// the cutback long run shrinks by its own factor.
export const CUTBACK_FACTOR = 0.72;
export const PRE_TAPER_CUTBACK_FACTOR = 0.86;
export const CUTBACK_LONG_FACTOR = 0.6;
// ≈ Long-run share of weekly volume: starts here and rises linearly to the level's longRunShareCap.
export const LONG_RUN_SHARE_START = 0.33;
// ≈ Most a long run may grow from the previous loaded week.
export const LONG_RUN_STEP_MAX_S = 15 * 60;
// ≈ Longest long run as a multiple of the race distance.
export const LONG_RUN_PEAK_FACTOR: Record<StandardDistance, number> = {
  '5k': 2.4,
  '10k': 1.7,
  half: 1.0,
  marathon: 0.76,
};
// ≈ Weekly volume ceiling in km, by race distance, then level 1-5.
export const PEAK_CAP_KM: Record<StandardDistance, Record<Level, number>> = {
  '5k': { 1: 25, 2: 35, 3: 45, 4: 60, 5: 80 },
  '10k': { 1: 30, 2: 40, 3: 50, 4: 65, 5: 90 },
  half: { 1: 35, 2: 45, 3: 60, 4: 75, 5: 100 },
  marathon: { 1: 45, 2: 55, 3: 70, 4: 90, 5: 120 },
};
// ≈ Taper week volumes relative to the last loaded week, by taper length. The race week's factor
// is a ceiling with the race included; the weeks before it are held to ±CHECK_TOLERANCE.taper.
export const TAPER_FACTORS: Record<number, readonly number[]> = {
  1: [0.5],
  2: [0.75, 0.5],
  3: [0.8, 0.65, 0.45],
};
// Time-based session goals round to this many seconds (see GOAL_ROUNDING).
const GOAL_ROUNDING_TIME_S = 300;
// Slack on the shape checks, absorbing the rounding of session goals.
export const CHECK_TOLERANCE = {
  growth: 0.01,
  roundingPerRunS: GOAL_ROUNDING_TIME_S / 2, // growth, taper and long-run share
  longRunShare: 0.02,
  taper: 0.05,
  durationS: 1,
} as const;
// Steps at or above this effort must carry a pace or heart-rate target.
export const HARD_STEP_EFFORT = 3;
// ≈ Longest trip one goAway covers, in days.
export const TRIP_MAX_DAYS = 28;
// ≈ Easy running while away: runs capped at this length, the long run cut to this share.
export const TRIP_EASY_CAP_S = 2700;
export const TRIP_LONG_FACTOR = 2 / 3;
// ≈ Easing back in after missed runs: the fewest days off it applies to, and the most its ramp
// counts.
export const MISSED_MIN_DAYS_OFF = 5;
// ≈ Missed runs offer easing back in from this many in the last this-many days.
export const MISSED_MIN_RUNS = 3;
export const MISSED_WINDOW_DAYS = 14;
export const REALIGN_MAX_DAYS_OFF = 28;
// ≈ Easing back in this many days off or more warns that race day comes too soon.
export const REALIGN_LATE_DAYS_OFF = 14;
// ≈ Easing off while unwell: length in days, and the share of a hard session or long run kept.
// Stored notes are read with these: widen, never narrow
export const EASE_MIN_DAYS = 3;
export const EASE_MAX_DAYS = 14;
export const EASE_HARD_FACTOR = 0.8;
export const EASE_LONG_FACTOR = 0.75;
// Heat: J. Daniels, Daniels' Running Formula, Human Kinetics, 1998, Table 10.1 "The Estimated
// Effect of Heat on Race Duration", p. 191, the 4:00 column as a share of race time; slower
// runners slow more (Ely MR et al., "Impact of weather on marathon-running performance", Med Sci
// Sports Exerc 2007;39(3):487-493, doi:10.1249/mss.0b013e31802d3aba). Every pace slows by the
// interpolated percentage; from the cut-off the run keeps only effort and HR. Input in whole °C.
// The values come from a text extraction of the 1998 edition, still to check on the printed page.
export const HEAT_SLOWDOWN: readonly (readonly [celsius: number, pct: number])[] = [
  [15, 0],
  [21, 1.7],
  [27, 3.1],
  [32, 4.8],
];
export const HEAT_PACE_CUTOFF_C = 32;
// Stored notes are read with these: widen, never narrow
export const HEAT_MIN_C = 16;
export const HEAT_MAX_C = 50;
// Altitude: J. Daniels, Daniels' Running Formula, 1998, ch. 10, pp. 193-197 (2nd ed. 2005, ch. 3
// pp. 57-59): the effect starts at about 1000 m, performance (as VDOT) is about 6% worse at
// 2000 m, and reps keep their sea-level speed. Paces slow by 6% per 1000 m above 1000 m, reps
// excepted; above moderate altitude (2500 m) the run keeps only effort and HR.
export const ALTITUDE_START_M = 1000;
export const ALTITUDE_PCT_PER_1000_M = 6;
export const ALTITUDE_PACE_CUTOFF_M = 2500;
// Stored notes are read with these: widen, never narrow
export const ALTITUDE_MIN_M = 1001;
export const ALTITUDE_MAX_M = 5000;
export const ALTITUDE_MAX_DAYS = 28;
// ≈ Body-related skip suggestion: days the suggestion shows, counting the skip day, and the prefilled trip and easing
// lengths in days.
export const SKIP_WINDOW_DAYS = 3;
export const SKIP_AWAY_DAYS = 3;
export const SKIP_EASE_DAYS = 5;
// ≈ Tune-up race: how close to the main race and to another tune-up it may be, its shortest
// distance, the shakeout the day before, the easy run the day after, the recovery days by distance
// (up to 10K or longer), the share of a hard run or long run kept while recovering, and the range
// of goal paces accepted (s/km).
export const TUNE_UP_MIN_DAYS_BEFORE_RACE = 14;
export const TUNE_UP_MIN_GAP_DAYS = 7;
export const TUNE_UP_MIN_DISTANCE_M = 1000;
// Stored notes are read with this: widen, never narrow
export const TUNE_UP_NAME_MAX_CHARS = 60;
export const TUNE_UP_SHAKEOUT_S = 1200;
export const TUNE_UP_DAY_AFTER = { factor: 0.6, capS: 2400 } as const;
export const TUNE_UP_RECOVERY_DAYS = { upTo10k: 2, longer: 5 } as const;
export const TUNE_UP_HARD_FACTOR = 0.8;
export const TUNE_UP_LONG_FACTOR = 0.75;
export const GOAL_PACE_RANGE_S_PER_KM = { fast: 150, slow: 900 } as const;
// ≈ Return to running after a trip, by days off (easy-running days count half). Each entry of
// `weeks` scales the runs of the next 7 days; hard sessions in the first `hardEasyDays` days (or
// the whole first week with `firstWeekAllEasy`) become easy, later ones stay as planned.
export const RETURN_RAMP: readonly {
  readonly maxDaysOff: number;
  readonly weeks?: readonly number[];
  readonly hardEasyDays?: number;
  readonly firstWeekAllEasy?: boolean;
}[] = [
  { maxDaysOff: 4 },
  { maxDaysOff: 9, weeks: [0.8], hardEasyDays: 2 },
  { maxDaysOff: 28, weeks: [0.7, 0.85], firstWeekAllEasy: true },
];
// ≈ Recovery-plan volume relative to the pre-race weekly volume.
export const RECOVERY_FACTOR = 0.45;
// ≈
export const RECOVERY_WEEKS: Record<StandardDistance, number> = {
  '5k': 1,
  '10k': 1,
  half: 2,
  marathon: 3,
};
// Recovery runs stay at or under this effort; the last week's strides session is the one exemption.
export const RECOVERY_MAX_EFFORT = 2;
export const RECOVERY_LAST_WEEK_STRIDES: TemplateId = 'easy-strides';
// ≈ Days after the race that hold no session at all, by the distance raced.
export const RECOVERY_REST_DAYS: Record<StandardDistance, number> = {
  '5k': 2,
  '10k': 2,
  half: 3,
  marathon: 3,
};
// An open-ended base plan is generated this many weeks at a time.
export const BASE_OPEN_ENDED_WEEKS = 12;
// extendPlan adds one block of this many weeks to an open-ended base plan.
export const BASE_EXTEND_WEEKS = 4;
// An open-ended base plan is extended once fewer weeks than this follow the current week; at least
// 2, so the 7 days the Watch holds are always planned.
export const BASE_EXTEND_WHEN_WEEKS_LEFT = 3;
// ≈ Phases preRaceKm ignores when finding the volume a plan built up to
export const BASE_FROM_PLAN: { readonly skippedPhases: readonly PhaseName[] } = {
  skippedPhases: ['leadIn', 'taper', 'recovery'],
};
// Easy-day variants of base plans, one a week in this order; they are not quality sessions.
export const BASE_EASY_VARIANTS: readonly TemplateId[] = [
  'easy-strides',
  'fartlek-light',
  'hill-sprints',
];
// Run/walk plans: running sessions a week, and the optional extra session, an easy walk.
export const RUN_WALK_MAX_RUNS = 3;
export const RUN_WALK_EASY_WALK_S = 30 * 60;
// After a run/walk plan, the suggested base plan runs this many weeks.
export const RUN_WALK_NEXT_BASE_WEEKS = 12;

// Phases with no quality sessions; base and recovery carry strides and fartlek as easy-day variants
// instead.
export const ZERO_QUALITY_PHASES: readonly PhaseName[] = ['base', 'runWalk', 'leadIn', 'recovery'];
// ≈ Quality sessions a week. Loaded build and peak weeks alternate: odd weeks get QUALITY_ODD_WEEK
// for challenging runners (balanced ones from BALANCED_FULL_QUALITY_LEVEL), other weeks
// QUALITY_EVEN_WEEK.
export const QUALITY_ODD_WEEK = 2;
export const QUALITY_EVEN_WEEK = 1;
export const QUALITY_CUTBACK = 1;
export const QUALITY_TAPER = 1;
// Balanced runners at this level or above train like challenging ones.
export const BALANCED_FULL_QUALITY_LEVEL = 4;
export const LOW_FREQUENCY_RUNS = 3;
export const LOW_FREQUENCY_MAX_QUALITY = 1;

// Order in which quality purposes rotate in each phase; phases absent here have no quality sessions.
export const QUALITY_PURPOSE_ROTATION: Partial<Record<PhaseName, readonly Purpose[]>> = {
  build: ['threshold', 'vo2max', 'speed'],
  peak: ['raceSpecific', 'vo2max', 'threshold'],
  taper: ['speed'],
};

// On hilly races, every Nth build or peak quality pick is a hill session, even a repeat.
export const HILLY_QUALITY_EVERY = 3;

// Plain long runs for the first weeks, before variants start rotating.
export const EARLY_LONG_RUN_WEEKS = 3;

// Step effort (1-5) by pace zone; 'effort' zones have no pace, 'rest' is a recovery jog or walk.
export const EFFORT_BY_ZONE = { E: 2, M: 3, T: 4, I: 5, R: 5, effort: 3, rest: 1 } as const;
// Hard steps get a pace window of the zone pace plus or minus this many s/km.
export const PACE_WINDOW_S = 10;
// Templates on a gradient: pace is meaningless there, so they carry effort and heart rate only.
export const GRADIENT_TEMPLATES: readonly TemplateId[] = ['hill-repeats', 'hill-sprints'];
// Rounding of session-level goals: time in seconds, distance in metres.
export const GOAL_ROUNDING = {
  timeS: GOAL_ROUNDING_TIME_S,
  distanceM: { km: 500, mi: MILE_M / 2 } satisfies Record<DistanceUnit, number>,
} as const;
// Rep-style main sets are sized in whole minutes.
export const MAIN_SET_ROUNDING_S = 60;
export const TIME_TRIAL_DISTANCE_M = 5000;

// ≈ Warm-up and cool-down of quality sessions; they grow with the main set.
export const WARMUP = {
  distance: {
    km: {
      baseM: 1500,
      perChunkM: 500,
      chunkS: 1200,
      maxM: 3000,
      roundM: 100,
      cooldownM: 1000,
      longCooldownM: 2000,
      longMainS: 1800,
    },
    mi: {
      baseM: MILE_M,
      perChunkM: MILE_M / 2,
      chunkS: 1200,
      maxM: 2 * MILE_M,
      roundM: MILE_M / 2,
      cooldownM: MILE_M / 2,
      longCooldownM: MILE_M,
      longMainS: 1800,
    },
  } satisfies Record<DistanceUnit, object>,
  time: { baseS: 600, perChunkS: 300, chunkS: 1200, maxS: 1200, roundS: 60, cooldownS: 600 },
} as const;
// The shortest warm-up and cool-down a shortened quality session keeps
export const EDGE_FLOOR = {
  distance: {
    km: { warmupM: 1500, cooldownM: 500 },
    mi: { warmupM: MILE_M, cooldownM: MILE_M / 2 },
  } satisfies Record<DistanceUnit, object>,
  time: { warmupS: 600, cooldownS: 300 },
} as const;

// ≈ Beginner run/walk progression, one row per week. tailRunS is one more run after the repeats.
export const RUN_WALK_TABLE: readonly {
  readonly runS: number;
  readonly walkS: number;
  readonly repeat: number;
  readonly tailRunS?: number;
}[] = [
  { runS: 60, walkS: 90, repeat: 8 },
  { runS: 90, walkS: 90, repeat: 7 },
  { runS: 120, walkS: 60, repeat: 7 },
  { runS: 180, walkS: 60, repeat: 6 },
  { runS: 300, walkS: 90, repeat: 4 },
  { runS: 480, walkS: 90, repeat: 3 },
  { runS: 600, walkS: 60, repeat: 3 },
  { runS: 900, walkS: 60, repeat: 2 },
  { runS: 1200, walkS: 60, repeat: 1, tailRunS: 600 },
  { runS: 1800, walkS: 0, repeat: 1 },
];
// Run/walk sessions open and close with a walk of this length.
export const RUN_WALK_BOOKEND_S = 300;
// A longer run/walk session with a single repeat extends its final run by this much.
export const RUN_WALK_EXTENSION_S = 300;

export type StrengthType = StrengthSession['type'];
export type StrengthIntensity = StrengthSession['intensity'];
export const STRENGTH_TYPES: readonly StrengthType[] = ['lower', 'upper', 'full', 'core'];

export const STRENGTH_INTENSITY_ORDER: readonly StrengthIntensity[] = [
  'light',
  'moderate',
  'heavy',
];
export const STRENGTH_INTENSITY_BY_PHASE: Record<PhaseName, StrengthIntensity> = {
  leadIn: 'light',
  runWalk: 'light',
  base: 'heavy',
  build: 'moderate',
  peak: 'light',
  taper: 'light',
  recovery: 'light',
};
export const STRENGTH_CORE_ONLY_PHASES: readonly PhaseName[] = ['runWalk', 'recovery'];
export const STRENGTH_TYPES_BY_FOCUS: Record<
  StrengthFocus,
  Record<1 | 2 | 3 | 4, readonly StrengthType[]>
> = {
  overall: {
    1: ['full'],
    2: ['lower', 'upper'],
    3: ['lower', 'upper', 'core'],
    4: ['lower', 'upper', 'core', 'upper'],
  },
  running: {
    1: ['lower'],
    2: ['lower', 'core'],
    3: ['lower', 'core', 'lower'],
    4: ['lower', 'core', 'lower', 'core'],
  },
};
export const STRENGTH_MINUTES: readonly StrengthMinutes[] = [20, 30, 45, 60, 75];
// A session turned into core work is a short one whatever length was chosen.
export const STRENGTH_DOWNGRADED_MINUTES = 20;
// Minimum date difference (2 = one clear day between) from a moderate or heavy lower session to the
// next hard day.
export const STRENGTH_MIN_HARD_GAP_DAYS = 2;

// VDOT points a runner gains per week of training before the race, by level: a low and a high
// rate, and the most they can gain in total. Newer runners improve faster and for longer.
export const FORECAST_GAIN: Record<Level, { rateLow: number; rateHigh: number; maxGain: number }> =
  {
    1: { rateLow: 0.25, rateHigh: 0.6, maxGain: 8 },
    2: { rateLow: 0.2, rateHigh: 0.5, maxGain: 6 },
    3: { rateLow: 0.15, rateHigh: 0.4, maxGain: 5 },
    4: { rateLow: 0.12, rateHigh: 0.33, maxGain: 4 },
    5: { rateLow: 0.08, rateHigh: 0.25, maxGain: 3 },
  };
// Weeks past this count count at half rate
export const FORECAST_FULL_WEEKS = 12;
// VDOT points added to each side of the forecast when the starting fitness is only estimated
export const ESTIMATED_VDOT_SPREAD = 1.5;

// Run log: RPE
export const EFFORT_RANGE = { min: 1, max: 10 } as const;
// A recorded run: sanity caps on its track and id, and the heart rates a sample may carry
export const MAX_TRACK_POINTS = 20_000;
export const HR_SAMPLE_RANGE = { min: 25, max: 250 } as const;
export const MAX_RUN_ID_LENGTH = 100;
export const MAX_SOURCE_LENGTH = 100;
// Sanity cap on one run's total ascent or descent (m)
export const MAX_CLIMB_M = 30_000;
// Sanity caps on one logged non-run activity: duration (s) and distance (m). Stored notes are read
// with the duration: widen, never narrow
export const MAX_ACTIVITY_S = 86_400;
export const MAX_ACTIVITY_M = 1_000_000;
export const MAX_ACTIVITIES_PER_DAY = 2;
export const MIN_PLANNED_ACTIVITY_MIN = 10;
// Distances (m) a run's best effort is kept for: 1 km, 1 mile, 5 km, 10 km, half, marathon
export const RECORD_DISTANCES_M: readonly number[] = [1000, 1609.344, 5000, 10000, 21097.5, 42195];
// Men's world-record times (s), same order: a best faster than this is a glitch, not a record
export const RECORD_FLOOR_S: readonly number[] = [131, 223, 755, 1571, 3402, 7235];
// A recorded paced step may miss its time or distance goal by this fraction
export const RECORDED_GOAL_TOLERANCE = 0.1;
// Counted sessions that are still not pace-check evidence
export const PACE_CHECK_EXCLUDED: readonly TemplateId[] = ['time-trial-5k'];

// Pace check: a rep within this of its band counts as in band (absorbs rounding to 0.1 of the unit
// its speed was typed in)
export const REP_TOLERANCE_KPH: Record<DistanceUnit, number> = { km: 0.05, mi: 0.0805 };
// Outdoors, rep speeds come from recorded GPS data, which is noisier
export const OUTDOOR_REP_TOLERANCE_KPH = 0.3;
export const PACE_WINDOW = 3; // last counted logs with rep speeds judged together
export const PACE_DECIDING = 2; // sessions of the window that set the status
export const PACE_STEP_VDOT = 0.5;
export const EFFORT_THRESHOLDS = {
  quality: { easy: 5, hard: 9 },
  long: { easy: 4, hard: 8 },
} as const;
export const WATCH_DAYS = 7;
export const INTERVALS_DAYS = 14; // sent to intervals.icu, today included
// A distance step with no pace target is estimated at this pace (s/km); an open step at this length (s)
export const FALLBACK_PACE = 420;
export const OPEN_STEP_S = 300;

// The suggestion after a big activity: its least length, its least load against the planned run's,
// and how far a shortened run is cut
export const ACTIVITY_CARD_MIN_S = 45 * 60;
export const ACTIVITY_CARD_RATIO = 0.6;
export const ACTIVITY_SHORTEN_TO = 2 / 3;
// Load (Banister TRIMP, Morton et al. 1990). Resting HR used when none is set, and the range allowed (bpm)
export const DEFAULT_REST_HR = 60;
export const REST_HR_RANGE = { min: 30, max: 100 } as const;
// VO2max (ml/kg/min) assumed on the MET path when the plan has no VDOT (run/walk plans)
export const DEFAULT_VO2MAX = 35;
// Fraction of VO2max each effort is run at (Daniels' intensities)
export const EFFORT_VO2_FRACTION: Record<Effort, number> = {
  1: 0.6,
  2: 0.67,
  3: 0.8,
  4: 0.86,
  5: 0.975,
};
// Typical intensity (MET) per activity type, 2024 Adult Compendium (Herrmann et al., J Sport Health
// Sci 2024; pacompendium.com), with the code of the row each value is taken from
export const ACTIVITY_METS: Record<ActivityType, number> = {
  walk: 3.5, // 17160 walking for pleasure
  hike: 6.0, // 17080 hiking, cross country
  cycle: 7.0, // 01014 bicycling, general
  swim: 6.0, // 18310 swimming, leisurely, general
  row: 7.3, // 02070 rowing, stationary ergometer, general
  elliptical: 5.0, // 02048 elliptical trainer, moderate effort
  stairs: 6.8, // 17131 stair climbing, general
  crossCountrySki: 8.5, // 19090 skiing, cross country, moderate speed and effort
  downhillSki: 6.3, // 19160 skiing, downhill, alpine or snowboarding, moderate effort, active time
  snowboard: 6.3, // 19160 as above: one code covers both
  strength: 3.5, // 02054 resistance training, multiple exercises, 8-15 reps
  hiit: 7.0, // 02210 high-intensity interval exercise, moderate effort
  yoga: 2.3, // 02150 yoga, Hatha
  pilates: 2.8, // 02105 pilates, general
  dance: 5.5, // 03030 ballroom dancing, fast
  climbing: 8.0, // 15533 rock or mountain climbing
  paddle: 4.0, // 18020 canoeing, on camping trip
  teamSport: 7.0, // 15610 soccer, casual, general
  racketSport: 6.8, // 15675 tennis, general, moderate effort
  other: 4.0, // not from the Compendium: a moderate default
};
