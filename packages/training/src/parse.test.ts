import { EngineError } from '@openrun/engine';
import type { IsoDate } from '@openrun/engine';
import { MissingUnitError, applyOperation } from './apply.js';
import { LinedStartError, NoGoalRaceError } from './chain.js';
import { checkDocument } from './check.js';
import type { TrainingDocument } from './document.js';
import { NoPlanError } from './operation.js';
import type { Operation } from './operation.js';
import { InvalidOperationError, OPERATION_KINDS, needsExpect, parseOperation } from './parse.js';
import { TODAY, parseFixtures } from './parse.fixtures.test-helpers.js';

const json = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const fixture = (kind: Operation['op']): Operation => {
  const found = parseFixtures.find((f) => f.op.op === kind);
  if (found === undefined) throw new Error(`no fixture for ${kind}`);
  return json(found.op);
};
const addDays = (d: IsoDate, n: number): IsoDate => {
  const date = new Date(`${d}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + n);
  return date.toISOString().slice(0, 10);
};
const parsed = (v: unknown) => parseOperation(v, TODAY);

const PLAN_CHANGES = [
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
];

describe('parseOperation', () => {
  it.each(parseFixtures.map((f) => [f.op.op, f.op] as const))(
    'takes a valid %s as it is',
    (_kind, op) => {
      expect(parsed(json(op))).toEqual(json(op));
    },
  );

  it('has one fixture for every kind', () => {
    const kinds = parseFixtures.map((f) => f.op.op);
    expect(new Set(kinds).size).toBe(kinds.length);
    expect([...kinds].sort()).toEqual([...OPERATION_KINDS].sort());
  });

  it('applies every fixture to its document', () => {
    for (const { op, doc } of parseFixtures) {
      expect(() => checkDocument(json(applyOperation(doc, op).doc)), op.op).not.toThrow();
    }
  });

  it('drops unknown fields at every level', () => {
    const op = fixture('goAway');
    const extra = {
      ...op,
      secret: 1,
      args: { ...op.args, more: true, trip: { ...(op.args as { trip: object }).trip, x: 'y' } },
      entry: { ...(op as { entry: object }).entry, note: 'n' },
    };
    expect(parsed(extra)).toEqual(op);
    const log = fixture('importRuns');
    const runs = (log.args as { runs: object[] }).runs.map((r) => ({ ...r, extra: 1 }));
    expect(parsed({ ...log, args: { ...log.args, runs } })).toEqual(log);
  });

  it('refuses an unknown kind, a missing kind and a non-object', () => {
    expect(() => parsed({ ...fixture('advance'), op: 'dropTable' })).toThrow(InvalidOperationError);
    expect(() => parsed({ ...fixture('advance'), op: undefined })).toThrow(InvalidOperationError);
    expect(() => parsed('advance')).toThrow(InvalidOperationError);
    expect(() => parsed(null)).toThrow(InvalidOperationError);
    expect(() => parsed({ ...fixture('advance'), op: 'toString' })).toThrow(InvalidOperationError);
  });

  it('takes a day up to one day after the server’s, and any earlier day', () => {
    const op = fixture('advance');
    expect(parsed({ ...op, today: addDays(TODAY, 1) }).today).toBe(addDays(TODAY, 1));
    expect(() => parsed({ ...op, today: addDays(TODAY, 2) })).toThrow(InvalidOperationError);
    expect(parsed({ ...op, today: addDays(TODAY, -30) }).today).toBe(addDays(TODAY, -30));
    expect(() => parsed({ ...op, today: '2026-02-30' })).toThrow(InvalidOperationError);
  });

  it('checks the instant, the waiting runs and the engine version', () => {
    const op = fixture('advance');
    expect(() => parsed({ ...op, at: '2026-12-09' })).toThrow(InvalidOperationError);
    expect(() => parsed({ ...op, waiting: [1] })).toThrow(InvalidOperationError);
    expect(() => parsed({ ...op, waiting: 's1' })).toThrow(InvalidOperationError);
    expect(() => parsed({ ...op, engineVersion: '1.2' })).toThrow(InvalidOperationError);
    expect(() => parsed({ ...op, engineVersion: '1.2.3-beta' })).toThrow(InvalidOperationError);
    expect(parsed({ ...op, engineVersion: '10.20.30' }).engineVersion).toBe('10.20.30');
  });

  it('checks the undo entry: only on plan changes, with a short label', () => {
    const move = fixture('moveSession') as Extract<Operation, { op: 'moveSession' }>;
    const label = (n: number) => ({ ...move, entry: { id: 'e1', label: 'x'.repeat(n) } });
    expect(parsed(label(200))).toEqual(label(200));
    expect(() => parsed(label(201))).toThrow(InvalidOperationError);
    expect(() => parsed({ ...move, entry: { id: '', label: 'Moved' } })).toThrow(
      InvalidOperationError,
    );
    expect(() => parsed({ ...move, entry: { id: 'x'.repeat(201), label: 'Moved' } })).toThrow(
      InvalidOperationError,
    );
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { entry, ...bare } = move;
    expect(() => parsed(bare)).toThrow(InvalidOperationError);
    expect(() => parsed({ ...fixture('advance'), entry: move.entry })).toThrow(
      InvalidOperationError,
    );
  });

  it('finds no sent workout for a plan id named like an object property', () => {
    const { op, doc } = parseFixtures.find((f) => f.op.op === 'importRuns') as {
      op: Extract<Operation, { op: 'importRuns' }>;
      doc: Parameters<typeof applyOperation>[0];
    };
    const runs = op.args.runs.map((r) => ({ ...r, planId: 'constructor' }));
    const { outcome } = applyOperation(doc, parsed(json({ ...op, args: { ...op.args, runs } })));
    expect(outcome.kind === 'import' && outcome.warnings).toContain(
      'No sent workout for the run w1 (plan id constructor)',
    );
  });

  it('refuses a shortening by both seconds and metres', () => {
    const op = fixture('shortenSession') as Extract<Operation, { op: 'shortenSession' }>;
    const target = { seconds: 1200, metres: 4000 };
    expect(() => parsed({ ...op, args: { ...op.args, target } })).toThrow(/args\.target/);
  });

  it('names the path in the error', () => {
    const op = fixture('goAway');
    expect(() =>
      parsed({ ...op, args: { trip: { start: '2026-12-21', end: 5, running: 'easy' } } }),
    ).toThrow(/args\.trip\.end/);
  });

  it('checks a plan request, a record and an HR setting with the engine', () => {
    const start = fixture('startPlan') as Extract<Operation, { op: 'startPlan' }>;
    const request = { ...start.args.request, startDate: 'soon' };
    expect(() => parsed({ ...start, args: { ...start.args, request } })).toThrow(
      /args\.request\.startDate/,
    );
    const runs = fixture('recordRuns') as Extract<Operation, { op: 'recordRuns' }>;
    const records = [{ ...runs.args.records[0], distanceM: -1 }];
    expect(() => parsed({ ...runs, args: { records } })).toThrow(InvalidOperationError);
    const hr = fixture('setHr');
    // Two years old on the operation's day
    const setting = { birthDate: addDays(TODAY, -800) };
    expect(() => parsed({ ...hr, args: { setting } })).toThrow(InvalidOperationError);
  });
});

describe('needsExpect', () => {
  it('is true for every plan change and for starting a plan, false otherwise', () => {
    const expecting = parseFixtures.filter((f) => needsExpect(f.op)).map((f) => f.op.op);
    expect(expecting.sort()).toEqual([...PLAN_CHANGES, 'startPlan'].sort());
    expect(PLAN_CHANGES).toHaveLength(18);
  });
});

type Path = (string | number)[];

// Every primitive, empty list and empty object in `v`, by its path
function leaves(v: unknown, path: Path = []): Path[] {
  if (Array.isArray(v) && v.length > 0) return v.flatMap((x, i) => leaves(x, [...path, i]));
  if (typeof v === 'object' && v !== null && Object.keys(v).length > 0) {
    return Object.entries(v).flatMap(([k, x]) => leaves(x, [...path, k]));
  }
  return [path];
}

function replaced(v: unknown, path: Path, value: unknown): unknown {
  const [key, ...rest] = path;
  if (key === undefined) return value;
  const copy = (Array.isArray(v) ? [...v] : { ...(v as object) }) as Record<
    string | number,
    unknown
  >;
  copy[key] = replaced(copy[key], rest, value);
  return copy;
}

const allowed = (e: unknown) =>
  e instanceof EngineError ||
  e instanceof NoPlanError ||
  e instanceof LinedStartError ||
  e instanceof NoGoalRaceError ||
  e instanceof MissingUnitError;

// Why a mutated operation broke the parser, applyOperation or the document; undefined when it did not
function breakage(mutated: unknown, doc: TrainingDocument): string | undefined {
  let checked: Operation;
  try {
    checked = parsed(mutated);
  } catch (e) {
    return e instanceof InvalidOperationError ? undefined : `parse ${String(e)}`;
  }
  try {
    checkDocument(json(applyOperation(doc, checked).doc));
  } catch (e) {
    if (!allowed(e)) return String(e);
  }
  return undefined;
}

// Every non-empty list in `v`, by its path
function lists(v: unknown, path: Path = []): { path: Path; items: unknown[] }[] {
  if (Array.isArray(v)) {
    const inner = v.flatMap((x, i) => lists(x, [...path, i]));
    return v.length > 0 ? [{ path, items: v }, ...inner] : inner;
  }
  if (typeof v === 'object' && v !== null) {
    return Object.entries(v).flatMap(([k, x]) => lists(x, [...path, k]));
  }
  return [];
}

describe('parseOperation robustness', () => {
  it('lets through no changed leaf that breaks applyOperation or the document', () => {
    const failures: string[] = [];
    let tried = 0;
    for (const { op, doc } of parseFixtures) {
      for (const path of leaves(json(op))) {
        for (const value of [null, 42, 'x', [], {}]) {
          tried++;
          const broke = breakage(replaced(json(op), path, value), doc);
          if (broke !== undefined) {
            failures.push(`${op.op} ${path.join('.')} = ${JSON.stringify(value)}: ${broke}`);
          }
        }
      }
    }
    expect(failures).toEqual([]);
    expect(tried).toBeGreaterThan(1000);
  }, 120_000);

  it('lets through no repeated list item that breaks applyOperation or the document', () => {
    const failures: string[] = [];
    let tried = 0;
    for (const { op, doc } of parseFixtures) {
      for (const { path, items } of lists(json(op))) {
        items.forEach((item, i) => {
          tried++;
          const repeated = [...items.slice(0, i + 1), item, ...items.slice(i + 1)];
          const broke = breakage(replaced(json(op), path, repeated), doc);
          if (broke !== undefined)
            failures.push(`${op.op} ${path.join('.')}[${i}] twice: ${broke}`);
        });
      }
    }
    expect(failures).toEqual([]);
    expect(tried).toBeGreaterThan(20);
  });
});
