import { ENGINE_VERSION, EngineError, countsForPaceCheck, watchWorkout } from '@plansays/engine';
import type { IsoDate, RunSession } from '@plansays/engine';
import { MissingUnitError, applyOperation } from './apply.js';
import { NoGoalRaceError } from './chain.js';
import { checkDocument } from './check.js';
import type { TrainingDocument } from './document.js';
import { NoPlanError } from './operation.js';
import type { Operation } from './operation.js';
import type { SentEntry } from './runImport.js';
import { InvalidOperationError, OPERATION_KINDS, needsExpect, parseOperation } from './parse.js';
import { TODAY, parseFixtures } from './parse.fixtures.test-helpers.js';
import { fixturePlans } from './plans.test-helpers.js';
import { leaves, replaced } from './mutate.test-helpers.js';
import type { Path } from './mutate.test-helpers.js';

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

  // A new kind needs a higher version: an older server then asks to be updated, where it would
  // call the kind invalid. Change both here together
  it('raises the engine version with every new kind', () => {
    expect({ version: ENGINE_VERSION, kinds: [...OPERATION_KINDS].sort() }).toEqual({
      version: '0.8.3',
      kinds: [
        'addActivity',
        'addTuneUp',
        'advance',
        'atAltitude',
        'changeDays',
        'changeStyle',
        'changeUnit',
        'clearHotDay',
        'deleteActivities',
        'deleteRuns',
        'dismissGoal',
        'dismissSuggestion',
        'easeBackIn',
        'easeForActivity',
        'easeOff',
        'goAway',
        'hotDay',
        'importRuns',
        'lineUp',
        'linkRun',
        'logSession',
        'moveSession',
        'recalibrate',
        'recordActivities',
        'recordRuns',
        'removeActivity',
        'removeLined',
        'setGoalTime',
        'setHr',
        'setRaceResult',
        'setStartTime',
        'setUnit',
        'shortenForActivity',
        'shortenSession',
        'startPlan',
        'undo',
        'unlinkRun',
      ],
    });
  });

  it('takes an operation made by an older engine', () => {
    const op = { ...fixture('advance'), engineVersion: '0.1.0' };
    expect(parsed(op)).toEqual(op);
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
      entry: { ...(op as { entry: object }).entry, label: 'n' },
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

  it('checks the undo entry: only on plan changes, with a known note', () => {
    const move = fixture('moveSession') as Extract<Operation, { op: 'moveSession' }>;
    const { note } = move.entry;
    const tuneUp = { kind: 'tuneUp', date: '2027-01-02', distanceM: 5000 };
    expect(() => parsed({ ...move, entry: { id: '', note } })).toThrow(InvalidOperationError);
    expect(() => parsed({ ...move, entry: { id: 'x'.repeat(201), note } })).toThrow(
      InvalidOperationError,
    );
    for (const [bad, path] of [
      [undefined, 'entry.note: '],
      ['Moved a run', 'entry.note: '],
      [{ kind: 'magic' }, 'entry.note.kind: '],
      [{ ...note, label: 'Moved' }, 'entry.note.label: '],
      [{ ...tuneUp, distanceM: NaN }, 'entry.note.distanceM: '],
      [{ ...tuneUp, name: 'x'.repeat(10_000) }, 'entry.note.name: '],
    ] as const) {
      const op = { ...move, entry: { id: 'e1', note: bad } };
      expect(() => parsed(op)).toThrow(InvalidOperationError);
      expect(() => parsed(op)).toThrow(path);
    }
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

  it('reads the marker of a run attached to a hand-made log', () => {
    const op = fixture('logSession') as Extract<Operation, { op: 'logSession' }>;
    const withMarker = (runAttached: unknown) => ({
      ...op,
      args: { entry: { ...op.args.entry, runAttached } },
    });
    expect(parsed(withMarker(true))).toEqual(withMarker(true));
    expect(() => parsed(withMarker(false))).toThrow(/args\.entry\.runAttached/);
  });

  it('reads why a run was skipped', () => {
    const op = fixture('logSession') as Extract<Operation, { op: 'logSession' }>;
    const { sessionId, date } = op.args.entry;
    const skipped = (skipReason: unknown) => ({
      ...op,
      args: { entry: { sessionId, date, status: 'skipped', skipReason } },
    });
    expect(parsed(skipped('ill'))).toEqual(skipped('ill'));
    expect(() => parsed(skipped('bored'))).toThrow(/args\.entry\.skipReason/);
  });

  it('refuses a log with an effort out of range, storing nothing', () => {
    const op = fixture('logSession') as Extract<Operation, { op: 'logSession' }>;
    const { doc } = parseFixtures.find((f) => f.op.op === 'logSession') as {
      doc: TrainingDocument;
    };
    const bad = { ...op, args: { entry: { ...op.args.entry, effort: 99 } } };
    expect(() => applyOperation(doc, parsed(json(bad)))).toThrow(EngineError);
  });

  it('refuses a sent workout with a block repeated a billion times', () => {
    const { op } = parseFixtures.find((f) => f.op.op === 'importRuns') as {
      op: Extract<Operation, { op: 'importRuns' }>;
    };
    const sentEntry = (op.args.sent as Record<string, SentEntry>)['plan-w1'] as SentEntry;
    const blocks = [{ repeat: 1e9, steps: [] }];
    const sent = { 'plan-w1': { ...sentEntry, workout: { ...sentEntry.workout, blocks } } };
    expect(() => parsed(json({ ...op, args: { ...op.args, sent } }))).toThrow(
      /args\.sent\.plan-w1\.workout\.blocks\[0\]\.repeat/,
    );
  });

  it.each([undefined, 'tempo-9000', 'Easy run'])('refuses a sent workout named %s', (nameId) => {
    const { op } = parseFixtures.find((f) => f.op.op === 'importRuns') as {
      op: Extract<Operation, { op: 'importRuns' }>;
    };
    const sentEntry = (op.args.sent as Record<string, SentEntry>)['plan-w1'] as SentEntry;
    const sent = { 'plan-w1': { ...sentEntry, workout: { ...sentEntry.workout, nameId } } };
    expect(() => parsed(json({ ...op, args: { ...op.args, sent } }))).toThrow(
      /args\.sent\.plan-w1\.workout\.nameId/,
    );
  });

  const sentWorkoutOp = (change: (w: SentEntry['workout']) => unknown) => {
    const { op } = parseFixtures.find((f) => f.op.op === 'importRuns') as {
      op: Extract<Operation, { op: 'importRuns' }>;
    };
    const sentEntry = (op.args.sent as Record<string, SentEntry>)['plan-w1'] as SentEntry;
    const sent = { 'plan-w1': { ...sentEntry, workout: change(sentEntry.workout) } };
    return { ...op, args: { ...op.args, sent } };
  };

  it.each([
    ['outdoor', 'km'],
    ['treadmill', 'km'],
    ['treadmill', 'mi'],
  ] as const)('keeps a sent %s workout in %s exactly, speeds included', (mode, unit) => {
    const session = fixturePlans.benchmark.weeks
      .flatMap((w) => w.sessions)
      .find((s): s is RunSession => s.kind === 'run' && countsForPaceCheck(s)) as RunSession;
    const workout = watchWorkout(session, mode, unit);
    expect(JSON.stringify(workout).includes('kph')).toBe(mode === 'treadmill');
    const op = parsed(json(sentWorkoutOp(() => workout)));
    if (op.op !== 'importRuns' || op.args.sent === 'unreadable') throw new Error('not an import');
    expect(op.args.sent['plan-w1']?.workout).toStrictEqual(workout);
  });

  it.each([
    ['no label', undefined],
    ['an unknown step', { step: 'sprint' }],
    ['a speed without a unit', { step: 'run', kph: 11 }],
    ['two speeds', { step: 'run', kph: 11, maxKph: 12, unit: 'km' }],
    ['a speed that is not a number', { step: 'run', kph: null, unit: 'km' }],
  ])('refuses a sent step with %s', (_what, label) => {
    const op = sentWorkoutOp((w) => ({ ...w, warmup: { ...w.blocks[0]?.steps[0], label } }));
    expect(() => parsed(json(op))).toThrow(/args\.sent\.plan-w1\.workout\.warmup\.label/);
  });

  it('keeps a tune-up without a name', () => {
    const op = fixture('addTuneUp');
    const unnamed = { ...op, args: { race: { date: '2027-01-02', distanceM: 5000 } } };
    expect(parsed(json(unnamed))).toEqual(unnamed);
  });

  it('takes a start time from 00:00 to 23:59, or none to remove it', () => {
    const op = fixture('setStartTime') as Extract<Operation, { op: 'setStartTime' }>;
    const timed = (time: unknown) => ({ ...op, args: { ...op.args, time } });
    for (const time of ['00:00', '23:59']) expect(parsed(timed(time))).toEqual(timed(time));
    expect(parsed(json(timed(undefined)))).toEqual(json(timed(undefined)));
    for (const time of ['24:00', '7:00', '18:00:00', 1800, null]) {
      expect(() => parsed(timed(time)), String(time)).toThrow(InvalidOperationError);
      expect(() => parsed(timed(time)), String(time)).toThrow(/args\.time/);
    }
  });

  it('takes a start time only for the id a session is planned with', () => {
    const op = fixture('setStartTime') as Extract<Operation, { op: 'setStartTime' }>;
    const planned = (id: unknown) => ({ ...op, args: { ...op.args, plannedId: id } });
    expect(parsed(planned('2026-12-12-tuneUp-1'))).toEqual(planned('2026-12-12-tuneUp-1'));
    for (const id of ['', '__proto__', 'constructor', 'run-1', '2026-12-12-rest-1', 1, undefined]) {
      expect(() => parsed(planned(id)), String(id)).toThrow(InvalidOperationError);
      expect(() => parsed(planned(id)), String(id)).toThrow(/args\.plannedId/);
    }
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

const allowed = (e: unknown) =>
  e instanceof EngineError ||
  e instanceof NoPlanError ||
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
        for (const value of [null, 42, 'x', [], {}, -1, 0, 1.5, 1e9]) {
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
