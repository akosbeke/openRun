/// <reference types="node" />
import { readFileSync, readdirSync } from 'node:fs';
import { CHANGE_NOTE_KINDS, PROBLEM_CODES, RUN_NAME_IDS, readProblem } from '@openrun/engine';
import type { Plan, PlanKind, PlanRecord, Problem } from '@openrun/engine';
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

// Every object in the files; a phone keeps its values as JSON in texts
function* objectsIn(v: unknown): Generator<Record<string, unknown>> {
  if (typeof v === 'string' && /^[[{]/.test(v)) yield* objectsIn(JSON.parse(v));
  else if (Array.isArray(v)) for (const item of v) yield* objectsIn(item);
  else if (isRecord(v)) {
    yield v;
    for (const value of Object.values(v)) yield* objectsIn(value);
  }
}

describe('data saved in format 5', () => {
  it('reads a server document without a loss', () => {
    const document = golden('document.json');
    expect(checkDocument(document)).toEqual(document);
  });

  it('reads one operation of every kind of that version without a loss', () => {
    const operations = golden('operations.json') as Operation[];
    for (const op of operations) expect(parseOperation(op, '2026-12-09'), op.op).toEqual(op);
  });

  it('reads one problem of every code of that version', () => {
    for (const problem of golden('problems.json') as Problem[]) {
      expect(readProblem(problem)).toEqual(problem);
    }
  });
});

// Fails for a kind added later until a file of the version that adds it holds one. Add a new file
// for it beside these; a later version reads the old ones and the new one
describe('the files of format 5 together', () => {
  const folder = new URL('./fixtures/format5/', import.meta.url);
  const objects = readdirSync(folder).flatMap((name) => [...objectsIn(golden(name))]);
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
    ['kind of operation', OPERATION_KINDS, () => valuesOf('op')],
    ['code of a problem', PROBLEM_CODES, () => valuesOf('code')],
    ['dismissal', Object.keys(DISMISSALS), () => new Set(objects.flatMap((o) => Object.keys(o)))],
  ])('hold every %s', (_, kinds, found) => {
    expect(missing(kinds, found())).toEqual([]);
  });

  function recordsIn(key: string) {
    return objects.flatMap((o) => (isRecord(o[key]) ? [o[key]] : []));
  }
});
