import {
  ACTIVITY_TYPES,
  InvalidRequestError,
  MAX_REPEAT,
  RUN_NAME_IDS,
  checkActivityRecord,
  checkChangeNote,
  checkHrSetting,
  checkRunRecord,
  daysBetween,
  isInstant,
  isStepLabel,
  isoDate,
  validateRequest,
} from '@plansays/engine';
import type {
  ActivitySuggestion,
  ChangeNote,
  DistanceUnit,
  Effort,
  IsoDate,
  RaceResult,
  SessionLog,
  SkipReason,
  StepGoal,
  StepLabel,
  Style,
  TreadmillEntry,
  WatchStep,
  WatchWorkout,
  Weekday,
} from '@plansays/engine';
import type { Operation, OperationBody, PlanChange } from './operation.js';
import { isRecord } from './read.js';
import type { FoundTrackPoint, ImportInput, ImportState } from './runImport.js';
import { PLANNED_ID, isStartTime } from './startTimes.js';
import type { StartTime } from './startTimes.js';

// An operation from outside that is not one Plan Says Run makes. The message names the path
export class InvalidOperationError extends Error {
  override readonly name = 'InvalidOperationError';
  constructor(
    readonly path: string,
    reason: string,
  ) {
    super(`${path}: ${reason}`);
  }
}

function fail(path: string, reason: string): never {
  throw new InvalidOperationError(path, reason);
}

const MAX_ID = 200;
const MAX_TEXT = 200;

type Obj = Record<string, unknown>;

function object(v: unknown, path: string): Obj {
  if (!isRecord(v)) fail(path, 'is not an object');
  return v;
}

function text(v: unknown, path: string, max = MAX_TEXT): string {
  if (typeof v !== 'string') fail(path, 'is not a string');
  if (v.length > max) fail(path, `is longer than ${max} characters`);
  return v;
}

function id(v: unknown, path: string): string {
  if (text(v, path, MAX_ID) === '') fail(path, 'is empty');
  return v as string;
}

/** Whether `v` is valid as the id of a session, run or entry. */
export function isId(v: unknown): v is string {
  try {
    id(v, '');
    return true;
  } catch {
    return false;
  }
}

function num(v: unknown, path: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) fail(path, 'is not a finite number');
  return v;
}

function repeat(v: unknown, path: string): number {
  if (!Number.isInteger(v) || (v as number) < 1 || (v as number) > MAX_REPEAT) {
    fail(path, `is not a whole number from 1 to ${MAX_REPEAT}`);
  }
  return v as number;
}

function bool(v: unknown, path: string): boolean {
  if (typeof v !== 'boolean') fail(path, 'is not true or false');
  return v;
}

function day(v: unknown, path: string): IsoDate {
  try {
    return isoDate(v, path);
  } catch (e) {
    if (!(e instanceof InvalidRequestError)) throw e;
    fail(path, e.message);
  }
}

function instant(v: unknown, path: string): string {
  if (typeof v !== 'string' || !isInstant(v)) fail(path, 'is not an ISO instant');
  return v;
}

function planned(v: unknown, path: string): string {
  if (!PLANNED_ID.test(id(v, path))) fail(path, 'is not a planned id');
  return v as string;
}

function startTime(v: unknown, path: string): StartTime {
  if (!isStartTime(v)) fail(path, 'is not a time from 00:00 to 23:59');
  return v;
}

function oneOf<T extends string>(v: unknown, path: string, allowed: readonly T[]): T {
  if (!allowed.includes(v as T)) fail(path, `is not one of ${allowed.join(', ')}`);
  return v as T;
}

function list<T>(v: unknown, path: string, item: (x: unknown, path: string) => T): T[] {
  if (!Array.isArray(v)) fail(path, 'is not a list');
  return v.map((x, i) => item(x, `${path}[${i}]`));
}

// An optional field: absent stays absent
function opt<K extends string, T>(
  o: Obj,
  key: K,
  path: string,
  read: (v: unknown, path: string) => T,
): { [k in K]?: T } {
  const v = o[key];
  return v === undefined ? {} : ({ [key]: read(v, `${path}.${key}`) } as { [k in K]: T });
}

// An engine check names fields under its own root, such as `run`; the error puts `path` there
function engine<T>(check: () => T, root: string, path: string): T {
  try {
    return check();
  } catch (e) {
    if (!(e instanceof InvalidRequestError)) throw e;
    const { field } = e;
    const rest = root === '' ? (field === '' ? '' : `.${field}`) : field.slice(root.length);
    fail(field.startsWith(root) ? `${path}${rest}` : path, e.message);
  }
}

const UNITS = ['km', 'mi'] as const satisfies readonly DistanceUnit[];
const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const satisfies Weekday[];
const SKIP_REASONS = [
  'ill',
  'injured',
  'noTime',
  'tiredOrSore',
  'other',
] as const satisfies SkipReason[];
const RESULT_SOURCES = ['timeTrial', 'tuneUp', 'training'] as const satisfies NonNullable<
  RaceResult['source']
>[];

const unit = (v: unknown, path: string) => oneOf(v, path, UNITS);
const request = (v: unknown, path: string) => engine(() => validateRequest(v), '', path);

function window(v: unknown, path: string) {
  const o = object(v, path);
  return { start: day(o.start, `${path}.start`), days: num(o.days, `${path}.days`) };
}

function raceResult(v: unknown, path: string): RaceResult {
  const o = object(v, path);
  return {
    distanceM: num(o.distanceM, `${path}.distanceM`),
    timeS: num(o.timeS, `${path}.timeS`),
    date: day(o.date, `${path}.date`),
    ...opt(o, 'source', path, (x, p) => oneOf(x, p, RESULT_SOURCES)),
  };
}

function style(v: unknown, path: string): Style {
  const o = object(v, path);
  return {
    volume: oneOf(o.volume, `${path}.volume`, ['steady', 'progressive']),
    difficulty: oneOf(o.difficulty, `${path}.difficulty`, [
      'comfortable',
      'balanced',
      'challenging',
    ]),
  };
}

function suggestion(v: unknown, path: string): ActivitySuggestion {
  const o = object(v, path);
  const p = (k: string) => `${path}.${k}`;
  return {
    activityId: id(o.activityId, p('activityId')),
    sessionId: id(o.sessionId, p('sessionId')),
    run: oneOf(o.run, p('run'), ['long', 'quality']),
    ratio: num(o.ratio, p('ratio')),
    comparison: oneOf(o.comparison, p('comparison'), ['harder', 'aboutAs', 'nearly']),
    when: oneOf(o.when, p('when'), ['today', 'yesterday']),
    runDay: oneOf(o.runDay, p('runDay'), ['today', 'tomorrow']),
    canShorten: bool(o.canShorten, p('canShorten')),
    canEase: bool(o.canEase, p('canEase')),
  };
}

const repUnit = (v: unknown, path: string) => oneOf(v, path, ['mi'] as const);

function attached(v: unknown, path: string): true {
  if (v !== true) fail(path, 'is not true');
  return v;
}

function treadmillEntry(v: unknown, path: string): TreadmillEntry {
  const o = object(v, path);
  return {
    effort: num(o.effort, `${path}.effort`),
    repKph: list(o.repKph, `${path}.repKph`, num),
    ...opt(o, 'repUnit', path, repUnit),
  };
}

function sessionLog(v: unknown, path: string): SessionLog {
  const o = object(v, path);
  return {
    sessionId: id(o.sessionId, `${path}.sessionId`),
    date: day(o.date, `${path}.date`),
    status: oneOf(o.status, `${path}.status`, ['done', 'skipped']),
    ...opt(o, 'skipReason', path, (x, p) => oneOf(x, p, SKIP_REASONS)),
    ...opt(o, 'where', path, (x, p) => oneOf(x, p, ['treadmill', 'outdoors'] as const)),
    ...opt(o, 'effort', path, num),
    ...opt(o, 'repKph', path, (x, p) => list(x, p, num)),
    ...opt(o, 'repUnit', path, repUnit),
    ...opt(o, 'runId', path, id),
    ...opt(o, 'runAttached', path, attached),
  };
}

function goal(v: unknown, path: string): StepGoal {
  const o = object(v, path);
  const type = oneOf(o.type, `${path}.type`, ['distance', 'time', 'open']);
  if (type === 'distance') return { type, metres: num(o.metres, `${path}.metres`) };
  if (type === 'time') return { type, seconds: num(o.seconds, `${path}.seconds`) };
  return { type };
}

function stepLabel(v: unknown, path: string): StepLabel {
  if (!isStepLabel(v)) fail(path, 'is not a step label');
  const { step } = v;
  if (v.unit === undefined) return { step };
  return v.kph !== undefined
    ? { step, kph: v.kph, unit: v.unit }
    : { step, maxKph: v.maxKph, unit: v.unit };
}

function watchStep(v: unknown, path: string): WatchStep {
  const o = object(v, path);
  return {
    goal: goal(o.goal, `${path}.goal`),
    ...opt(o, 'goalUnit', path, (x, p) => oneOf(x, p, ['mi'] as const)),
    purpose: oneOf(o.purpose, `${path}.purpose`, ['work', 'recovery']),
    label: stepLabel(o.label, `${path}.label`),
    ...opt(o, 'speedAlert', path, (x, p) => {
      const a = object(x, p);
      return { minKph: num(a.minKph, `${p}.minKph`), maxKph: num(a.maxKph, `${p}.maxKph`) };
    }),
  };
}

function workout(v: unknown, path: string): WatchWorkout {
  const o = object(v, path);
  return {
    sessionId: id(o.sessionId, `${path}.sessionId`),
    date: day(o.date, `${path}.date`),
    nameId: oneOf(o.nameId, `${path}.nameId`, RUN_NAME_IDS),
    location: oneOf(o.location, `${path}.location`, ['outdoor', 'indoor']),
    ...opt(o, 'warmup', path, watchStep),
    blocks: list(o.blocks, `${path}.blocks`, (x, p) => {
      const b = object(x, p);
      return {
        repeat: repeat(b.repeat, `${p}.repeat`),
        steps: list(b.steps, `${p}.steps`, watchStep),
      };
    }),
    ...opt(o, 'cooldown', path, watchStep),
  };
}

function trackPoint(v: unknown, path: string): FoundTrackPoint {
  const o = object(v, path);
  return { t: num(o.t, `${path}.t`), d: num(o.d, `${path}.d`), ...opt(o, 'hr', path, num) };
}

// A workout read from Health: the import keeps what the engine accepts and warns about the rest
function healthRun(o: Obj, path: string) {
  const p = (k: string) => `${path}.${k}`;
  const source = object(o.source, p('source'));
  return {
    workoutId: id(o.workoutId, p('workoutId')),
    start: text(o.start, p('start')),
    end: text(o.end, p('end')),
    indoor: bool(o.indoor, p('indoor')),
    distanceM: num(o.distanceM, p('distanceM')),
    movingS: num(o.movingS, p('movingS')),
    elapsedS: num(o.elapsedS, p('elapsedS')),
    ...opt(o, 'effort', path, num),
    track: list(o.track, p('track'), trackPoint),
    source: {
      bundleId: text(source.bundleId, p('source.bundleId')),
      name: text(source.name, p('source.name')),
    },
    ...opt(o, 'ascentM', path, num),
    ...opt(o, 'descentM', path, num),
    date: day(o.date, p('date')),
  };
}

const withoutPrototype = <T>(entries: [string, T][]): Record<string, T> =>
  Object.assign(Object.create(null) as Record<string, T>, Object.fromEntries(entries));

function importInput(o: Obj, path: string): ImportInput {
  const p = (k: string) => `${path}.${k}`;
  // Without a prototype, a plan id such as `constructor` finds no sent workout
  const sent =
    o.sent === 'unreadable'
      ? 'unreadable'
      : withoutPrototype(
          Object.entries(object(o.sent, p('sent'))).map(([planId, x]) => {
            const at = `${p('sent')}.${id(planId, p('sent'))}`;
            const s = object(x, at);
            const entry = {
              plannedId: id(s.plannedId, `${at}.plannedId`),
              workout: workout(s.workout, `${at}.workout`),
            };
            return [planId, entry];
          }),
        );
  return {
    runs: list(o.runs, p('runs'), (x, at) => {
      const r = object(x, at);
      return {
        ...healthRun(r, at),
        ...opt(r, 'planId', at, id),
        steps: list(r.steps, `${at}.steps`, (s, sp) => {
          const step = object(s, sp);
          return {
            durationS: num(step.durationS, `${sp}.durationS`),
            distanceM: num(step.distanceM, `${sp}.distanceM`),
          };
        }),
      };
    }),
    unreadable: list(o.unreadable, p('unreadable'), (x, at) => healthRun(object(x, at), at)),
    sent,
    recordOnly: bool(o.recordOnly, p('recordOnly')),
    fromWatch: list(o.fromWatch, p('fromWatch'), (x, at): ImportState['fromWatch'][number] => {
      const f = object(x, at);
      return {
        plannedId: id(f.plannedId, `${at}.plannedId`),
        workoutId: id(f.workoutId, `${at}.workoutId`),
        date: day(f.date, `${at}.date`),
        entry: sessionLog(f.entry, `${at}.entry`),
      };
    }),
    treadmill: list(o.treadmill, p('treadmill'), (x, at): ImportState['treadmill'][number] => {
      const t = object(x, at);
      return {
        planId: id(t.planId, `${at}.planId`),
        plannedId: id(t.plannedId, `${at}.plannedId`),
        date: day(t.date, `${at}.date`),
        ...opt(t, 'workoutId', at, id),
        ...opt(t, 'effort', at, num),
      };
    }),
    efforts: list(o.efforts, p('efforts'), (x, at) => {
      const e = object(x, at);
      return { workoutId: id(e.workoutId, `${at}.workoutId`), ...opt(e, 'effort', at, num) };
    }),
    moveEntryId: id(o.moveEntryId, p('moveEntryId')),
  };
}

const NONE = {} as Record<string, never>;

// Each kind's arguments, read out of the args object; `today` is the operation's day
type ArgsOf<K> = OperationBody extends infer B
  ? B extends { op: infer O; args: infer A }
    ? K extends O
      ? A
      : never
    : never
  : never;

const ARGS: { [K in Operation['op']]: (a: Obj, today: IsoDate) => ArgsOf<K> } = {
  moveSession: (a) => ({
    sessionId: id(a.sessionId, 'args.sessionId'),
    toDate: day(a.toDate, 'args.toDate'),
  }),
  shortenSession: (a) => {
    const t = object(a.target, 'args.target');
    if (t.seconds !== undefined && t.metres !== undefined) {
      fail('args.target', 'has both seconds and metres');
    }
    const target =
      t.seconds !== undefined
        ? { seconds: num(t.seconds, 'args.target.seconds') }
        : { metres: num(t.metres, 'args.target.metres') };
    return { sessionId: id(a.sessionId, 'args.sessionId'), target };
  },
  easeOff: (a) => ({ window: window(a.window, 'args.window') }),
  goAway: (a) => {
    const t = object(a.trip, 'args.trip');
    return {
      trip: {
        start: day(t.start, 'args.trip.start'),
        end: day(t.end, 'args.trip.end'),
        running: oneOf(t.running, 'args.trip.running', ['none', 'easy']),
      },
    };
  },
  changeDays: (a) => {
    const c = object(a.change, 'args.change');
    const d = object(c.days, 'args.change.days');
    return {
      change: {
        from: day(c.from, 'args.change.from'),
        days: {
          availableDays: list(d.availableDays, 'args.change.days.availableDays', (x, p) =>
            oneOf(x, p, WEEKDAYS),
          ),
          longRunDay: oneOf(d.longRunDay, 'args.change.days.longRunDay', WEEKDAYS),
          runsPerWeek: num(d.runsPerWeek, 'args.change.days.runsPerWeek'),
        },
      },
    };
  },
  changeStyle: (a) => {
    const c = object(a.change, 'args.change');
    return {
      change: { from: day(c.from, 'args.change.from'), style: style(c.style, 'args.change.style') },
    };
  },
  addTuneUp: (a) => {
    const r = object(a.race, 'args.race');
    return {
      race: {
        date: day(r.date, 'args.race.date'),
        distanceM: num(r.distanceM, 'args.race.distanceM'),
        ...opt(r, 'name', 'args.race', text),
        ...opt(r, 'goalTimeS', 'args.race', num),
      },
    };
  },
  setGoalTime: (a) => opt(a, 'goalTimeS', 'args', num),
  easeBackIn: () => NONE,
  addActivity: (a) => {
    const x = object(a.activity, 'args.activity');
    return {
      activity: {
        date: day(x.date, 'args.activity.date'),
        type: oneOf(x.type, 'args.activity.type', ACTIVITY_TYPES),
        minutes: num(x.minutes, 'args.activity.minutes'),
        ...opt(x, 'effort', 'args.activity', (v, p) => num(v, p) as Effort),
      },
    };
  },
  removeActivity: (a) => ({ sessionId: id(a.sessionId, 'args.sessionId') }),
  hotDay: (a) => {
    const d = object(a.day, 'args.day');
    return {
      day: { date: day(d.date, 'args.day.date'), celsius: num(d.celsius, 'args.day.celsius') },
    };
  },
  clearHotDay: (a) => ({ date: day(a.date, 'args.date') }),
  atAltitude: (a) => {
    const s = object(a.stay, 'args.stay');
    return {
      stay: {
        window: window(s.window, 'args.stay.window'),
        metres: num(s.metres, 'args.stay.metres'),
      },
    };
  },
  recalibrate: (a) => ({ result: raceResult(a.result, 'args.result') }),
  shortenForActivity: (a) => ({ suggestion: suggestion(a.suggestion, 'args.suggestion') }),
  easeForActivity: (a) => ({ suggestion: suggestion(a.suggestion, 'args.suggestion') }),
  changeUnit: (a) => ({ from: day(a.from, 'args.from'), unit: unit(a.unit, 'args.unit') }),
  undo: (a) => ({ entryId: id(a.entryId, 'args.entryId') }),
  dismissSuggestion: (a) => {
    const kind = oneOf(a.kind, 'args.kind', ['pace', 'skip', 'missed', 'activity']);
    return kind === 'activity' ? { kind, sessionId: id(a.sessionId, 'args.sessionId') } : { kind };
  },
  logSession: (a) => ({ entry: sessionLog(a.entry, 'args.entry') }),
  startPlan: (a) => ({
    request: request(a.request, 'args.request'),
    id: id(a.id, 'args.id'),
    unit: unit(a.unit, 'args.unit'),
  }),
  lineUp: (a) => ({ request: request(a.request, 'args.request') }),
  removeLined: () => NONE,
  dismissGoal: () => NONE,
  setRaceResult: (a) => ({ result: raceResult(a.result, 'args.result') }),
  advance: () => NONE,
  setUnit: (a) => ({ unit: unit(a.unit, 'args.unit') }),
  setHr: (a, today) => ({
    setting: engine(() => checkHrSetting(a.setting, today), 'hr', 'args.setting'),
  }),
  setStartTime: (a) => ({
    planId: id(a.planId, 'args.planId'),
    plannedId: planned(a.plannedId, 'args.plannedId'),
    ...opt(a, 'time', 'args', startTime),
  }),
  recordRuns: (a) => ({
    records: list(a.records, 'args.records', (x, p) => engine(() => checkRunRecord(x), 'run', p)),
  }),
  deleteRuns: (a) => ({ ids: list(a.ids, 'args.ids', id) }),
  linkRun: (a) => ({
    runId: id(a.runId, 'args.runId'),
    sessionId: id(a.sessionId, 'args.sessionId'),
    moveEntryId: id(a.moveEntryId, 'args.moveEntryId'),
    ...opt(a, 'treadmill', 'args', treadmillEntry),
  }),
  unlinkRun: (a) => ({ runId: id(a.runId, 'args.runId') }),
  recordActivities: (a) => ({
    records: list(a.records, 'args.records', (x, p) =>
      engine(() => checkActivityRecord(x), 'activity', p),
    ),
  }),
  deleteActivities: (a) => ({ ids: list(a.ids, 'args.ids', id) }),
  importRuns: (a) => importInput(a, 'args'),
};

export const OPERATION_KINDS = Object.keys(ARGS) as readonly Operation['op'][];

const PLAN_CHANGES: ReadonlySet<Operation['op']> = new Set([
  'moveSession',
  'shortenSession',
  'easeOff',
  'goAway',
  'changeDays',
  'changeStyle',
  'addTuneUp',
  'setGoalTime',
  'easeBackIn',
  'addActivity',
  'removeActivity',
  'hotDay',
  'clearHotDay',
  'atAltitude',
  'recalibrate',
  'shortenForActivity',
  'easeForActivity',
  'changeUnit',
] satisfies PlanChange['op'][]);

// A plan change or a new plan is applied only to the plan the sender saw
export const needsExpect = (op: Operation): boolean =>
  PLAN_CHANGES.has(op.op) || op.op === 'startPlan';

const VERSION = /^\d+\.\d+\.\d+$/;

// The server's boundary check: an operation Plan Says Run could have made, with unknown fields dropped
export function parseOperation(v: unknown, serverToday: IsoDate): Operation {
  const o = object(v, 'operation');
  const kind = o.op;
  if (typeof kind !== 'string' || !Object.hasOwn(ARGS, kind))
    fail('op', 'is not a known operation');
  const op = kind as Operation['op'];
  const today = day(o.today, 'today');
  if (daysBetween(serverToday, today) > 1) fail('today', 'is more than a day after the server’s');
  const at = instant(o.at, 'at');
  const waiting = list(o.waiting, 'waiting', id);
  const { engineVersion } = o;
  if (typeof engineVersion !== 'string' || !VERSION.test(engineVersion)) {
    fail('engineVersion', 'is not a version');
  }
  const args = ARGS[op](object(o.args, 'args'), today);
  let entry: { entry?: { id: string; note: ChangeNote } } = {};
  if (PLAN_CHANGES.has(op)) {
    const e = object(o.entry, 'entry');
    const note = engine(() => checkChangeNote(e.note, 'note'), 'note', 'entry.note');
    entry = { entry: { id: id(e.id, 'entry.id'), note } };
  } else if (o.entry !== undefined) {
    fail('entry', 'is only for a plan change');
  }
  return { op, args, ...entry, today, at, waiting, engineVersion } as Operation;
}
