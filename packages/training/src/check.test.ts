import type { ActivityRecord, IsoDate, RunRecord } from '@plansays/engine';
import { applyOperation } from './apply.js';
import { InvalidDocumentError, MAX_DEPTH, checkDocument, checkTracks } from './check.js';
import { emptyDocument } from './document.js';
import type { TrainingDocument } from './document.js';
import { makeOperation } from './operation.js';
import type { OperationBody } from './operation.js';
import { leaves, replaced } from './mutate.test-helpers.js';
import { fixturePlans } from './plans.test-helpers.js';

const TODAY: IsoDate = '2027-01-26';
const RACE_DATE = '2027-01-24';

const apply = (doc: TrainingDocument, body: OperationBody, today: IsoDate): TrainingDocument =>
  applyOperation(doc, makeOperation(body, { today, at: `${today}T08:00:00.000Z` }, [])).doc;

const runOf = (id: string, end: string): RunRecord => ({
  id,
  source: { bundleId: 'com.apple.health' },
  start: `${end.slice(0, 10)}T06:30:00.000Z`,
  end,
  date: end.slice(0, 10),
  location: 'outdoor',
  distanceM: 1200,
  movingS: 400,
  elapsedS: 420,
  track: [
    { t: 0, d: 0, hr: 120 },
    { t: 200, d: 600, hr: 140 },
    { t: 400, d: 1200 },
  ],
});

const hikeOf = (id: string, end: string): ActivityRecord => ({
  id,
  source: { bundleId: 'com.apple.health' },
  start: `${end.slice(0, 10)}T09:00:00.000Z`,
  end,
  date: end.slice(0, 10),
  type: 'hike',
  durationS: 3600,
});

// A race plan with an undo entry, runs with tracks, activities and an HR setting, advanced past
// the race so the race plan is archived with its result and the recovery is current
const bodies: [OperationBody, IsoDate][] = [
  [
    {
      op: 'startPlan',
      args: { request: fixturePlans.benchmark.request, id: 'p1', unit: 'km' },
    },
    '2026-11-20',
  ],
  [
    {
      op: 'setGoalTime',
      args: { goalTimeS: 3000 },
      entry: { id: 'e1', note: { kind: 'goalTime', timeS: 3000 } },
    },
    '2026-12-09',
  ],
  [
    {
      op: 'recordRuns',
      args: {
        records: [runOf('r1', '2026-12-01T07:00:00.000Z'), runOf('r2', '2026-12-08T07:00:00.000Z')],
      },
    },
    '2026-12-09',
  ],
  [
    {
      op: 'recordActivities',
      args: {
        records: [
          hikeOf('a1', '2026-12-05T11:00:00.000Z'),
          hikeOf('a2', '2026-12-06T11:00:00.000Z'),
        ],
      },
    },
    '2026-12-09',
  ],
  [{ op: 'setHr', args: { setting: { birthDate: '1990-05-01', restHr: 50 } } }, '2026-12-09'],
  [{ op: 'advance', args: {} }, '2027-01-25'],
  [
    { op: 'setRaceResult', args: { result: { distanceM: 10000, timeS: 3000, date: RACE_DATE } } },
    '2027-01-25',
  ],
];
const doc = bodies.reduce((d, [body, today]) => apply(d, body, today), emptyDocument);

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const copy = (): Json => JSON.parse(JSON.stringify(doc)) as Json;

const easeOff: OperationBody = {
  op: 'easeOff',
  args: { window: { start: TODAY, days: 3 } },
  entry: { id: 'e2', note: { kind: 'easeOff', start: TODAY, days: 3 } },
};

const rejects = (v: unknown, path?: string) => {
  expect(() => checkDocument(v)).toThrow(InvalidDocumentError);
  if (path !== undefined) expect(() => checkDocument(v)).toThrow(path);
};

describe('checkDocument', () => {
  it('the test document covers what it is meant to', () => {
    expect(doc.chain?.current.plan.request.kind).toBe('recovery');
    expect(doc.chain?.raceResult).toBeDefined();
    expect(doc.chain?.raceId).toBe('p1');
    expect(doc.chain?.next).toBeDefined();
    expect(doc.pastPlans).toHaveLength(1);
    expect(doc.pastPlans[0]?.history).toHaveLength(1);
    expect(doc.pastPlans[0]?.raceResult).toBeDefined();
    expect(doc.runs.map((r) => r.hasTrack)).toEqual([true, true]);
    expect(doc.activities).toHaveLength(2);
  });

  it('passes a document made by operations, read back equal from JSON', () => {
    const parsed: unknown = JSON.parse(JSON.stringify(doc));
    expect(checkDocument(parsed)).toEqual(doc);
  });

  it('passes a document whose plans an older engine made', () => {
    const text = JSON.stringify(doc).replace(/"engineVersion":"[^"]*"/g, '"engineVersion":"0.1.0"');
    const old = JSON.parse(text) as Json;
    expect(old.chain.current.plan.engineVersion).toBe('0.1.0');
    expect(old.pastPlans[0].plan.engineVersion).toBe('0.1.0');
    expect(checkDocument(old)).toEqual(old);
  });

  it('keeps a reason no plan could be made, and reads one it does not know as general', () => {
    const d = copy();
    const known = { code: 'plan-too-short', params: { minWeeks: 4, availableWeeks: 1 } };
    d.chain.nextError = known;
    d.chain.extendError = { code: 'too-windy' };
    expect(checkDocument(d).chain).toMatchObject({
      nextError: known,
      extendError: { code: 'general' },
    });
    d.chain.nextError = 'leaves no week';
    expect(checkDocument(d).chain?.nextError).toEqual({ code: 'general' });
  });

  it('gives a typed tune-up name back as it is', () => {
    const d = copy();
    const note = { kind: 'tuneUp', date: '2027-01-02', distanceM: 5000, name: '<b>x</b>' };
    d.pastPlans[0].history[0].note = note;
    expect(checkDocument(d).pastPlans[0]?.history[0]?.note).toEqual(note);
  });

  it.each([
    undefined,
    'Moved a run',
    { kind: 'magic' },
    { kind: 'easeBackIn', label: 'Eased' },
    { kind: 'goalTime', timeS: NaN },
    { kind: 'tuneUp', date: '2027-01-02', distanceM: 5000, name: 'x'.repeat(10_000) },
  ])('refuses the change note %j in the history and the fitness log', (note) => {
    const history = copy();
    history.pastPlans[0].history[0].note = note;
    rejects(history, 'pastPlans[0].history[0]');
    const fitness = copy();
    const at = fitness.fitness.length;
    fitness.fitness.push({
      ...fitness.fitness[at - 1],
      cause: { kind: 'change', note, changeId: 'x1' },
    });
    rejects(fitness, `fitness[${at}].cause.note`);
  });

  it('passes start times by planned id, and a document without them', () => {
    const startTimes = { '2026-12-14-run-1': '18:00', '2027-01-24-race-1': '09:30' };
    expect(checkDocument({ ...copy(), startTimes })).toEqual({ ...doc, startTimes });
    expect(checkDocument(copy())).not.toHaveProperty('startTimes');
    expect(checkDocument({ ...copy(), startTimes: {} })).not.toHaveProperty('startTimes');
  });

  it.each([
    [['18:00']],
    [null],
    ['18:00'],
    [{ 'no-such-id': '18:00' }],
    [{ '2026-13-14-run-1': '18:00' }],
    [{ '2026-12-14-swim-1': '18:00' }],
    [{ '2026-12-14-run-1x': '18:00' }],
    [{ '2026-12-14-run-1': '24:00' }],
    [{ '2026-12-14-run-1': 1800 }],
  ])('refuses the start times %j', (startTimes) => {
    rejects({ ...copy(), startTimes }, 'startTimes');
  });

  it('passes the empty document', () => {
    expect(checkDocument(emptyDocument)).toEqual(emptyDocument);
  });

  it('passes a document with a plan that has an undo entry and a lined-up plan', () => {
    const lined = apply(
      apply(
        emptyDocument,
        {
          op: 'startPlan',
          args: { request: fixturePlans.baseOpenEnded.request, id: 'b1', unit: 'mi' },
        },
        '2026-11-20',
      ),
      { op: 'lineUp', args: { request: fixturePlans.half205Hilly.request } },
      '2026-11-20',
    );
    expect(lined.chain?.lined).toBeDefined();
    expect(checkDocument(JSON.parse(JSON.stringify(lined)))).toEqual(lined);
  });

  it('drops unknown top-level fields', () => {
    const result = checkDocument({ ...copy(), extra: 1 });
    expect(result).toEqual(doc);
    expect(result).not.toHaveProperty('extra');
  });

  it('rejects nesting deeper than MAX_DEPTH, before reading it', () => {
    const nested = (n: number): unknown => (n === 0 ? 'x' : [nested(n - 1)]);
    let deep: unknown = [];
    for (let i = 0; i < 3000; i++) deep = [deep];
    const d = copy();
    d.chain.current.plan.warnings = [deep];
    expect(() => checkDocument(d)).toThrow(InvalidDocumentError);
    expect(() => checkDocument(d)).toThrow(`document: is nested deeper than ${MAX_DEPTH}`);
    // The document itself is one level
    expect(checkDocument({ ...copy(), extra: nested(MAX_DEPTH - 1) })).toEqual(doc);
    expect(() => checkDocument({ ...copy(), extra: nested(MAX_DEPTH) })).toThrow(
      InvalidDocumentError,
    );
  });

  it('rejects what is not an object', () => {
    for (const v of [null, [], 'doc', 1, undefined]) rejects(v);
  });

  it('rejects a document missing a list or with a list of the wrong type', () => {
    for (const key of ['pastPlans', 'fitness', 'runs', 'activities']) {
      rejects({ ...copy(), [key]: undefined }, key);
      rejects({ ...copy(), [key]: {} }, key);
    }
  });

  it('rejects a plan without a unit, and a unit that is not one', () => {
    const d = copy();
    delete d.unit;
    rejects(d, 'unit');
    rejects({ ...copy(), unit: 'yd' }, 'unit');
  });

  it('rejects runs that are not newest end first', () => {
    const d = copy();
    d.runs.reverse();
    rejects(d, 'runs[1]');
  });

  it('rejects activities that are not newest first', () => {
    const d = copy();
    d.activities.reverse();
    rejects(d, 'activities[1]');
  });

  it('rejects a fitness log that is not oldest first', () => {
    const d = copy();
    d.fitness = [{ ...d.fitness[0], date: '2027-03-01' }, d.fitness[0]];
    rejects(d, 'fitness[1].date');
  });

  it('rejects past plans that are not newest archivedAt first', () => {
    const d = copy();
    const older = { ...d.pastPlans[0], id: 'p0', archivedAt: '2026-10-01T08:00:00.000Z' };
    d.pastPlans.unshift(older);
    rejects(d, 'pastPlans[1]');
  });

  it('rejects a history entry whose plan fails the plan checks', () => {
    const d = copy();
    d.pastPlans[0].history[0].before.weeks.pop();
    rejects(d, 'pastPlans[0]');
    const own = apply(doc, easeOff, TODAY);
    const c = JSON.parse(JSON.stringify(own)) as Json;
    expect(c.chain.current.history).toHaveLength(1);
    c.chain.current.history[0].before.weeks.pop();
    rejects(c, 'chain.current.history[0]');
  });

  it('rejects more undo entries than are kept', () => {
    const d = JSON.parse(JSON.stringify(apply(doc, easeOff, TODAY))) as Json;
    const entry = d.chain.current.history[0];
    d.chain.current.history = Array.from({ length: 21 }, (_, i) => ({ ...entry, id: `h${i}` }));
    rejects(d, 'chain.current.history');
  });

  it('rejects a current plan that fails the plan checks', () => {
    const d = copy();
    d.chain.current.plan.weeks.pop();
    rejects(d, 'chain.current.plan');
  });

  it('rejects a follower that cannot follow the current plan', () => {
    const d = copy();
    d.chain.next.plan = JSON.parse(JSON.stringify(fixturePlans.benchmark));
    rejects(d, 'chain.next');
    const same = copy();
    same.chain.next.id = same.chain.currentId;
    rejects(same, 'chain.next.id');
  });

  it('rejects a lined-up request that is not valid', () => {
    const d = copy();
    d.chain.lined = { kind: 'race' };
    rejects(d, 'chain.lined');
  });

  it('rejects a race result or race id the current plan cannot hold', () => {
    const base = apply(
      emptyDocument,
      {
        op: 'startPlan',
        args: { request: fixturePlans.baseOpenEnded.request, id: 'b1', unit: 'km' },
      },
      '2026-11-20',
    );
    const d = JSON.parse(JSON.stringify(base)) as Json;
    rejects({ ...d, chain: { ...d.chain, raceResult: doc.chain?.raceResult } }, 'chain.raceResult');
    rejects({ ...d, chain: { ...d.chain, raceId: 'p1' } }, 'chain.raceId');
    rejects({ ...d, chain: { ...d.chain, fallback: 'yes' } }, 'chain');
  });

  it('rejects a fallback flag on a plan that is not an open-ended base', () => {
    const d = copy();
    d.chain.fallback = true;
    rejects(d, 'chain.fallback');
  });

  it('rejects an archived race result on a plan that is not a race', () => {
    const d = copy();
    d.pastPlans[0].plan = JSON.parse(JSON.stringify(doc.chain?.current.plan));
    d.pastPlans[0].history = [];
    rejects(d, 'pastPlans[0].raceResult');
  });

  it('rejects an HR setting that fails its check', () => {
    rejects({ ...copy(), hr: { maxHr: 10 } }, 'hr.maxHr');
    rejects({ ...copy(), hr: { birthDate: '1990-02-30' } }, 'hr.birthDate');
  });

  it('takes a birth date whatever age it gives on the day the document is read', () => {
    // 100 when it was set in 2026, 101 now: the document stays readable
    const hr = { birthDate: '1925-06-01', restHr: 50 };
    expect(checkDocument({ ...copy(), hr }).hr).toEqual(hr);
  });

  it('rejects a run summary that fails its check, naming where', () => {
    const d = copy();
    d.runs[1].distanceM = -1;
    rejects(d, 'runs[1].distanceM');
  });

  it('rejects an activity that fails its check, naming where', () => {
    const d = copy();
    d.activities[0].type = 'teleport';
    rejects(d, 'activities[0].type');
  });

  it('rejects an archived undo entry with a dismissal the reader would drop', () => {
    const d = copy();
    d.pastPlans[0].history[0].before.paceDismissed = { sessionId: 7 };
    rejects(d, 'pastPlans[0].history[0].before.paceDismissed');
  });

  it('rejects repeated ids', () => {
    const runs = copy();
    runs.runs[1].id = runs.runs[0].id;
    rejects(runs, 'runs[1].id');
    const activities = copy();
    activities.activities[1].id = activities.activities[0].id;
    rejects(activities, 'activities[1].id');
    const past = copy();
    past.pastPlans.push({ ...past.pastPlans[0], archivedAt: '2026-10-01T08:00:00.000Z' });
    rejects(past, 'pastPlans[1].id');
    const archivedHistory = copy();
    const entry = archivedHistory.pastPlans[0].history[0];
    archivedHistory.pastPlans[0].history.push(entry);
    rejects(archivedHistory, 'pastPlans[0].history[1].id');
    const own = JSON.parse(JSON.stringify(apply(doc, easeOff, TODAY))) as Json;
    own.chain.current.history.push(own.chain.current.history[0]);
    rejects(own, 'chain.current.history[1].id');
  });

  it('rejects a log entry the reader would drop', () => {
    const d = copy();
    const plan = d.chain.current.plan;
    plan.log = [...(plan.log ?? []), { sessionId: 'no-such-session', date: TODAY }];
    rejects(d, 'chain.current.plan.log');
    const archived = copy();
    archived.pastPlans[0].plan.log = [{ sessionId: 'no-such-session', date: TODAY }];
    rejects(archived, 'pastPlans[0].plan.log');
    const next = copy();
    next.chain.next.plan.log = [{ sessionId: 'no-such-session', date: TODAY }];
    rejects(next, 'chain.next.plan.log');
  });

  it('rejects a dismissal the reader would drop', () => {
    const d = copy();
    d.chain.current.plan.paceDismissed = { sessionId: 7 };
    rejects(d, 'chain.current.plan.paceDismissed');
  });
});

describe('checkTracks', () => {
  const ids = new Set(['r1', 'r2']);
  const track = runOf('r1', '2026-12-01T07:00:00.000Z').track;

  it('reads a track per run', () => {
    const read = checkTracks(JSON.parse(JSON.stringify({ r1: track, r2: [] })), ids);
    expect([...read.entries()]).toEqual([
      ['r1', track],
      ['r2', []],
    ]);
  });

  it('rejects what is not an object of tracks', () => {
    for (const v of [null, [], 'tracks', [track]]) {
      expect(() => checkTracks(v, ids)).toThrow(InvalidDocumentError);
    }
  });

  it('rejects a track for a run not in the document', () => {
    expect(() => checkTracks({ r3: track }, ids)).toThrow(InvalidDocumentError);
    expect(() => checkTracks(JSON.parse('{"__proto__": []}'), ids)).toThrow(InvalidDocumentError);
  });

  it('rejects a track that fails its check, naming where', () => {
    const bad = [track[1], track[0]];
    expect(() => checkTracks({ r1: bad }, ids)).toThrow(InvalidDocumentError);
    expect(() => checkTracks({ r1: bad }, ids)).toThrow('tracks.r1[1].t');
  });
});

// What a mutated value made the checker throw that is not InvalidDocumentError; undefined when none
function escaped(check: () => unknown): string | undefined {
  try {
    check();
  } catch (e) {
    return e instanceof InvalidDocumentError ? undefined : String(e);
  }
  return undefined;
}

describe('checker robustness', () => {
  const VALUES = [null, 42, 'x', [], {}];

  it('checkDocument throws only InvalidDocumentError for any changed leaf', () => {
    const failures: string[] = [];
    // Weeks after the second repeat the shapes of the first two, so they are skipped for time
    const paths = leaves(copy()).filter((path) =>
      path.every((key, i) => path[i - 1] !== 'weeks' || (key as number) < 2),
    );
    for (const path of paths) {
      for (const value of VALUES) {
        const broke = escaped(() => checkDocument(replaced(copy(), path, value)));
        if (broke !== undefined) {
          failures.push(`${path.join('.')} = ${JSON.stringify(value)}: ${broke}`);
        }
      }
    }
    expect(failures).toEqual([]);
    expect(paths.length).toBeGreaterThan(500);
  }, 60_000);

  it('checkTracks throws only InvalidDocumentError for any changed leaf', () => {
    const ids = new Set(['r1']);
    const tracks = { r1: runOf('r1', '2026-12-01T07:00:00.000Z').track };
    const failures: string[] = [];
    for (const path of leaves(tracks)) {
      for (const value of VALUES) {
        const broke = escaped(() => checkTracks(replaced(tracks, path, value), ids));
        if (broke !== undefined) {
          failures.push(`${path.join('.')} = ${JSON.stringify(value)}: ${broke}`);
        }
      }
    }
    expect(failures).toEqual([]);
  });
});
