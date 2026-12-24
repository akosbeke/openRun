/// <reference types="node" />
import { readFileSync, readdirSync } from 'node:fs';
import { CHANGE_NOTE_KINDS, PROBLEM_CODES, RUN_NAME_IDS, readProblem } from '@plansays/engine';
import type { Plan, PlanKind, PlanRecord, Problem, Reason, ReasonCode } from '@plansays/engine';
import { checkDocument } from './check.js';
import type { Operation } from './operation.js';
import { OPERATION_KINDS, parseOperation } from './parse.js';
import { isRecord } from './read.js';

// Files saved by the first version with stored format 5 (engine 0.3.0). Runners' own data looks like
// this, so every later version must keep reading these files unchanged: never regenerate or edit
// them, also when the format grows. The app and server tests read them too
const golden = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`./fixtures/format5/${name}`, import.meta.url), 'utf8'));

type Kinds<K extends string> = Readonly<Record<K, true>>;
const PLAN_KINDS: Kinds<PlanKind> = { race: true, runWalk: true, base: true, recovery: true };
const ADJUSTMENT_KINDS: Kinds<PlanRecord['kind']> = {
  away: true,
  easing: true,
  days: true,
  style: true,
  unit: true,
  realign: true,
  heat: true,
  altitude: true,
  activity: true,
};
const DISMISSALS: Kinds<keyof Plan & `${string}Dismissed`> = {
  paceDismissed: true,
  skipDismissed: true,
  missedDismissed: true,
  activityDismissed: true,
};
const REASON_CODES: Kinds<ReasonCode> = {
  PHASE_PURPOSE: true,
  SESSION_PURPOSE: true,
  CUTBACK_WEEK: true,
  TIME_TRIAL_RECALIBRATE: true,
  TIME_TRIAL_ESTIMATED_FITNESS: true,
  TAPER_WEEK: true,
  RACE_DAY: true,
  RACE_FORECAST: true,
  LEAD_IN_WEEK: true,
  PLAN_SHORT: true,
  RESULT_OLD: true,
  RUN_WALK_PLAN_SUGGESTED: true,
  QUALITY_REDUCED: true,
  STRENGTH_DOWNGRADED: true,
  STRENGTH_DROPPED: true,
  STRENGTH_PLACEMENT: true,
  INJURY_GROWTH_REDUCED: true,
  RUN_WALK_WEEK: true,
  VOLUME_LIMITED_BY_RUNS: true,
  RUNS_REDUCED: true,
  TIME_TRIAL_SKIPPED: true,
  AWAY_EASY: true,
  EASING: true,
  RETURN: true,
  TUNE_UP: true,
  TUNE_UP_BEFORE: true,
  TUNE_UP_AFTER: true,
  SHORTENED: true,
  EASED_FOR_ACTIVITY: true,
  MOVED_FOR_ACTIVITY: true,
  SHORTENED_FOR_ACTIVITY: true,
  ACTIVITY_CLASH_KEPT: true,
  ACTIVITY_NEAR_RACE: true,
  PLANNED_ACTIVITY: true,
  MOVED_HARD_ADJACENT: true,
  MOVED_STRENGTH_AFTER_LONG: true,
  MOVED_STRENGTH_BEFORE_HARD: true,
  MOVED_RUN_UNAVAILABLE: true,
  START_VOLUME_RAISED: true,
  QUALITY_FIT_TO_WEEK: true,
  STYLE_RECOMMENDED: true,
  REALIGN_LATE: true,
  HOT_DAY: true,
  ALTITUDE: true,
};

// Every object in the files; a phone keeps its values as JSON in texts
function* objectsIn(v: unknown): Generator<Record<string, unknown>> {
  if (typeof v === 'string' && /^[[{]/.test(v)) yield* objectsIn(JSON.parse(v));
  else if (Array.isArray(v)) for (const item of v) yield* objectsIn(item);
  else if (isRecord(v)) {
    yield v;
    for (const value of Object.values(v)) yield* objectsIn(value);
  }
}

// Added after format 5, so its files can't hold one. Those of format 6 hold the start time ones, and
// those of format 7 the ones for moves to another week (see format6.test.ts and format7.test.ts)
const LATER_OPERATIONS: readonly Operation['op'][] = ['setStartTime'];
const LATER_PROBLEMS: readonly Problem['code'][] = [
  'start-time-logged',
  'move-race-week',
  'days-moved-runs',
  'next-moved-session',
];

const NAMES = readdirSync(new URL('./fixtures/format5/', import.meta.url));

// How a file is read, by its prefix or its whole name, so a file added later is read too. The
// app's tests read every phone, the export and the holds of the sync
const READERS: Readonly<Record<string, ((name: string) => void) | 'app'>> = {
  // document-warnings.json holds the codes this version shows with a change or a choice and never
  // stores itself, put in the warnings of a small plan by hand
  document: (name) => {
    const document = golden(name);
    expect(checkDocument(document)).toEqual(document);
  },
  operations: (name) => {
    const operations = golden(name) as Operation[];
    expect(operations.length).toBeGreaterThan(0);
    for (const op of operations) expect(parseOperation(op, '2026-12-09'), op.op).toEqual(op);
  },
  problems: (name) => {
    const problems = golden(name) as Problem[];
    expect(problems.length).toBeGreaterThan(0);
    for (const problem of problems) expect(readProblem(problem)).toEqual(problem);
  },
  phone: 'app',
  'export.json': 'app',
  'sync-holds.json': 'app',
};

const readerOf = (name: string) =>
  Object.entries(READERS).find(
    ([key]) => name === key || name === `${key}.json` || name.startsWith(`${key}-`),
  )?.[1];

describe('data saved in format 5', () => {
  it.each(NAMES)('%s has a test that reads it', (name) => {
    expect(readerOf(name)).toBeDefined();
  });

  it.each(NAMES.filter((name) => typeof readerOf(name) === 'function'))(
    'reads %s without a loss',
    (name) => {
      const read = readerOf(name);
      if (typeof read === 'function') read(name);
    },
  );
});

// Fails for a kind added later until a file of the version that adds it holds one. Add a new file
// for it beside these; a later version reads the old ones and the new one
describe('the files of format 5 together', () => {
  const objects = NAMES.flatMap((name) => [...objectsIn(golden(name))]);
  const valuesOf = (key: string, from = objects) => new Set(from.map((o) => o[key]));
  const listed = (key: string) =>
    objects.flatMap((o) => (Array.isArray(o[key]) ? (o[key] as Record<string, unknown>[]) : []));
  const missing = (kinds: readonly string[], found: ReadonlySet<unknown>) =>
    kinds.filter((kind) => !found.has(kind));

  it.each([
    ['name of a run', RUN_NAME_IDS, () => valuesOf('nameId')],
    ['kind of plan', Object.keys(PLAN_KINDS), () => valuesOf('kind', recordsIn('request'))],
    [
      'kind of plan record',
      Object.keys(ADJUSTMENT_KINDS),
      () => valuesOf('kind', listed('adjustments')),
    ],
    ['kind of change', CHANGE_NOTE_KINDS, () => valuesOf('kind', recordsIn('note'))],
    [
      'kind of operation',
      OPERATION_KINDS.filter((kind) => !LATER_OPERATIONS.includes(kind)),
      () => valuesOf('op'),
    ],
    [
      'code of a problem',
      PROBLEM_CODES.filter((code) => !LATER_PROBLEMS.includes(code)),
      () => valuesOf('code'),
    ],
    ['code of a reason', Object.keys(REASON_CODES), reasonCodes],
    ['dismissal', Object.keys(DISMISSALS), () => new Set(objects.flatMap((o) => Object.keys(o)))],
  ])('hold every %s', (_, kinds, found) => {
    expect(missing(kinds, found())).toEqual([]);
  });

  it('hold every optional field that a phone can carry', () => {
    const logs = listed('log');
    const chains = objects.filter((o) => 'currentId' in o);
    const sessions = listed('sessions');
    const runners = recordsIn('runner');
    const holds = (from: readonly Record<string, unknown>[], key: string) =>
      from.some((o) => o[key] !== undefined);
    expect({
      raceId: holds(chains, 'raceId'),
      raceResult: holds(chains, 'raceResult'),
      extendError: holds(chains, 'extendError'),
      runAttached: holds(logs, 'runAttached'),
      movedFrom: holds(sessions, 'movedFrom'),
      skipReason: holds(logs, 'skipReason'),
      injuryNotes: holds(runners, 'injuryNotes'),
      maxHr: holds(runners, 'maxHr'),
      lthr: holds(runners, 'lthr'),
      hrZones: holds(runners, 'hrZones'),
      treadmillMph: logs.some(
        (l) => l.where === 'treadmill' && l.repUnit === 'mi' && Array.isArray(l.repKph),
      ),
    }).toEqual({
      raceId: true,
      raceResult: true,
      extendError: true,
      runAttached: true,
      movedFrom: true,
      skipReason: true,
      injuryNotes: true,
      maxHr: true,
      lthr: true,
      hrZones: true,
      treadmillMph: true,
    });
  });

  // Only where a plan stores them: `code` alone is also the key of a problem
  function reasonCodes() {
    const reasons = [...listed('why'), ...listed('warnings')] as unknown as Reason[];
    return new Set(reasons.map((r) => r.code));
  }

  function recordsIn(key: string) {
    return objects.flatMap((o) => (isRecord(o[key]) ? [o[key]] : []));
  }
});
