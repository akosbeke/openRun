import { readFileSync } from 'node:fs';
import {
  ENGINE_VERSION,
  InvalidRequestError,
  addActivity,
  addTuneUp,
  atAltitude,
  changeDays,
  changeStyle,
  chainEnd,
  clearHotDay,
  deepEqual,
  diffPlans,
  easeBackIn,
  easeForActivity,
  easeOff,
  generatePlan,
  goAway,
  followOn,
  hotDay,
  moveSession,
  recalibrate,
  removeActivity,
  setGoalTime,
  shortenForActivity,
  shortenLimits,
  shortenSession,
  undoPlan,
} from '@openrun/engine';
import type {
  ActivitySuggestion,
  IsoDate,
  Plan,
  PlanRequest,
  Proposal,
  RunSession,
  Session,
  StrengthSession,
} from '@openrun/engine';
import { TODAY, raceData } from './fixtures.test-helpers.js';
import { changedCategories, makeOperation, operationLabel, runOperation } from './operation.js';
import type { Operation, OperationBody, OperationContext } from './operation.js';

const { plan } = raceData() as { plan: Plan };
const ctx: OperationContext = { plan, history: [], waiting: [] };

const sessions = (p: Plan): Session[] => p.weeks.flatMap((w) => w.sessions);
const futureRuns = sessions(plan).filter(
  (s): s is RunSession => s.kind === 'run' && s.date > '2026-12-14',
);
const run = futureRuns[0] as RunSession;
const weekOf = (s: Session) => plan.weeks.find((w) => w.sessions.includes(s)) as Plan['weeks'][0];
const freeDayFor = (s: Session): IsoDate => {
  const week = weekOf(s);
  const taken = new Set(week.sessions.map((x) => x.date));
  const day = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(`${week.startDate}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + i);
    return d.toISOString().slice(0, 10);
  }).find((d) => !taken.has(d) && d > TODAY);
  if (!day) throw new Error('no free day');
  return day;
};

const raceDate = (plan.request.kind === 'race' ? plan.request.race.date : '') as IsoDate;
const activitySuggestion: ActivitySuggestion = {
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
const limits = shortenLimits(plan, run.id, TODAY);
if (!limits) throw new Error('run cannot be shortened');
const seconds = Math.round((limits.minS + limits.currentS) / 2);

const activity = { date: '2026-12-12', type: 'hike' as const, minutes: 90 };
const hot = hotDay(plan, { date: run.date, celsius: 30 }, TODAY).proposed;
const withActivity = addActivity(plan, activity, TODAY).proposed;
const activityId = sessions(withActivity).find((s) => s.kind === 'activity')?.id as string;

const raceResult = {
  distanceM: 5000,
  timeS: 1500,
  date: '2026-12-05',
  source: 'timeTrial' as const,
};
const tuneUp = { date: '2027-01-02' as IsoDate, distanceM: 5000, name: 'Parkrun' };
const days = {
  availableDays: ['mon', 'wed', 'fri', 'sat'] as const,
  longRunDay: 'sat' as const,
  runsPerWeek: 4,
};

const same = (a: Proposal, b: Proposal) => expect(deepEqual(a, b)).toBe(true);
const make = (body: OperationBody): Operation => makeOperation(body, TODAY);
const fails = (fn: () => unknown): InvalidRequestError => {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(InvalidRequestError);
    return e as InvalidRequestError;
  }
  throw new Error('did not throw');
};

const toDate = freeDayFor(run);
const undoEntry = {
  id: 'h1',
  label: 'Ease back in',
  appliedAt: '2026-12-08T10:00:00Z',
  before: plan,
};
const bodies: [string, OperationBody, () => Proposal, OperationContext?][] = [
  [
    'moveSession',
    { op: 'moveSession', args: { sessionId: run.id, toDate } },
    () => moveSession(plan, run.id, toDate, chainEnd(plan)),
  ],
  [
    'shortenSession',
    { op: 'shortenSession', args: { sessionId: run.id, target: { seconds } } },
    () => shortenSession(plan, run.id, { seconds }, TODAY),
  ],
  [
    'easeOff',
    { op: 'easeOff', args: { window: { start: TODAY, days: 3 } } },
    () => easeOff(plan, { start: TODAY, days: 3 }, TODAY, []),
  ],
  [
    'goAway',
    { op: 'goAway', args: { trip: { start: '2026-12-21', end: '2026-12-23', running: 'easy' } } },
    () => goAway(plan, { start: '2026-12-21', end: '2026-12-23', running: 'easy' }, TODAY, []),
  ],
  [
    'changeDays',
    { op: 'changeDays', args: { change: { from: '2026-12-14', days } } },
    () => changeDays(plan, { from: '2026-12-14', days }, TODAY, []),
  ],
  [
    'changeStyle',
    {
      op: 'changeStyle',
      args: {
        change: { from: '2026-12-14', style: { volume: 'steady', difficulty: 'balanced' } },
      },
    },
    () =>
      changeStyle(
        plan,
        { from: '2026-12-14', style: { volume: 'steady', difficulty: 'balanced' } },
        TODAY,
        [],
      ),
  ],
  [
    'addTuneUp',
    { op: 'addTuneUp', args: { race: tuneUp } },
    () => addTuneUp(plan, tuneUp, TODAY, []),
  ],
  ['setGoalTime', { op: 'setGoalTime', args: { goalTimeS: 3000 } }, () => setGoalTime(plan, 3000)],
  ['easeBackIn', { op: 'easeBackIn', args: {} }, () => easeBackIn(plan, TODAY, [])],
  [
    'addActivity',
    { op: 'addActivity', args: { activity } },
    () => addActivity(plan, activity, TODAY, []),
  ],
  [
    'removeActivity',
    { op: 'removeActivity', args: { sessionId: activityId } },
    () => removeActivity(withActivity, activityId, TODAY),
    { ...ctx, plan: withActivity },
  ],
  [
    'hotDay',
    { op: 'hotDay', args: { day: { date: run.date, celsius: 30 } } },
    () => hotDay(plan, { date: run.date, celsius: 30 }, TODAY),
  ],
  [
    'clearHotDay',
    { op: 'clearHotDay', args: { date: run.date } },
    () => clearHotDay(hot, run.date, TODAY),
    { ...ctx, plan: hot },
  ],
  [
    'atAltitude',
    {
      op: 'atAltitude',
      args: { stay: { window: { start: '2026-12-21', days: 5 }, metres: 2000 } },
    },
    () => atAltitude(plan, { window: { start: '2026-12-21', days: 5 }, metres: 2000 }, TODAY),
  ],
  [
    'recalibrate',
    { op: 'recalibrate', args: { result: raceResult } },
    () => recalibrate(plan, raceResult, TODAY, []),
  ],
  [
    'shortenForActivity',
    { op: 'shortenForActivity', args: { suggestion: activitySuggestion } },
    () => shortenForActivity(plan, activitySuggestion, TODAY),
  ],
  [
    'easeForActivity',
    { op: 'easeForActivity', args: { suggestion: activitySuggestion } },
    () => easeForActivity(plan, activitySuggestion, TODAY),
  ],
  [
    'undo',
    { op: 'undo', args: { entryId: 'h1' } },
    () => {
      const proposed = undoPlan(plan, hot, []);
      return { proposed, diff: diffPlans(hot, proposed), warnings: [] };
    },
    { ...ctx, plan: hot, history: [undoEntry] },
  ],
];

describe('runOperation', () => {
  it.each(bodies)('gives the engine proposal for %s', (_name, body, direct, context) => {
    same(runOperation(context ?? ctx, make(body)), direct());
  });

  it('gives deep-equal proposals when the same operation is replayed', () => {
    const op = make({ op: 'easeOff', args: { window: { start: TODAY, days: 3 } } });
    same(runOperation(ctx, op), runOperation(ctx, op));
  });

  it('survives a round trip through JSON', () => {
    const op = make({
      op: 'goAway',
      args: { trip: { start: '2026-12-21', end: '2026-12-23', running: 'none' } },
    });
    expect(JSON.parse(JSON.stringify(op))).toEqual(op);
    same(runOperation(ctx, JSON.parse(JSON.stringify(op))), runOperation(ctx, op));
  });

  it('stamps the engine version', () => {
    expect(make({ op: 'easeBackIn', args: {} })).toMatchObject({
      engineVersion: ENGINE_VERSION,
      today: TODAY,
    });
  });

  describe('with a follower that takes over mid-week', () => {
    const base = generatePlan(
      JSON.parse(
        readFileSync(new URL('../../engine/fixtures/baseOpenEnded.json', import.meta.url), 'utf8'),
      ) as PlanRequest,
    );
    const lined = {
      ...(JSON.parse(
        readFileSync(new URL('../../engine/fixtures/benchmark.json', import.meta.url), 'utf8'),
      ) as Extract<PlanRequest, { kind: 'race' }>),
      startDate: '2027-01-13',
    };
    lined.race = { ...lined.race, date: '2027-05-02' };
    const next = generatePlan(followOn(base, { lined }));
    const chain: OperationContext = { plan: base, next, history: [], waiting: [] };
    const week = base.weeks.find((w) => w.startDate === '2027-01-11') as Plan['weeks'][0];
    const mover = week.sessions.find((s) => s.kind === 'run') as RunSession;

    it('refuses to move a session to a day after the plan ends', () => {
      expect(chainEnd(base, next)).toBe('2027-01-12');
      const e = fails(() =>
        runOperation(
          chain,
          make({ op: 'moveSession', args: { sessionId: mover.id, toDate: '2027-01-14' } }),
        ),
      );
      expect(e.field).toBe('toDate');
    });

    it('refuses to add an activity after the plan ends', () => {
      const e = fails(() =>
        runOperation(
          chain,
          make({
            op: 'addActivity',
            args: { activity: { date: '2027-01-14', type: 'hike', minutes: 60 } },
          }),
        ),
      );
      expect(e).toMatchObject({ field: 'activity.date', message: 'is after this plan ends' });
    });
  });

  it('refuses a result on the goal race day, which only the app can record', () => {
    const e = fails(() =>
      runOperation(
        ctx,
        make({ op: 'recalibrate', args: { result: { ...raceResult, date: raceDate } } }),
      ),
    );
    expect(e.field).toBe('result');
    expect(e.message).toBe('is the goal race; enter it in the app, where it starts your recovery');
  });

  it('refuses to undo a change that is not in the history', () => {
    const e = fails(() => runOperation(ctx, make({ op: 'undo', args: { entryId: 'nope' } })));
    expect(e).toMatchObject({ field: 'entryId', message: 'no change with this id' });
  });
});

describe('changedCategories', () => {
  const strength = sessions(plan).find(
    (s): s is StrengthSession => s.kind === 'strength' && s.date > '2026-12-14',
  ) as StrengthSession;
  const changed = (body: OperationBody) => changedCategories(runOperation(ctx, make(body)));

  it('is the plan for a run move to a free day of a run without strength', () => {
    const alone = futureRuns.find(
      (r) => !sessions(plan).some((s) => s.kind === 'strength' && s.date === r.date),
    ) as RunSession;
    expect(
      changed({ op: 'moveSession', args: { sessionId: alone.id, toDate: freeDayFor(alone) } }),
    ).toEqual(['plan']);
  });

  it('adds strength when a run carries its same-day strength session along', () => {
    const carrying = futureRuns.find((r) =>
      sessions(plan).some((s) => s.kind === 'strength' && s.date === r.date),
    ) as RunSession;
    expect(
      changed({
        op: 'moveSession',
        args: { sessionId: carrying.id, toDate: freeDayFor(carrying) },
      }).sort(),
    ).toEqual(['plan', 'strength']);
  });

  it('is strength alone for a strength move to an empty day', () => {
    expect(
      changed({
        op: 'moveSession',
        args: { sessionId: strength.id, toDate: freeDayFor(strength) },
      }),
    ).toEqual(['strength']);
  });

  it('is strength alone when a strength move lands on a run day that stays put', () => {
    const week = weekOf(strength);
    const target = week.sessions.find(
      (s) => s.kind === 'run' && s.date !== strength.date,
    ) as RunSession;
    const proposal = runOperation(
      ctx,
      make({ op: 'moveSession', args: { sessionId: strength.id, toDate: target.date } }),
    );
    expect(sessions(proposal.proposed).some((s) => s.id === target.id)).toBe(true);
    expect(changedCategories(proposal)).toEqual(['strength']);
  });

  it('is the plan for a change that touches only runs', () => {
    expect(changed({ op: 'setGoalTime', args: { goalTimeS: 2700 } })).toEqual(['plan']);
  });
});

describe('operationLabel', () => {
  const label = (body: OperationBody, unit: 'km' | 'mi' = 'km', p: Plan = plan, more = {}) =>
    operationLabel(make(body), p, unit, more);

  it('names a move by session and weekday', () => {
    expect(label({ op: 'moveSession', args: { sessionId: run.id, toDate: '2026-12-19' } })).toBe(
      `Move ${run.name} to Saturday`,
    );
  });

  it('names a shortened session by its new length', () => {
    expect(
      label({ op: 'shortenSession', args: { sessionId: run.id, target: { seconds: 2400 } } }),
    ).toBe(`Shorten ${run.name} to 40 min`);
    expect(
      label({ op: 'shortenSession', args: { sessionId: run.id, target: { metres: 8000 } } }),
    ).toBe(`Shorten ${run.name} to 8 km`);
    expect(
      label({ op: 'shortenSession', args: { sessionId: run.id, target: { metres: 8000 } } }, 'mi'),
    ).toBe(`Shorten ${run.name} to 5 mi`);
  });

  it('writes the other plan changes as the app does', () => {
    expect(label({ op: 'easeOff', args: { window: { start: '2026-12-10', days: 5 } } })).toBe(
      'Not feeling 100% · 5 days from 10 Dec',
    );
    expect(
      label({
        op: 'goAway',
        args: { trip: { start: '2026-12-21', end: '2026-12-23', running: 'none' } },
      }),
    ).toBe('Going away 21–23 Dec');
    expect(
      label({
        op: 'goAway',
        args: { trip: { start: '2026-12-29', end: '2027-01-02', running: 'easy' } },
      }),
    ).toBe('Going away 29 Dec–2 Jan · easy runs');
    expect(label({ op: 'changeDays', args: { change: { from: '2026-12-14', days } } })).toBe(
      'Change running days: from 14 Dec',
    );
    expect(
      label({
        op: 'changeStyle',
        args: {
          change: { from: '2026-12-14', style: { volume: 'steady', difficulty: 'balanced' } },
        },
      }),
    ).toBe('Volume and difficulty: from 14 Dec');
    expect(label({ op: 'addTuneUp', args: { race: tuneUp } })).toBe(
      'Tune-up race: "Parkrun", 2 Jan',
    );
    expect(label({ op: 'setGoalTime', args: { goalTimeS: 3725 } })).toBe('Goal time: 1:02:05');
    expect(label({ op: 'setGoalTime', args: {} })).toBe('Goal time cleared');
    expect(label({ op: 'easeBackIn', args: {} })).toBe('Ease back in');
  });

  it('names an activity by its noun', () => {
    expect(label({ op: 'addActivity', args: { activity } })).toBe('Add hike');
    expect(
      label({ op: 'removeActivity', args: { sessionId: activityId } }, 'km', withActivity),
    ).toBe('Remove hike');
  });

  it('writes a hot day in the runner unit, today or on its date', () => {
    expect(label({ op: 'hotDay', args: { day: { date: TODAY, celsius: 30 } } })).toBe(
      'Hot today: 30 °C',
    );
    expect(label({ op: 'hotDay', args: { day: { date: '2026-12-12', celsius: 30 } } }, 'mi')).toBe(
      'Hot on 12 Dec: 86 °F',
    );
    expect(label({ op: 'clearHotDay', args: { date: '2026-12-12' } })).toBe('Not hot on 12 Dec');
    expect(label({ op: 'clearHotDay', args: { date: TODAY } })).toBe('Not hot today');
  });

  it('writes an altitude stay in metres or feet', () => {
    const stay = { window: { start: '2026-12-21', days: 5 }, metres: 1500 };
    expect(label({ op: 'atAltitude', args: { stay } })).toBe('At 1,500 m 21–25 Dec');
    expect(label({ op: 'atAltitude', args: { stay } }, 'mi')).toBe('At 4,921 ft 21–25 Dec');
  });

  it('names a race result by distance and time', () => {
    expect(label({ op: 'recalibrate', args: { result: raceResult } })).toBe(
      'Update race time: 5 km in 25:00',
    );
    expect(
      label({ op: 'recalibrate', args: { result: { ...raceResult, distanceM: 10000 } } }, 'mi'),
    ).toBe('Update race time: 10K in 25:00');
  });

  it('names a change after an activity by the activity noun', () => {
    const activities = [{ id: 'activity-1', type: 'cycle' }];
    const more = { activities };
    expect(
      label(
        { op: 'shortenForActivity', args: { suggestion: activitySuggestion } },
        'km',
        plan,
        more,
      ),
    ).toBe('Shorten after your ride');
    expect(
      label({ op: 'easeForActivity', args: { suggestion: activitySuggestion } }, 'km', plan, more),
    ).toBe('Ease after your ride');
  });

  it('names an undo by the change it undoes', () => {
    expect(
      label({ op: 'undo', args: { entryId: 'h1' } }, 'km', plan, { history: [undoEntry] }),
    ).toBe('Undo: "Ease back in"');
  });
});
