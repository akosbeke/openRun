import {
  InvalidRequestError,
  countsForPaceCheck,
  logFor,
  logSession,
  pacedReps,
  summarize,
  watchWorkout,
} from '@openrun/engine';
import type {
  ActivityRecord,
  IsoDate,
  Plan,
  RunRecord,
  RunSession,
  SentWorkout,
  WatchWorkout,
} from '@openrun/engine';
import { applyOperation } from './apply.js';
import { rebuildNext, withNext } from './chain.js';
import { checkDocument } from './check.js';
import { emptyDocument } from './document.js';
import type { TrainingDocument } from './document.js';
import { makeOperation } from './operation.js';
import type { Operation, OperationBody } from './operation.js';
import { newChainState } from './plan.js';
import type { ChainState } from './plan.js';
import { fixturePlans, raceChain } from './plans.test-helpers.js';
import type { FoundRun, ImportInput, ImportOutcome } from './runImport.js';

const plan = fixturePlans.benchmark;
const runs = plan.weeks.flatMap((w) => w.sessions).filter((s): s is RunSession => s.kind === 'run');
const counted = runs.filter(countsForPaceCheck);
const [first, , third] = counted as [RunSession, RunSession, RunSession];

const addDays = (d: IsoDate, n: number): IsoDate => {
  const date = new Date(`${d}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + n);
  return date.toISOString().slice(0, 10);
};
const weekdayOf = (d: IsoDate) => new Date(`${d}T00:00:00Z`).getUTCDay();

const TODAY = addDays(third.date, 1);
const AT = `${TODAY}T18:00:00.000Z`;
// An easy run that is not the first day of its week, so it can move a day early
const midweek = runs.find(
  (s) => !countsForPaceCheck(s) && s.date < TODAY && weekdayOf(s.date) !== 1,
) as RunSession;

const docOf = (current: Plan, next?: Plan): TrainingDocument => {
  const chain = newChainState(current, 'p1');
  return {
    ...emptyDocument,
    chain: next ? { ...chain, next: { plan: next, lined: false, id: 'p2' } } : chain,
    unit: 'km',
  };
};
const chainOf = (doc: TrainingDocument): ChainState => {
  if (doc.chain === undefined) throw new Error('expected a plan');
  return doc.chain;
};

// Steps as the watch records them: paced reps at the planned speed, everything else at 6 km/h
function recorded(session: RunSession, workout: WatchWorkout) {
  const reps = pacedReps(session, 'km');
  let rep = 0;
  const steps = [
    ...(workout.warmup ? [workout.warmup] : []),
    ...workout.blocks.flatMap((b) => Array.from({ length: b.repeat }, () => b.steps).flat()),
    ...(workout.cooldown ? [workout.cooldown] : []),
  ];
  return steps.map((step) => {
    const mps = (step.speedAlert ? (reps[rep++]?.plannedKph ?? 0) : 6) / 3.6;
    if (step.goal.type === 'time') {
      return { durationS: step.goal.seconds, distanceM: mps * step.goal.seconds };
    }
    if (step.goal.type === 'distance') {
      return { durationS: step.goal.metres / mps, distanceM: step.goal.metres };
    }
    return { durationS: 300, distanceM: mps * 300 };
  });
}

type Found = {
  session: RunSession;
  workoutId: string;
  date?: IsoDate;
  workout?: WatchWorkout;
  native?: Partial<FoundRun>;
};

// The input the phone gathers for runs sent from `session` and found on `date`
function input(found: readonly Found[], over: Partial<ImportInput> = {}): ImportInput {
  const sent: Record<string, { plannedId: string; workout: WatchWorkout }> = {};
  const list = found.map(({ session, workoutId, date = session.date, workout, native }) => {
    const sentWorkout = workout ?? watchWorkout(session, 'outdoor', 'km');
    sent[`plan-${workoutId}`] = { plannedId: session.id, workout: sentWorkout };
    return {
      workoutId,
      planId: `plan-${workoutId}`,
      source: { bundleId: 'com.apple.health', name: 'Health' },
      start: `${date}T11:00:00.000Z`,
      end: `${date}T12:00:00.000Z`,
      indoor: false,
      distanceM: 5000,
      movingS: 1500,
      elapsedS: 1600,
      steps: recorded(session, sentWorkout),
      track: [],
      ...native,
      date,
    };
  });
  return {
    runs: list,
    unreadable: [],
    sent,
    recordOnly: false,
    fromWatch: [],
    treadmill: [],
    efforts: [],
    moveEntryId: 'm1',
    ...over,
  };
}

const make = (body: OperationBody): Operation => makeOperation(body, { today: TODAY, at: AT }, []);

function imported(
  doc: TrainingDocument,
  args: ImportInput,
): { doc: TrainingDocument; outcome: ImportOutcome } {
  const { doc: after, outcome } = applyOperation(doc, make({ op: 'importRuns', args }));
  if (outcome.kind !== 'import') throw new Error('expected an import outcome');
  return { doc: after, outcome };
}

const recordOf = (id: string, end: string): RunRecord => ({
  id,
  source: { bundleId: 'com.apple.health', app: 'Workout' },
  start: end,
  end,
  date: end.slice(0, 10),
  location: 'outdoor',
  distanceM: 5000,
  movingS: 1500,
  elapsedS: 1600,
  track: [],
});

const hike = (id: string, end: string): ActivityRecord => ({
  id,
  source: { bundleId: 'com.apple.health', app: 'Workout' },
  start: end,
  end,
  date: end.slice(0, 10),
  type: 'hike',
  durationS: 3600,
});

describe('applyOperation: importRuns', () => {
  it('logs a sent run and moves it to the day it was run, with an undo entry', () => {
    const early = addDays(midweek.date, -1);
    const doc = docOf(plan);
    const { doc: after, outcome } = imported(
      doc,
      input([{ session: midweek, workoutId: 'w1', date: early }]),
    );
    const slot = midweek.id.slice(`${midweek.date}-run-`.length);
    const movedId = `${early}-run-${slot}`;
    const { current } = chainOf(after);
    expect(outcome.moved).toEqual([{ sessionId: movedId }]);
    expect(logFor(current.plan, movedId)).toMatchObject({ date: early, status: 'done' });
    expect(current.history).toEqual([
      {
        id: 'm1',
        label: `Moved ${midweek.name} to the day you ran it`,
        appliedAt: AT,
        before: plan,
      },
    ]);
    expect(outcome.handledWorkoutIds).toEqual(['w1']);
    expect(outcome.handledPlanIds).toEqual(['plan-w1']);
    expect(outcome.state.fromWatch).toEqual([
      { plannedId: midweek.id, workoutId: 'w1', date: early, entry: logFor(current.plan, movedId) },
    ]);
  });

  it('handles every plan id the session was sent under', () => {
    const args = input([{ session: midweek, workoutId: 'w1' }]);
    const sent = args.sent === 'unreadable' ? {} : args.sent;
    const resent = { ...sent, 'plan-again': { ...(sent['plan-w1'] as SentWorkout) } };
    const { outcome } = imported(docOf(plan), { ...args, sent: resent });
    expect(outcome.handledPlanIds).toEqual(['plan-w1', 'plan-again']);
  });

  it('refuses a move whose undo entry id is already in the history', () => {
    const entry = { id: 'm1', label: 'Goal' };
    const doc = applyOperation(
      docOf(plan),
      make({ op: 'setGoalTime', args: { goalTimeS: 3000 }, entry }),
    ).doc;
    const early = addDays(midweek.date, -1);
    const args = input([{ session: midweek, workoutId: 'w1', date: early }]);
    expect(() => imported(doc, args)).toThrow(InvalidRequestError);
  });

  it('refuses a move whose undo entry id a change in the fitness log already has', () => {
    const date = addDays(TODAY, -1);
    const result = { distanceM: 5000, timeS: 1400, date, source: 'timeTrial' as const };
    const changed = applyOperation(
      docOf(plan),
      make({
        op: 'recalibrate',
        args: { result },
        entry: { id: 'm1', label: 'Update race time' },
      }),
    ).doc;
    const chain = chainOf(changed);
    // The entry has left the history, past the cap, while its fitness entry stays
    const doc = { ...changed, chain: { ...chain, current: { ...chain.current, history: [] } } };
    expect(doc.fitness.map((e) => e.cause)).toContainEqual(
      expect.objectContaining({ kind: 'change', changeId: 'm1' }),
    );
    const early = addDays(midweek.date, -1);
    const args = input([{ session: midweek, workoutId: 'w1', date: early }]);
    expect(() => imported(doc, args)).toThrow(InvalidRequestError);
  });

  it('logs a run without moving it, with no undo entry, and keeps its summary', () => {
    const { doc: after, outcome } = imported(
      docOf(plan),
      input([{ session: first, workoutId: 'w1' }]),
    );
    const { current } = chainOf(after);
    expect(outcome.moved).toEqual([]);
    expect(current.history).toEqual([]);
    expect(logFor(current.plan, first.id)).toMatchObject({ status: 'done', runId: 'w1' });
    expect(outcome.imported).toEqual([{ key: 'current', sessionId: first.id, date: first.date }]);
    expect(outcome.logged).toEqual([first.id]);
    expect(outcome.records.map((r) => r.id)).toEqual(['w1']);
    expect(after.runs).toEqual(outcome.records.map(summarize));
  });

  it('with recordOnly, records every run and logs none', () => {
    const doc = docOf(plan);
    const { doc: after, outcome } = imported(
      doc,
      input(
        [
          { session: first, workoutId: 'w1' },
          { session: midweek, workoutId: 'w2' },
        ],
        { recordOnly: true },
      ),
    );
    expect(after.chain).toBe(doc.chain);
    expect(outcome.records.map((r) => r.id)).toEqual(['w1', 'w2']);
    expect(outcome.records.every((r) => r.planned === undefined)).toBe(true);
    expect(outcome.logged).toEqual([]);
    expect(outcome.handledWorkoutIds).toEqual(['w1', 'w2']);
  });

  it("with sent: 'unreadable', waits and does not handle the run", () => {
    const doc = docOf(plan);
    const { doc: after, outcome } = imported(
      doc,
      input([{ session: first, workoutId: 'w1' }], { sent: 'unreadable' }),
    );
    expect(outcome.waiting).toBe(true);
    expect(outcome.handledWorkoutIds).toEqual([]);
    expect(outcome.records).toEqual([]);
    expect(after.chain).toBe(doc.chain);
  });

  it('a treadmill run waits in state.treadmill and in newTreadmill', () => {
    const doc = docOf(plan);
    const workout = watchWorkout(first, 'treadmill', 'km');
    const { doc: after, outcome } = imported(
      doc,
      input([{ session: first, workoutId: 'w1', workout, native: { effort: 6 } }]),
    );
    expect(after.chain).toBe(doc.chain);
    expect(outcome.state.treadmill).toEqual([
      { planId: 'p1', plannedId: first.id, date: first.date, workoutId: 'w1', effort: 6 },
    ]);
    expect(outcome.newTreadmill).toEqual([
      { key: 'current', sessionId: first.id, date: first.date },
    ]);
    expect(outcome.records[0]?.planned?.where).toBe('treadmill');
  });

  it('a Watch effort updates a log the Watch still owns', () => {
    const once = imported(docOf(plan), input([{ session: first, workoutId: 'w1' }]));
    expect(logFor(chainOf(once.doc).current.plan, first.id)).not.toHaveProperty('effort');
    const { doc: after, outcome } = imported(
      once.doc,
      input([], { ...once.outcome.state, efforts: [{ workoutId: 'w1', effort: 7 }] }),
    );
    const log = logFor(chainOf(after).current.plan, first.id);
    expect(log).toMatchObject({ effort: 7, runId: 'w1' });
    expect(outcome.logged).toEqual([first.id]);
    expect(outcome.state.fromWatch).toEqual([
      { plannedId: first.id, workoutId: 'w1', date: first.date, entry: log },
    ]);
  });

  it('leaves effort alone once the runner changed the log', () => {
    const once = imported(docOf(plan), input([{ session: first, workoutId: 'w1' }]));
    const chain = chainOf(once.doc);
    const entry = logFor(chain.current.plan, first.id);
    if (entry === undefined) throw new Error('expected a log');
    const changed = logSession(chain.current.plan, { ...entry, effort: 5 }, TODAY);
    const doc = { ...once.doc, chain: { ...chain, current: { ...chain.current, plan: changed } } };
    const { doc: after, outcome } = imported(
      doc,
      input([], { ...once.outcome.state, efforts: [{ workoutId: 'w1', effort: 8 }] }),
    );
    expect(logFor(chainOf(after).current.plan, first.id)?.effort).toBe(5);
    expect(outcome.state.fromWatch).toEqual([]);
  });

  it('rates a newly logged run alike whether the efforts fetched are a superset or not', () => {
    const doc = docOf(plan);
    const found = [{ session: first, workoutId: 'w1' }];
    const exact = imported(doc, input(found, { efforts: [{ workoutId: 'w1', effort: 7 }] }));
    const superset = imported(
      doc,
      input(found, {
        efforts: [
          { workoutId: 'w9', effort: 3 },
          { workoutId: 'w1', effort: 7 },
          { workoutId: 'w8' },
        ],
      }),
    );
    expect(logFor(chainOf(exact.doc).current.plan, first.id)?.effort).toBe(7);
    expect(superset).toEqual(exact);
  });

  it('links a hand-made log to its run without filling in the effort', () => {
    const hand = {
      sessionId: first.id,
      date: first.date,
      status: 'done' as const,
      where: 'outdoors' as const,
    };
    const doc = docOf(logSession(plan, hand, TODAY));
    const { doc: after, outcome } = imported(
      doc,
      input([{ session: first, workoutId: 'w1', native: { effort: 7 } }]),
    );
    expect(logFor(chainOf(after).current.plan, first.id)).toEqual({ ...hand, runId: 'w1' });
    expect(outcome.logged).toEqual([]);
    expect(outcome.state.fromWatch).toEqual([]);
  });

  it("logs a run on the follower's first day in the follower, kept as the import left it", () => {
    const { race, recovery } = raceChain();
    const followerFirst = recovery.weeks
      .flatMap((w) => w.sessions)
      .find((s): s is RunSession => s.kind === 'run') as RunSession;
    const doc = docOf(race, recovery);
    const op = make({
      op: 'importRuns',
      args: input([{ session: followerFirst, workoutId: 'w1' }]),
    });
    const { doc: after, outcome } = applyOperation(doc, { ...op, today: followerFirst.date });
    if (outcome.kind !== 'import') throw new Error('expected an import outcome');
    const chain = chainOf(after);
    expect(chain.current.plan).toBe(race);
    expect(outcome.followerChanged).toBe(true);
    expect(outcome.imported).toEqual([
      { key: 'next', sessionId: followerFirst.id, date: followerFirst.date },
    ]);
    expect(logFor(chain.next?.plan as Plan, followerFirst.id)).toMatchObject({ runId: 'w1' });
  });

  it('treats runs in the document as stored', () => {
    const doc = {
      ...docOf(plan),
      runs: [summarize(recordOf('w1', `${first.date}T12:00:00.000Z`))],
    };
    const { outcome } = imported(
      doc,
      input([{ session: first, workoutId: 'w1' }], { recordOnly: true }),
    );
    expect(outcome.handledWorkoutIds).toEqual(['w1']);
    expect(outcome.records).toEqual([]);
  });

  it('carries the warnings of a run kept without its steps', () => {
    const { outcome } = imported(
      docOf(plan),
      input([
        { session: first, workoutId: 'w1', native: { steps: [{ durationS: -1, distanceM: 0 }] } },
      ]),
    );
    expect(outcome.warnings).toEqual([
      expect.stringContaining('Skipping the run w1'),
      expect.stringContaining('Keeping the run w1 without its steps'),
    ]);
  });
});

describe('applyOperation: runs and activities', () => {
  it('keeps the last record of a run sent twice in one request', () => {
    const one = recordOf('r1', '2026-12-08T07:30:00.000Z');
    const two = { ...one, distanceM: 6000 };
    const after = applyOperation(
      docOf(plan),
      make({ op: 'recordRuns', args: { records: [one, two] } }),
    ).doc;
    expect(after.runs.map((r) => [r.id, r.distanceM])).toEqual([['r1', 6000]]);
    expect(() => checkDocument(after)).not.toThrow();
  });

  it.each([
    [
      'twice in the found runs',
      (r: ImportInput['runs'][number]) => ({ runs: [r, r], unreadable: [] }),
    ],
    [
      'twice in the unreadable runs',
      (r: ImportInput['runs'][number]) => ({ runs: [], unreadable: [r, r] }),
    ],
    [
      'in the found and the unreadable runs',
      (r: ImportInput['runs'][number]) => ({ runs: [r], unreadable: [r] }),
    ],
  ])('imports a run %s as one run', (_name, lists) => {
    const [found] = input([{ session: first, workoutId: 'w1' }]).runs;
    if (found === undefined) throw new Error('expected a run');
    const args = input([], { recordOnly: true, ...lists(found) });
    const { doc: after } = imported(docOf(plan), args);
    expect(after.runs.map((r) => r.id)).toEqual(['w1']);
    expect(() => checkDocument(after)).not.toThrow();
  });

  it('records runs as summaries, newest end first, replacing equal ids', () => {
    const doc = {
      ...emptyDocument,
      runs: [
        summarize(recordOf('a', '2026-12-03T10:00:00.000Z')),
        summarize(recordOf('b', '2026-12-01T10:00:00.000Z')),
      ],
    };
    const newer = { ...recordOf('b', '2026-12-05T10:00:00.000Z'), distanceM: 8000 };
    const after = applyOperation(
      doc,
      make({
        op: 'recordRuns',
        args: { records: [recordOf('c', '2026-12-02T10:00:00.000Z'), newer] },
      }),
    );
    expect(after.outcome).toEqual({ kind: 'none' });
    expect(after.doc.runs.map((r) => [r.id, r.distanceM])).toEqual([
      ['b', 8000],
      ['a', 5000],
      ['c', 5000],
    ]);
  });

  it('deleteRuns unlinks the runs in both plans and drops their summaries', () => {
    const { race, recovery } = raceChain();
    const raceRun = race.weeks.flatMap((w) => w.sessions).find((s) => s.kind === 'run');
    const recoveryRun = recovery.weeks.flatMap((w) => w.sessions).find((s) => s.kind === 'run');
    if (raceRun === undefined || recoveryRun === undefined) throw new Error('expected runs');
    const done = (sessionId: string, date: IsoDate, runId: string) => ({
      sessionId,
      date,
      status: 'done' as const,
      where: 'outdoors' as const,
      runId,
    });
    const built = rebuildNext(newChainState(race, 'p1'), 'km');
    const next = built.next?.plan as Plan;
    const chain = withNext(
      {
        ...built,
        current: {
          ...built.current,
          plan: logSession(race, done(raceRun.id, raceRun.date, 'w1'), raceRun.date),
        },
      },
      logSession(next, done(recoveryRun.id, recoveryRun.date, 'w2'), recoveryRun.date),
    );
    const doc: TrainingDocument = {
      ...emptyDocument,
      chain,
      unit: 'km',
      runs: ['w3', 'w2', 'w1'].map((id) => summarize(recordOf(id, '2026-12-01T10:00:00.000Z'))),
    };
    const { doc: after } = applyOperation(
      doc,
      make({ op: 'deleteRuns', args: { ids: ['w1', 'w2', 'w9'] } }),
    );
    const afterChain = chainOf(after);
    expect(logFor(afterChain.current.plan, raceRun.id)).toEqual({
      sessionId: raceRun.id,
      date: raceRun.date,
      status: 'done',
      where: 'outdoors',
    });
    expect(logFor(afterChain.next?.plan as Plan, recoveryRun.id)).not.toHaveProperty('runId');
    expect(after.runs.map((r) => r.id)).toEqual(['w3']);
  });

  it('deleteRuns of runs the document does not hold changes nothing', () => {
    const doc = docOf(plan);
    expect(applyOperation(doc, make({ op: 'deleteRuns', args: { ids: ['w9'] } })).doc).toBe(doc);
  });

  it('deleteRuns without a plan drops the summaries', () => {
    const doc = { ...emptyDocument, runs: [summarize(recordOf('w1', AT))] };
    const { doc: after } = applyOperation(doc, make({ op: 'deleteRuns', args: { ids: ['w1'] } }));
    expect(after).toEqual(emptyDocument);
  });

  it('records activities merged by id, newest first, and deletes them by id', () => {
    const doc = { ...emptyDocument, activities: [hike('a', '2026-12-03T10:00:00.000Z')] };
    const added = applyOperation(
      doc,
      make({
        op: 'recordActivities',
        args: {
          records: [hike('b', '2026-12-04T10:00:00.000Z'), hike('a', '2026-12-01T10:00:00.000Z')],
        },
      }),
    ).doc;
    expect(added.activities.map((a) => [a.id, a.end])).toEqual([
      ['b', '2026-12-04T10:00:00.000Z'],
      ['a', '2026-12-01T10:00:00.000Z'],
    ]);
    const removed = applyOperation(
      added,
      make({ op: 'deleteActivities', args: { ids: ['b', 'x'] } }),
    ).doc;
    expect(removed.activities.map((a) => a.id)).toEqual(['a']);
  });

  const withRun = {
    ...docOf(
      logSession(
        plan,
        { sessionId: first.id, date: first.date, status: 'done', where: 'outdoors', runId: 'w1' },
        TODAY,
      ),
    ),
    runs: [summarize(recordOf('w1', AT))],
    activities: [hike('a', AT)],
  };
  const kinds: [string, TrainingDocument, OperationBody][] = [
    ['recordRuns', withRun, { op: 'recordRuns', args: { records: [recordOf('w2', AT)] } }],
    ['deleteRuns', withRun, { op: 'deleteRuns', args: { ids: ['w1'] } }],
    ['recordActivities', withRun, { op: 'recordActivities', args: { records: [hike('b', AT)] } }],
    ['deleteActivities', withRun, { op: 'deleteActivities', args: { ids: ['a'] } }],
    [
      'importRuns',
      docOf(plan),
      {
        op: 'importRuns',
        args: input([{ session: midweek, workoutId: 'w1', date: addDays(midweek.date, -1) }]),
      },
    ],
  ];

  it.each(kinds)('gives the same document twice for %s', (_name, start, body) => {
    const op = make(body);
    const once = applyOperation(start, op);
    expect(once.doc).not.toEqual(start);
    expect(once).toEqual(applyOperation(start, op));
    expect(applyOperation(start, JSON.parse(JSON.stringify(op)))).toEqual(once);
  });
});
