import {
  ENGINE_VERSION,
  InvalidRequestError,
  addActivity,
  addTuneUp,
  atAltitude,
  chainEnd,
  changeDays,
  changeStyle,
  changeUnit,
  clearHotDay,
  easeBackIn,
  easeForActivity,
  easeOff,
  goAway,
  moveSession,
  recalibrate,
  removeActivity,
  setGoalTime,
  shortenForActivity,
  shortenSession,
  followOn,
  generatePlan,
  countsForPaceCheck,
  hotDay,
  logSession,
  missedSuggestion,
  pacedReps,
  paceCheck,
  plannedSnapshot,
  shortenLimits,
  skipSuggestion,
} from '@plansays/engine';
import type {
  ActivitySuggestion,
  IsoDate,
  Plan,
  PlanRequest,
  Proposal,
  RunSession,
  RunSummary,
  Session,
} from '@plansays/engine';
import { applyOperation } from './apply.js';
import { emptyDocument } from './document.js';
import type { TrainingDocument } from './document.js';
import { NoPlanError, makeOperation, proposalOf } from './operation.js';
import type { Operation, OperationBody, PlanChangeBody } from './operation.js';
import { fitnessAfter } from './fitness.js';
import { changeNote } from './note.js';
import { newChainState } from './plan.js';
import { fixturePlans } from './plans.test-helpers.js';

// Week 3 of the benchmark plan runs Mon 7 Dec to Sun 13 Dec 2026
const TODAY: IsoDate = '2026-12-09';
type RaceRequest = Extract<PlanRequest, { kind: 'race' }>;
const AT = '2026-12-09T10:00:00.000Z';
const plan = fixturePlans.benchmark;

const docOf = (p: Plan): TrainingDocument => ({
  ...emptyDocument,
  chain: newChainState(p, 'c1'),
  unit: 'km',
  fitness: fitnessAfter([], p, { kind: 'plan', planKind: p.request.kind }, TODAY),
});
const doc = docOf(plan);

const make = (body: OperationBody, waiting: readonly string[] = []): Operation =>
  makeOperation(body, { today: TODAY, at: AT }, waiting);
const change = (body: PlanChangeBody, p = plan): Operation =>
  make({ ...body, entry: { id: 'e1', note: changeNote(body, p, 'km') } });

const sessions = (p: Plan): Session[] => p.weeks.flatMap((w) => w.sessions);
const run = sessions(plan).find(
  (s): s is RunSession => s.kind === 'run' && s.date > '2026-12-14',
) as RunSession;
const freeDayFor = (s: Session): IsoDate => {
  const week = plan.weeks.find((w) => w.sessions.includes(s));
  if (!week) throw new Error('no week');
  const taken = new Set(week.sessions.map((x) => x.date));
  const day = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(`${week.startDate}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + i);
    return d.toISOString().slice(0, 10);
  }).find((d) => !taken.has(d) && d > TODAY);
  if (!day) throw new Error('no free day');
  return day;
};
const toDate = freeDayFor(run);
const limits = shortenLimits(plan, run.id, TODAY);
if (!limits) throw new Error('run cannot be shortened');
const seconds = Math.round((limits.minS + limits.currentS) / 2);
const activity = { date: '2026-12-12', type: 'hike' as const, minutes: 90 };
const withActivity = addActivity(plan, activity, TODAY).proposed;
const activityId = sessions(withActivity).find((s) => s.kind === 'activity')?.id as string;
const hot = hotDay(plan, { date: run.date, celsius: 30 }, TODAY).proposed;
const raceResult = {
  distanceM: 5000,
  timeS: 1500,
  date: '2026-12-05',
  source: 'timeTrial' as const,
};
const suggestion: ActivitySuggestion = {
  activityId: 'activity-1',
  sessionId: run.id,
  run: 'long',
  ratio: 1.2,
  comparison: 'harder',
  when: 'yesterday',
  runDay: 'today',
  canShorten: true,
  canEase: true,
};
const days = {
  availableDays: ['mon', 'wed', 'fri', 'sat'] as const,
  longRunDay: 'sat' as const,
  runsPerWeek: 4,
};
const style = { volume: 'steady', difficulty: 'balanced' } as const;

const changes: [string, PlanChangeBody, TrainingDocument?][] = [
  ['moveSession', { op: 'moveSession', args: { sessionId: run.id, toDate } }],
  ['shortenSession', { op: 'shortenSession', args: { sessionId: run.id, target: { seconds } } }],
  ['easeOff', { op: 'easeOff', args: { window: { start: TODAY, days: 3 } } }],
  [
    'goAway',
    { op: 'goAway', args: { trip: { start: '2026-12-21', end: '2026-12-23', running: 'easy' } } },
  ],
  ['changeDays', { op: 'changeDays', args: { change: { from: '2026-12-14', days } } }],
  ['changeStyle', { op: 'changeStyle', args: { change: { from: '2026-12-14', style } } }],
  [
    'addTuneUp',
    { op: 'addTuneUp', args: { race: { date: '2027-01-02', distanceM: 5000, name: 'Parkrun' } } },
  ],
  ['setGoalTime', { op: 'setGoalTime', args: { goalTimeS: 3000 } }],
  ['easeBackIn', { op: 'easeBackIn', args: {} }],
  ['addActivity', { op: 'addActivity', args: { activity } }],
  [
    'removeActivity',
    { op: 'removeActivity', args: { sessionId: activityId } },
    docOf(withActivity),
  ],
  ['hotDay', { op: 'hotDay', args: { day: { date: run.date, celsius: 30 } } }],
  ['clearHotDay', { op: 'clearHotDay', args: { date: run.date } }, docOf(hot)],
  [
    'atAltitude',
    {
      op: 'atAltitude',
      args: { stay: { window: { start: '2026-12-21', days: 5 }, metres: 2000 } },
    },
  ],
  ['recalibrate', { op: 'recalibrate', args: { result: raceResult } }],
  ['shortenForActivity', { op: 'shortenForActivity', args: { suggestion } }],
  ['easeForActivity', { op: 'easeForActivity', args: { suggestion } }],
  [
    'changeUnit',
    { op: 'changeUnit', args: { from: '2026-12-14', unit: 'mi' } },
    applyOperation(doc, make({ op: 'setUnit', args: { unit: 'mi' } })).doc,
  ],
];

const runs = sessions(plan).filter((s): s is RunSession => s.kind === 'run');
const paced = runs.filter(countsForPaceCheck).slice(0, 3);
const paceDay = paced.at(-1)?.date as IsoDate;
const fast = paced.reduce(
  (p, s, i) =>
    logSession(
      p,
      {
        sessionId: s.id,
        date: s.date,
        status: 'done',
        where: 'treadmill',
        effort: [4, 4, 6][i] as number,
        repKph: pacedReps(s, 'km').map((r) => r.plannedKph),
      },
      paceDay,
    ),
  plan,
);
const first = runs[0] as RunSession;
const skipped = logSession(
  plan,
  { sessionId: first.id, date: first.date, status: 'skipped', skipReason: 'ill' },
  first.date,
);
// Ran the first run, then missed every run up to TODAY
const missed = logSession(
  plan,
  { sessionId: first.id, date: first.date, status: 'done' },
  first.date,
);
const dismissCases = [
  ['pace', fast, paceDay, (p: Plan, d: IsoDate) => paceCheck(p, d)?.suggestion],
  ['skip', skipped, first.date, skipSuggestion],
  ['missed', missed, TODAY, (p: Plan, d: IsoDate) => missedSuggestion(p, d)],
] as const;

const currentOf = (d: TrainingDocument) => {
  if (d.chain === undefined) throw new Error('expected a plan');
  return d.chain.current;
};

describe('applyOperation: plan changes', () => {
  it('applies a move as an undoable change', () => {
    const { doc: after, outcome } = applyOperation(
      doc,
      change({ op: 'moveSession', args: { sessionId: run.id, toDate } }),
    );
    const current = currentOf(after);
    expect(current.history[0]).toEqual({
      id: 'e1',
      note: { kind: 'move', session: run.nameId, fromDate: run.date, toDate },
      appliedAt: AT,
      before: plan,
    });
    const moved = sessions(current.plan).filter((s) => s.kind === 'run' && s.nameId === run.nameId);
    expect(moved.map((s) => s.date)).toContain(toDate);
    expect(moved.map((s) => s.date)).not.toContain(run.date);
    expect(outcome).toEqual({ kind: 'none' });
    expect(currentOf(doc).history).toEqual([]);
  });

  it.each(changes)('gives the same document twice for %s', (_name, body, start = doc) => {
    const op = change(body, currentOf(start).plan);
    const once = applyOperation(start, op);
    expect(once).toEqual(applyOperation(start, op));
    expect(applyOperation(start, JSON.parse(JSON.stringify(op)))).toEqual(once);
    expect(currentOf(once.doc).history).toHaveLength(1);
  });

  const others: [string, TrainingDocument, Operation][] = [
    [
      'undo',
      applyOperation(doc, change({ op: 'recalibrate', args: { result: raceResult } })).doc,
      make({ op: 'undo', args: { entryId: 'e1' } }),
    ],
    ...dismissCases.map(
      ([kind, start, today]) =>
        [
          `dismissSuggestion ${kind}`,
          docOf(start),
          makeOperation({ op: 'dismissSuggestion', args: { kind } }, { today, at: AT }, []),
        ] as [string, TrainingDocument, Operation],
    ),
    [
      'dismissSuggestion activity',
      doc,
      make({ op: 'dismissSuggestion', args: { kind: 'activity', sessionId: run.id } }),
    ],
    [
      'logSession',
      doc,
      make({
        op: 'logSession',
        args: { entry: { sessionId: first.id, date: first.date, status: 'done' } },
      }),
    ],
  ];

  it.each(others)('gives the same document twice for %s', (_name, start, op) => {
    const once = applyOperation(start, op);
    expect(once.doc).not.toEqual(start);
    expect(once).toEqual(applyOperation(start, op));
    expect(applyOperation(start, JSON.parse(JSON.stringify(op)))).toEqual(once);
  });

  it('keeps a run logged after the preview', () => {
    const body: PlanChangeBody = { op: 'moveSession', args: { sessionId: run.id, toDate } };
    proposalOf(doc, body, { today: TODAY }, []);
    const done = sessions(plan).find((s) => s.kind === 'run' && s.date <= TODAY) as RunSession;
    const entry = { sessionId: done.id, date: done.date, status: 'done' as const };
    const logged = applyOperation(doc, make({ op: 'logSession', args: { entry } })).doc;
    const after = applyOperation(logged, change(body)).doc;
    expect(currentOf(after).plan.log).toEqual([entry]);
  });

  it('undo removes the entry and newer ones and adds none', () => {
    const first = applyOperation(
      doc,
      change({ op: 'recalibrate', args: { result: raceResult } }),
    ).doc;
    const second = applyOperation(
      first,
      make({
        op: 'moveSession',
        args: { sessionId: run.id, toDate },
        entry: {
          id: 'e2',
          note: { kind: 'move', session: run.nameId, fromDate: run.date, toDate },
        },
      }),
    ).doc;
    expect(currentOf(second).history.map((e) => e.id)).toEqual(['e2', 'e1']);
    const undone = applyOperation(second, make({ op: 'undo', args: { entryId: 'e1' } })).doc;
    expect(currentOf(undone).history).toEqual([]);
    expect(currentOf(undone).plan).toEqual(plan);
    expect(undone.fitness).toEqual(doc.fitness);
  });

  it('adds a fitness entry caused by the change', () => {
    const after = applyOperation(
      doc,
      change({ op: 'recalibrate', args: { result: raceResult } }),
    ).doc;
    expect(after.fitness).toHaveLength(2);
    expect(after.fitness[1]).toMatchObject({
      date: TODAY,
      vdot: currentOf(after).plan.profile.vdot,
      cause: {
        kind: 'change',
        note: { kind: 'raceTime', distanceM: 5000, timeS: raceResult.timeS },
        changeId: 'e1',
      },
    });
  });

  it('adds no fitness entry for a dismiss that keeps the VDOT', () => {
    const op = make({ op: 'dismissSuggestion', args: { kind: 'activity', sessionId: run.id } });
    const after = applyOperation(doc, op).doc;
    expect(currentOf(after).plan.activityDismissed).toBeDefined();
    expect(currentOf(after).history).toEqual([]);
    expect(after.fitness).toEqual(doc.fitness);
  });

  it('dismisses the pace, skip and missed-run suggestions without an undo entry', () => {
    for (const [kind, start, today, suggested] of dismissCases) {
      expect(suggested(start, today), kind).toBeDefined();
      const op = makeOperation({ op: 'dismissSuggestion', args: { kind } }, { today, at: AT }, []);
      const after = applyOperation(docOf(start), op).doc;
      expect(suggested(currentOf(after).plan, today), kind).toBeUndefined();
      expect(currentOf(after).history).toEqual([]);
    }
  });

  it('refuses a change whose undo entry id is already in the history', () => {
    const once = applyOperation(doc, change({ op: 'recalibrate', args: { result: raceResult } }));
    const again = change({ op: 'moveSession', args: { sessionId: run.id, toDate } });
    expect(() => applyOperation(once.doc, again)).toThrow(InvalidRequestError);
  });

  it('refuses to undo a change that is not in the history', () => {
    expect(() => applyOperation(doc, make({ op: 'undo', args: { entryId: 'nope' } }))).toThrow(
      InvalidRequestError,
    );
  });

  it('rewrites the run’s treadmill speeds on a treadmill log', () => {
    const speed = sessions(plan).find(
      (s): s is RunSession =>
        s.kind === 'run' && s.date <= TODAY && plannedSnapshot(s, undefined).reps.length > 0,
    );
    if (speed === undefined) throw new Error('expected a paced run by today');
    const planned = plannedSnapshot(speed, undefined);
    const base = {
      id: 'run-1',
      source: { bundleId: 'com.apple.health' },
      start: `${speed.date}T07:00:00Z`,
      end: `${speed.date}T08:00:00Z`,
      date: speed.date,
      location: 'indoor' as const,
      distanceM: 8000,
      movingS: 2700,
      elapsedS: 2760,
      hasTrack: false,
      bests: [],
    };
    const summary: RunSummary = { ...base, planned };
    const other: RunSummary = { ...base, id: 'run-0' };
    const withRuns = { ...doc, runs: [summary, other] };
    const repKph = planned.reps.map(() => 14);
    const entry = {
      sessionId: speed.id,
      date: speed.date,
      status: 'done' as const,
      where: 'treadmill' as const,
      effort: 7,
      repKph,
      runId: 'run-1',
    };
    const op = make({ op: 'logSession', args: { entry } });
    const { doc: after, outcome } = applyOperation(withRuns, op);
    expect(outcome).toEqual({ kind: 'log', warnings: [] });
    expect(after.runs[0]?.planned?.reps.map((r) => r.kph)).toEqual(repKph);
    expect(after.runs[1]).toBe(other);
    expect(currentOf(after).plan.log).toEqual(logSession(plan, entry, TODAY).log);

    // A snapshot whose reps no longer match the speeds keeps the run as it was
    const stale: RunSummary = { ...base, planned: { ...planned, reps: planned.reps.slice(1) } };
    const withStale = { ...doc, runs: [stale] };
    const { doc: kept, outcome: refused } = applyOperation(withStale, op);
    expect(refused).toEqual({
      kind: 'log',
      warnings: [expect.stringMatching(/^Keeping the run run-1 without the typed speeds: /)],
    });
    expect(kept.runs).toBe(withStale.runs);
    expect(currentOf(kept).plan.log).toEqual(logSession(plan, entry, TODAY).log);
  });

  it('refuses a change with no plan', () => {
    const body: PlanChangeBody = { op: 'setGoalTime', args: { goalTimeS: 3000 } };
    expect(() => applyOperation(emptyDocument, change(body))).toThrow(NoPlanError);
    expect(() => proposalOf(emptyDocument, body, { today: TODAY }, [])).toThrow(NoPlanError);
    expect(() =>
      applyOperation(emptyDocument, make({ op: 'undo', args: { entryId: 'e1' } })),
    ).toThrow(NoPlanError);
    expect(() =>
      applyOperation(emptyDocument, make({ op: 'dismissSuggestion', args: { kind: 'pace' } })),
    ).toThrow(NoPlanError);
    const entry = { sessionId: run.id, date: run.date, status: 'done' as const };
    expect(() =>
      applyOperation(emptyDocument, make({ op: 'logSession', args: { entry } })),
    ).toThrow(NoPlanError);
  });
});

describe('proposalOf', () => {
  const engine: Record<string, (p: Plan) => Proposal> = {
    moveSession: (p) => moveSession(p, run.id, toDate, chainEnd(p)),
    shortenSession: (p) => shortenSession(p, run.id, { seconds }, TODAY),
    easeOff: (p) => easeOff(p, { start: TODAY, days: 3 }, TODAY, []),
    goAway: (p) =>
      goAway(p, { start: '2026-12-21', end: '2026-12-23', running: 'easy' }, TODAY, []),
    changeDays: (p) => changeDays(p, { from: '2026-12-14', days }, TODAY, []),
    changeStyle: (p) => changeStyle(p, { from: '2026-12-14', style }, TODAY, []),
    addTuneUp: (p) =>
      addTuneUp(p, { date: '2027-01-02', distanceM: 5000, name: 'Parkrun' }, TODAY, []),
    setGoalTime: (p) => setGoalTime(p, 3000),
    easeBackIn: (p) => easeBackIn(p, TODAY, []),
    addActivity: (p) => addActivity(p, activity, TODAY, []),
    removeActivity: (p) => removeActivity(p, activityId, TODAY),
    hotDay: (p) => hotDay(p, { date: run.date, celsius: 30 }, TODAY),
    clearHotDay: (p) => clearHotDay(p, run.date, TODAY),
    atAltitude: (p) =>
      atAltitude(p, { window: { start: '2026-12-21', days: 5 }, metres: 2000 }, TODAY),
    recalibrate: (p) => recalibrate(p, raceResult, TODAY, []),
    shortenForActivity: (p) => shortenForActivity(p, suggestion, TODAY),
    easeForActivity: (p) => easeForActivity(p, suggestion, TODAY),
    changeUnit: (p) => changeUnit(p, { from: '2026-12-14', unit: 'mi' }, TODAY, []),
  };

  it.each(changes)('gives the engine proposal for %s', (name, body, start = doc) => {
    const direct = engine[name];
    if (direct === undefined) throw new Error(`no engine call for ${name}`);
    expect(proposalOf(start, body, { today: TODAY }, [])).toEqual(direct(currentOf(start).plan));
  });

  it('moves no treadmill run that waits for its speeds, and swaps none away', () => {
    const [first, second] = sessions(plan).filter((s) => s.kind === 'run' && s.date > TODAY) as [
      RunSession,
      RunSession,
    ];
    const move = (s: RunSession, day: IsoDate): PlanChangeBody => ({
      op: 'moveSession',
      args: { sessionId: s.id, toDate: day },
    });
    const tried = (body: PlanChangeBody, waiting: readonly string[]) => () =>
      proposalOf(doc, body, { today: TODAY }, waiting);
    expect(tried(move(second, first.date), [])).not.toThrow();
    expect(tried(move(second, first.date), [first.id])).toThrow(InvalidRequestError);
    expect(tried(move(first, second.date), [first.id])).toThrow(InvalidRequestError);
  });

  it.each<[string, PlanChangeBody]>([
    ['shortened', { op: 'shortenSession', args: { sessionId: run.id, target: { seconds } } }],
    ['shortened for an activity', { op: 'shortenForActivity', args: { suggestion } }],
    ['eased for an activity', { op: 'easeForActivity', args: { suggestion } }],
    ['eased for the heat', { op: 'hotDay', args: { day: { date: run.date, celsius: 30 } } }],
  ])('a treadmill run that waits for its speeds is not %s', (_, body) => {
    const tried = (waiting: readonly string[]) => () =>
      proposalOf(doc, body, { today: TODAY }, waiting);
    expect(tried([])).not.toThrow();
    expect(tried([run.id])).toThrow(/^a logged session cannot be|^cannot be shortened/);
  });

  it('keeps the heat of a treadmill run that waits for its speeds', () => {
    const body: PlanChangeBody = { op: 'clearHotDay', args: { date: run.date } };
    expect(() => proposalOf(docOf(hot), body, { today: TODAY }, [])).not.toThrow();
    expect(() => proposalOf(docOf(hot), body, { today: TODAY }, [run.id])).toThrow(
      'a logged session cannot be eased',
    );
  });

  it('makeOperation stamps the engine version, today, the time and the waiting runs', () => {
    expect(make({ op: 'dismissGoal', args: {} }, ['s1'])).toEqual({
      op: 'dismissGoal',
      args: {},
      today: TODAY,
      at: AT,
      waiting: ['s1'],
      engineVersion: ENGINE_VERSION,
    });
  });

  const refusal = (d: TrainingDocument, body: PlanChangeBody): InvalidRequestError => {
    try {
      proposalOf(d, body, { today: TODAY }, []);
    } catch (e) {
      expect(e).toBeInstanceOf(InvalidRequestError);
      return e as InvalidRequestError;
    }
    throw new Error('did not throw');
  };

  describe('with a follower that takes over mid-week', () => {
    const base = fixturePlans.baseOpenEnded;
    const lined = { ...(fixturePlans.benchmark.request as RaceRequest), startDate: '2027-01-13' };
    lined.race = { ...lined.race, date: '2027-05-02' };
    const next = generatePlan(followOn(base, { lined }));
    const chained: TrainingDocument = {
      ...docOf(base),
      chain: { ...newChainState(base, 'c1'), next: { plan: next, lined: true, id: 'c2' } },
    };
    const week = base.weeks.find((w) => w.startDate === '2027-01-11') as Plan['weeks'][0];
    const mover = week.sessions.find((s) => s.kind === 'run') as RunSession;

    it('refuses to move a session to a day after the plan ends', () => {
      expect(chainEnd(base, next)).toBe('2027-01-12');
      const body: PlanChangeBody = {
        op: 'moveSession',
        args: { sessionId: mover.id, toDate: '2027-01-14' },
      };
      expect(refusal(chained, body).field).toBe('toDate');
    });

    it('refuses to add an activity after the plan ends', () => {
      const body: PlanChangeBody = {
        op: 'addActivity',
        args: { activity: { date: '2027-01-14', type: 'hike', minutes: 60 } },
      };
      expect(refusal(chained, body)).toMatchObject({
        field: 'activity.date',
        message: 'is after this plan ends',
      });
    });
  });

  it('refuses a result on the goal race day, which only the app can record', () => {
    const date = (plan.request as RaceRequest).race.date;
    const e = refusal(doc, { op: 'recalibrate', args: { result: { ...raceResult, date } } });
    expect(e).toMatchObject({
      field: 'result',
      message: 'is the goal race; enter it in the app',
    });
  });
});
