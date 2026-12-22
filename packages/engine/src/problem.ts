import { parseIsoDate } from './dates.js';
import { EngineError } from './errors.js';
import type { DistanceUnit, IsoDate } from './types.js';

// Which date a problem is about
export type ProblemDate = 'date' | 'start' | 'planStart' | 'race' | 'result' | 'run';

type Range = { readonly min: number; readonly max: number };

// What a runner can get wrong, as values: each reader words it in their language
export interface ProblemParams {
  // Any other fault: a bug, or data of the wrong shape
  readonly general: undefined;

  readonly 'bad-date': {
    readonly date: ProblemDate;
    readonly why: 'format' | 'calendar';
  };
  readonly 'date-year': { readonly date: ProblemDate; readonly max: number };
  readonly 'date-past': { readonly date: ProblemDate };
  readonly 'date-outside-plan': { readonly date: ProblemDate };

  readonly 'plan-too-short': { readonly minimum: number; readonly available: number };
  readonly 'plan-too-long': { readonly start: IsoDate };
  readonly 'race-before-start': undefined;
  readonly 'recovery-before-race': undefined;
  readonly 'race-distance-range': { readonly max: number }; // metres
  readonly 'race-time-unknown': undefined;
  readonly 'goal-pace': { readonly fast: number; readonly slow: number }; // seconds per km
  readonly 'name-too-long': { readonly max: number };
  readonly 'notes-too-long': { readonly max: number };
  readonly 'weekly-volume-max': { readonly km: number };
  readonly 'longest-run-max': { readonly km: number };
  readonly 'runs-exceed-days': undefined;
  readonly 'race-min-runs': { readonly min: number };
  readonly 'long-run-day': undefined;
  readonly 'strength-exceeds-days': undefined;
  readonly 'no-layout': { readonly runs: number };

  readonly 'result-distance': { readonly max: number }; // metres
  readonly 'result-time': { readonly max: number }; // seconds
  readonly 'result-unrealistic': undefined;
  readonly 'result-after-race': undefined;
  readonly 'result-is-goal-race': undefined;
  readonly 'no-paces': undefined;
  // What leaves no week to change: the day of the result, or today
  readonly 'no-week-left': { readonly after: 'result' | 'today' };

  readonly 'session-not-in-plan': undefined;
  readonly 'session-past': undefined;
  readonly 'move-after-plan': { readonly until: IsoDate };
  readonly 'move-race': undefined;
  readonly 'move-tune-up': undefined;
  readonly 'move-activity': undefined;
  readonly 'move-logged': undefined;
  readonly 'move-same-day': undefined;
  readonly 'move-other-week': undefined;
  readonly 'move-past-race': undefined;
  readonly 'move-on-tune-up': undefined;
  readonly 'move-on-logged': undefined;

  readonly 'only-run': { readonly action: 'shorten' | 'ease' };
  readonly 'time-trial': { readonly action: 'shorten' | 'ease' };
  readonly 'session-logged': { readonly action: 'shorten' | 'ease' };
  readonly 'cannot-shorten': undefined;
  readonly 'shorten-not-positive': undefined;
  readonly 'shorten-no-distance': undefined;
  readonly 'shorten-not-shorter': undefined;
  readonly 'shorten-min-time': { readonly minutes: number };
  readonly 'shorten-min-distance': { readonly metres: number };
  readonly 'shorten-min-run-walk': undefined;

  readonly 'trip-end-before-start': undefined;
  readonly 'trip-too-long': { readonly days: number };
  readonly 'trip-on-race': undefined;
  readonly 'trip-on-tune-up': undefined;
  readonly 'ease-days': Range;
  readonly 'ease-back-kind': undefined;
  readonly 'ease-back-too-soon': { readonly days: number };
  readonly 'no-suggestion': undefined;

  readonly 'heat-range': Range; // °C
  readonly 'no-hot-day': undefined;
  readonly 'second-hot-day': { readonly date: IsoDate };
  readonly 'stay-too-long': { readonly days: number };
  readonly 'altitude-range': Range; // metres
  readonly 'altitude-overlap': undefined;

  readonly 'not-monday': undefined;
  readonly 'start-before-log': undefined;
  readonly 'changes-nothing': undefined;
  readonly 'no-effect': undefined;
  readonly 'repeated-week': { readonly what: 'days' | 'style' | 'unit' };

  readonly 'no-goal-race': { readonly for: 'goalTime' | 'tuneUp' };
  readonly 'no-goal-time': undefined;
  readonly 'tune-up-near-race': { readonly days: number };
  readonly 'tune-up-on-activity': undefined;
  readonly 'tune-up-in-taper': undefined;
  readonly 'tune-up-near-another': { readonly days: number };
  readonly 'tune-up-on-log': undefined;
  readonly 'tune-up-after-hard-day': undefined;
  // Under the least, or not shorter than the goal race
  readonly 'tune-up-distance': { readonly min: number }; // metres
  readonly 'tune-up-name': Range;
  readonly 'tune-up-no-fitness': undefined;

  readonly 'activity-minutes': Range;
  readonly 'activity-on-race-day': undefined;
  readonly 'activity-day-full': { readonly max: number };
  readonly 'activity-after-plan': undefined;
  readonly 'only-activity': undefined;

  readonly 'birth-date': undefined;
  readonly 'max-hr-range': Range;
  readonly 'rest-hr-range': Range;
  readonly 'zone-limit-range': Range;
  readonly 'zones-order': undefined;
  readonly 'zones-above-max': undefined;

  readonly 'link-no-run': undefined;
  readonly 'link-run-taken': undefined;
  readonly 'link-run-copy': undefined;
  readonly 'link-not-a-run': undefined;
  readonly 'link-session-taken': undefined;
  readonly 'link-session-waiting': undefined;
  readonly 'link-other-week': undefined;
  readonly 'link-speeds-missing': undefined;
  readonly 'link-speeds-not-asked': undefined;
  readonly 'run-not-linked': undefined;

  readonly 'log-session-gone': undefined;
  readonly 'log-other-date': undefined;
  readonly 'log-after-today': undefined;
  readonly 'skip-reason-missing': undefined;
  readonly 'effort-missing': undefined;
  readonly 'effort-range': Range;
  readonly 'rep-speeds-missing': undefined;
  readonly 'rep-speeds-not-asked': undefined;
  readonly 'rep-speeds-too-many': { readonly count: number };
  readonly 'rep-speeds-count': { readonly count: number };
  readonly 'rep-speed-range': Range; // km/h
  // A step in km/h, or in mph
  readonly 'rep-speed-step': { readonly step: number; readonly unit: DistanceUnit };

  readonly 'undo-loses-run': undefined;
  readonly 'change-not-found': undefined;
}

export type ProblemCode = keyof ProblemParams;
export type Problem = {
  [C in ProblemCode]: ProblemParams[C] extends undefined
    ? { readonly code: C }
    : { readonly code: C; readonly params: ProblemParams[C] };
}[ProblemCode];

type Check = (v: unknown) => boolean;

const number: Check = (v) => typeof v === 'number' && Number.isFinite(v);
const among =
  (...allowed: string[]): Check =>
  (v) =>
    typeof v === 'string' && allowed.includes(v);
const day: Check = (v) => {
  if (typeof v !== 'string') return false;
  try {
    parseIsoDate(v);
    return true;
  } catch (e) {
    if (!(e instanceof EngineError)) throw e;
    return false;
  }
};
const range = { min: number, max: number };
const date = among('date', 'start', 'planStart', 'race', 'result', 'run');
const action = among('shorten', 'ease');

// The params of each code; null for a code that has none
const CHECKS: {
  readonly [C in ProblemCode]: ProblemParams[C] extends undefined
    ? null
    : { readonly [K in keyof ProblemParams[C]]: Check };
} = {
  general: null,
  'bad-date': { date, why: among('format', 'calendar') },
  'date-year': { date, max: number },
  'date-past': { date },
  'date-outside-plan': { date },
  'plan-too-short': { minimum: number, available: number },
  'plan-too-long': { start: day },
  'race-before-start': null,
  'recovery-before-race': null,
  'race-distance-range': { max: number },
  'race-time-unknown': null,
  'goal-pace': { fast: number, slow: number },
  'name-too-long': { max: number },
  'notes-too-long': { max: number },
  'weekly-volume-max': { km: number },
  'longest-run-max': { km: number },
  'runs-exceed-days': null,
  'race-min-runs': { min: number },
  'long-run-day': null,
  'strength-exceeds-days': null,
  'no-layout': { runs: number },
  'result-distance': { max: number },
  'result-time': { max: number },
  'result-unrealistic': null,
  'result-after-race': null,
  'result-is-goal-race': null,
  'no-paces': null,
  'no-week-left': { after: among('result', 'today') },
  'session-not-in-plan': null,
  'session-past': null,
  'move-after-plan': { until: day },
  'move-race': null,
  'move-tune-up': null,
  'move-activity': null,
  'move-logged': null,
  'move-same-day': null,
  'move-other-week': null,
  'move-past-race': null,
  'move-on-tune-up': null,
  'move-on-logged': null,
  'only-run': { action },
  'time-trial': { action },
  'session-logged': { action },
  'cannot-shorten': null,
  'shorten-not-positive': null,
  'shorten-no-distance': null,
  'shorten-not-shorter': null,
  'shorten-min-time': { minutes: number },
  'shorten-min-distance': { metres: number },
  'shorten-min-run-walk': null,
  'trip-end-before-start': null,
  'trip-too-long': { days: number },
  'trip-on-race': null,
  'trip-on-tune-up': null,
  'ease-days': range,
  'ease-back-kind': null,
  'ease-back-too-soon': { days: number },
  'no-suggestion': null,
  'heat-range': range,
  'no-hot-day': null,
  'second-hot-day': { date: day },
  'stay-too-long': { days: number },
  'altitude-range': range,
  'altitude-overlap': null,
  'not-monday': null,
  'start-before-log': null,
  'changes-nothing': null,
  'no-effect': null,
  'repeated-week': { what: among('days', 'style', 'unit') },
  'no-goal-race': { for: among('goalTime', 'tuneUp') },
  'no-goal-time': null,
  'tune-up-near-race': { days: number },
  'tune-up-on-activity': null,
  'tune-up-in-taper': null,
  'tune-up-near-another': { days: number },
  'tune-up-on-log': null,
  'tune-up-after-hard-day': null,
  'tune-up-distance': { min: number },
  'tune-up-name': range,
  'tune-up-no-fitness': null,
  'activity-minutes': range,
  'activity-on-race-day': null,
  'activity-day-full': { max: number },
  'activity-after-plan': null,
  'only-activity': null,
  'birth-date': null,
  'max-hr-range': range,
  'rest-hr-range': range,
  'zone-limit-range': range,
  'zones-order': null,
  'zones-above-max': null,
  'link-no-run': null,
  'link-run-taken': null,
  'link-run-copy': null,
  'link-not-a-run': null,
  'link-session-taken': null,
  'link-session-waiting': null,
  'link-other-week': null,
  'link-speeds-missing': null,
  'link-speeds-not-asked': null,
  'run-not-linked': null,
  'log-session-gone': null,
  'log-other-date': null,
  'log-after-today': null,
  'skip-reason-missing': null,
  'effort-missing': null,
  'effort-range': range,
  'rep-speeds-missing': null,
  'rep-speeds-not-asked': null,
  'rep-speeds-too-many': { count: number },
  'rep-speeds-count': { count: number },
  'rep-speed-range': range,
  'rep-speed-step': { step: number, unit: among('km', 'mi') },
  'undo-loses-run': null,
  'change-not-found': null,
};

export const PROBLEM_CODES = Object.keys(CHECKS) as readonly ProblemCode[];

const GENERAL: Problem = { code: 'general' };

export const problemOf = (e: Error): Problem =>
  (e instanceof EngineError ? e.problem : undefined) ?? GENERAL;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

// A stored problem or one from a server. Tolerant on purpose: one this version does not know is
// `general`, so a newer server's refusal still reads as a sentence
export function readProblem(v: unknown): Problem {
  if (!isObject(v) || typeof v.code !== 'string' || !Object.hasOwn(CHECKS, v.code)) return GENERAL;
  const { code, params } = v;
  const checks: Readonly<Record<string, Check>> | null = CHECKS[code as ProblemCode];
  if (checks === null) return { code } as Problem;
  const fields = Object.entries(checks);
  if (!isObject(params) || !fields.every(([k, valid]) => valid(params[k]))) return GENERAL;
  return { code, params: Object.fromEntries(fields.map(([k]) => [k, params[k]])) } as Problem;
}
