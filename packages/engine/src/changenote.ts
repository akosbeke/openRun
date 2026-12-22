import { ACTIVITY_TYPES } from './activityrecord.js';
import { InvalidRequestError } from './errors.js';
import { RUN_NAME_IDS } from './library.js';
import { isoDate } from './operations.js';
import {
  ALTITUDE_MAX_M,
  ALTITUDE_MIN_M,
  EASE_MAX_DAYS,
  EASE_MIN_DAYS,
  HEAT_MAX_C,
  HEAT_MIN_C,
  MAX_ACTIVITY_S,
  MAX_CUSTOM_DISTANCE_M,
  MAX_RESULT_DISTANCE_M,
  MAX_RESULT_TIME_S,
  TUNE_UP_NAME_MAX_CHARS,
} from './tables.js';
import type { ActivityType, DistanceUnit, IsoDate, RaceResult, RunNameId, Trip } from './types.js';
import { FEET_PER_METRE } from './units.js';
import { RESULT_SOURCES, distanceUnit, int, num, object, oneOf } from './validate.js';

// What a change to the plan was, as values: each reader words it in their language. Temperatures and
// elevations are in the unit the runner typed; other distances are in metres, whatever unit they show
export type ChangeNote =
  | {
      readonly kind: 'move';
      readonly session: RunNameId | 'strength';
      readonly fromDate: IsoDate;
      readonly toDate: IsoDate;
    }
  // The run was done on another day than planned
  | {
      readonly kind: 'movedToRunDay';
      readonly session: RunNameId;
      readonly fromDate: IsoDate;
      readonly toDate: IsoDate;
    }
  | {
      readonly kind: 'shorten';
      readonly session: RunNameId;
      readonly date: IsoDate; // the session's
      readonly target:
        { readonly metres: number; readonly unit: DistanceUnit } | { readonly seconds: number };
    }
  | { readonly kind: 'easeOff'; readonly start: IsoDate; readonly days: number }
  | {
      readonly kind: 'goAway';
      readonly start: IsoDate;
      readonly end: IsoDate;
      readonly running: Trip['running'];
    }
  | { readonly kind: 'days' | 'style'; readonly from: IsoDate }
  | { readonly kind: 'unit'; readonly from: IsoDate; readonly unit: DistanceUnit }
  | {
      readonly kind: 'tuneUp';
      readonly date: IsoDate;
      readonly distanceM: number;
      readonly name?: string; // only what the runner typed
    }
  | { readonly kind: 'goalTime'; readonly timeS?: number } // no time: cleared
  | { readonly kind: 'easeBackIn' }
  | { readonly kind: 'pacesFromTraining' }
  | {
      readonly kind: 'addActivity' | 'removeActivity';
      readonly date: IsoDate;
      readonly type: ActivityType;
    }
  | {
      readonly kind: 'hotDay';
      readonly date: IsoDate;
      readonly value: number;
      readonly unit: 'C' | 'F';
    }
  | { readonly kind: 'notHot'; readonly date: IsoDate }
  | {
      readonly kind: 'altitude';
      readonly start: IsoDate;
      readonly end: IsoDate;
      readonly value: number;
      readonly unit: 'm' | 'ft';
    }
  | {
      readonly kind: 'raceTime';
      readonly distanceM: number;
      readonly timeS: number;
      readonly source?: NonNullable<RaceResult['source']>;
    }
  | {
      readonly kind: 'shortenAfter' | 'easeAfter';
      readonly session: RunNameId;
      readonly date: IsoDate; // the session's, not the activity's
      // The activity's; absent when made by an assistant without access to runs
      readonly type?: ActivityType;
    };

const FIELDS: Record<ChangeNote['kind'], readonly string[]> = {
  move: ['session', 'fromDate', 'toDate'],
  movedToRunDay: ['session', 'fromDate', 'toDate'],
  shorten: ['session', 'date', 'target'],
  easeOff: ['start', 'days'],
  goAway: ['start', 'end', 'running'],
  days: ['from'],
  style: ['from'],
  unit: ['from', 'unit'],
  tuneUp: ['date', 'distanceM', 'name'],
  goalTime: ['timeS'],
  easeBackIn: [],
  pacesFromTraining: [],
  addActivity: ['date', 'type'],
  removeActivity: ['date', 'type'],
  hotDay: ['date', 'value', 'unit'],
  notHot: ['date'],
  altitude: ['start', 'end', 'value', 'unit'],
  raceTime: ['distanceM', 'timeS', 'source'],
  shortenAfter: ['session', 'date', 'type'],
  easeAfter: ['session', 'date', 'type'],
};
// Notes are stored: a new kind raises ENGINE_VERSION, STORED_FORMAT and EXPORT_VERSION
export const CHANGE_NOTE_KINDS = Object.keys(FIELDS) as readonly ChangeNote['kind'][];

export function checkChangeNote(v: unknown, path: string): ChangeNote {
  const kind = oneOf(object(v, path).kind, `${path}.kind`, CHANGE_NOTE_KINDS);
  const o = object(v, path, ['kind', ...FIELDS[kind]]);
  const at = (field: string) => `${path}.${field}`;
  const day = (field: string) => isoDate(o[field], at(field));
  const run = () => oneOf(o.session, at('session'), RUN_NAME_IDS);
  const activity = () => oneOf(o.type, at('type'), ACTIVITY_TYPES);
  const time = () => num(o.timeS, at('timeS'), 0, MAX_RESULT_TIME_S, true);
  const range = () => {
    const [start, end] = [day('start'), day('end')];
    if (start > end) throw new InvalidRequestError(at('end'), 'must not be before the start');
    return { start, end };
  };
  switch (kind) {
    case 'move': {
      const session = o.session === 'strength' ? 'strength' : run();
      return { kind, session, fromDate: day('fromDate'), toDate: day('toDate') };
    }
    case 'movedToRunDay':
      return { kind, session: run(), fromDate: day('fromDate'), toDate: day('toDate') };
    case 'shorten':
      return {
        kind,
        session: run(),
        date: day('date'),
        target: shortenTarget(o.target, at('target')),
      };
    case 'easeOff': {
      const days = int(o.days, at('days'), EASE_MIN_DAYS, EASE_MAX_DAYS);
      return { kind, start: day('start'), days };
    }
    case 'goAway':
      return { kind, ...range(), running: oneOf(o.running, at('running'), ['none', 'easy']) };
    case 'days':
    case 'style':
      return { kind, from: day('from') };
    case 'unit':
      return { kind, from: day('from'), unit: distanceUnit(o.unit, at('unit')) };
    case 'tuneUp':
      return {
        kind,
        date: day('date'),
        distanceM: num(o.distanceM, at('distanceM'), 0, MAX_CUSTOM_DISTANCE_M, true),
        ...(o.name !== undefined && { name: tuneUpName(o.name, at('name')) }),
      };
    case 'goalTime':
      return { kind, ...(o.timeS !== undefined && { timeS: time() }) };
    case 'easeBackIn':
    case 'pacesFromTraining':
      return { kind };
    case 'addActivity':
    case 'removeActivity':
      return { kind, date: day('date'), type: activity() };
    case 'hotDay': {
      const unit = oneOf(o.unit, at('unit'), ['C', 'F']);
      // The whole °F that round to the °C the engine takes
      const toCelsius = (n: number) => (unit === 'F' ? Math.round(((n - 32) * 5) / 9) : n);
      const value = typed(o.value, at('value'), toCelsius, HEAT_MIN_C, HEAT_MAX_C);
      return { kind, date: day('date'), value, unit };
    }
    case 'notHot':
      return { kind, date: day('date') };
    case 'altitude': {
      const unit = oneOf(o.unit, at('unit'), ['m', 'ft']);
      const toMetres = (n: number) => (unit === 'ft' ? Math.round(n / FEET_PER_METRE) : n);
      const value = typed(o.value, at('value'), toMetres, ALTITUDE_MIN_M, ALTITUDE_MAX_M);
      return { kind, ...range(), value, unit };
    }
    case 'raceTime': {
      const distanceM = num(o.distanceM, at('distanceM'), 0, MAX_RESULT_DISTANCE_M, true);
      return {
        kind,
        distanceM,
        timeS: time(),
        ...(o.source !== undefined && { source: oneOf(o.source, at('source'), RESULT_SOURCES) }),
      };
    }
    case 'shortenAfter':
    case 'easeAfter':
      return {
        kind,
        session: run(),
        date: day('date'),
        ...(o.type !== undefined && { type: activity() }),
      };
  }
}

function shortenTarget(
  v: unknown,
  path: string,
): Extract<ChangeNote, { kind: 'shorten' }>['target'] {
  if (Object.hasOwn(object(v, path), 'seconds')) {
    const { seconds } = object(v, path, ['seconds']);
    return { seconds: num(seconds, `${path}.seconds`, 0, MAX_ACTIVITY_S, true) };
  }
  const { metres, unit } = object(v, path, ['metres', 'unit']);
  return {
    metres: num(metres, `${path}.metres`, 0, MAX_RESULT_DISTANCE_M, true),
    unit: distanceUnit(unit, `${path}.unit`),
  };
}

function tuneUpName(v: unknown, path: string): string {
  if (typeof v !== 'string' || v === '' || v.length > TUNE_UP_NAME_MAX_CHARS) {
    throw new InvalidRequestError(path, `must be 1 to ${TUNE_UP_NAME_MAX_CHARS} characters`);
  }
  if (v !== v.trim()) throw new InvalidRequestError(path, 'must not start or end with a space');
  return v;
}

// A whole number in the unit it was typed in; its bounds are in the engine's unit
function typed(
  v: unknown,
  path: string,
  toEngine: (n: number) => number,
  min: number,
  max: number,
): number {
  if (!Number.isInteger(v)) throw new InvalidRequestError(path, 'must be an integer');
  num(toEngine(v as number), path, min, max);
  return v as number;
}
