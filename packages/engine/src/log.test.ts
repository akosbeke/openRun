import { describe, expect, it } from 'vitest';
import { easeOff, goAway } from './adjust.js';
import { checkPlan } from './checks.js';
import { addDays } from './dates.js';
import { InvalidRequestError, PlanInvariantError } from './errors.js';
import { benchmarkRequest } from './fixtures/requests.js';
import { RUNNERS } from './fixtures/runners.js';
import { generatePlan } from './generate.js';
import {
  carryLog,
  carryLogByPlan,
  checkLog,
  countsForPaceCheck,
  logFor,
  logSession,
  pacedReps,
  plannedKph,
  pruneLog,
  readableLog,
  runByPlannedId,
  unlinkRun,
} from './log.js';
import { moveSession, plannedId, regenerateFrom, repeatWeek } from './operations.js';
import { addTuneUp } from './tuneup.js';
import type { Plan, RunSession, Session, SessionLog, SkipReason, TemplateId } from './types.js';

const plan = generatePlan(benchmarkRequest());
const sessions = (p: Plan): Session[] => p.weeks.flatMap((w) => w.sessions);
const runsOf = (p: Plan): RunSession[] =>
  sessions(p).filter((s): s is RunSession => s.kind === 'run');
const find = (p: Plan, templateId: TemplateId): RunSession => {
  const s = runsOf(p).find((r) => r.templateId === templateId);
  if (!s) throw new Error(`fixture plan has no ${templateId}`);
  return s;
};

const run = runsOf(plan).find((s) => s.quality && pacedReps(s, 'km').length > 0) as RunSession;
const easy = find(plan, 'easy');
const stridesPlan = generatePlan(RUNNERS.half205Hilly as typeof plan.request);
const strides = find(stridesPlan, 'easy-strides');

const treadmill = (s: RunSession, overrides: Partial<SessionLog> = {}): SessionLog => ({
  sessionId: s.id,
  date: s.date,
  status: 'done',
  where: 'treadmill',
  effort: 7,
  repKph: pacedReps(s, 'km').map((r) => r.plannedKph),
  ...overrides,
});

const errorOf = (fn: () => unknown): unknown => {
  try {
    fn();
  } catch (e) {
    return e;
  }
  throw new Error('expected a throw');
};

const skipDismissalOf = (sessionId: string, reason: SkipReason = 'ill') => ({
  sessionId,
  reason,
});

const skipped = (s: RunSession, reason: SkipReason = 'ill'): SessionLog => ({
  sessionId: s.id,
  date: s.date,
  status: 'skipped',
  skipReason: reason,
});

const dismissalOf = (sessionId: string, direction: 'up' | 'down' = 'down') => ({
  sessionId,
  direction,
});

const expectField = (fn: () => unknown, field: string): void => {
  const e = errorOf(fn);
  expect(e).toBeInstanceOf(InvalidRequestError);
  expect((e as InvalidRequestError).field).toBe(field);
};

describe('pacedReps', () => {
  it('pacedReps expands repeats and skips warm-up, cool-down and recoveries', () => {
    const reps = pacedReps(run, 'km');
    const expected = run.blocks.reduce(
      (n, b) => n + b.repeat * b.steps.filter((s) => s.kind === 'run' && s.target.pace).length,
      0,
    );
    expect(reps).toHaveLength(expected);
    for (const r of reps) {
      expect(r.plannedKph).toBeGreaterThanOrEqual(r.band.minKph - 0.05);
      expect(r.plannedKph).toBeLessThanOrEqual(r.band.maxKph + 0.05);
      expect(Math.round(r.plannedKph * 10) / 10).toBe(r.plannedKph);
    }
  });
});

describe('plannedKph', () => {
  it('rounds the middle of the pace band to 0.1 in the unit', () => {
    const pace = { fast: 290, slow: 300 }; // 12.41 and 12 km/h: 12.2 km/h, 7.58 mph
    expect(plannedKph(pace, 'km')).toBe(12.2);
    expect(plannedKph(pace, 'mi')).toBeCloseTo(7.6 * 1.609344, 9);
  });
});

describe('countsForPaceCheck', () => {
  it('counts quality and paced long runs, not easy, strides, hills or the time trial', () => {
    expect(countsForPaceCheck(run)).toBe(true);
    expect(countsForPaceCheck(find(plan, 'long-progressive'))).toBe(true);
    expect(countsForPaceCheck(easy)).toBe(false);
    expect(countsForPaceCheck(find(plan, 'long-easy'))).toBe(false);
    expect(countsForPaceCheck(strides)).toBe(false);
    expect(countsForPaceCheck({ ...run, templateId: 'easy-strides' })).toBe(false);
    expect(countsForPaceCheck(find(plan, 'hill-repeats'))).toBe(false);
    expect(countsForPaceCheck(find(plan, 'time-trial-5k'))).toBe(false);
    expect(countsForPaceCheck({ ...run, templateId: 'time-trial-5k' })).toBe(false);
  });
});

describe('logSession', () => {
  it('logSession stores a treadmill log and replaces an earlier one for the same session', () => {
    const first = logSession(plan, treadmill(run, { effort: 6 }), run.date);
    const second = logSession(first, treadmill(run, { effort: 8 }), run.date);
    expect(second.log).toHaveLength(1);
    expect(logFor(second, run.id)).toEqual(treadmill(run, { effort: 8 }));
  });

  it('keeps the run id of a done log', () => {
    const entry: SessionLog = { ...treadmill(run), where: 'outdoors', runId: 'W1' };
    expect(logFor(logSession(plan, entry, run.date), run.id)?.runId).toBe('W1');
  });

  it('logSession stores outdoor rep speeds without an effort', () => {
    const entry: SessionLog = {
      sessionId: run.id,
      date: run.date,
      status: 'done',
      where: 'outdoors',
      repKph: pacedReps(run, 'km').map((r) => r.plannedKph),
    };
    expect(logFor(logSession(plan, entry, run.date), run.id)).toEqual(entry);
  });

  it('keeps the log sorted by date', () => {
    const later = logSession(plan, treadmill(run), run.date);
    const earlier = logSession(
      later,
      { sessionId: easy.id, date: easy.date, status: 'done' },
      run.date,
    );
    expect(earlier.log?.map((l) => l.sessionId)).toEqual(
      [easy, run].sort((a, b) => a.date.localeCompare(b.date)).map((s) => s.id),
    );
  });

  it('accepts a skip for being tired or sore', () => {
    const entry: SessionLog = {
      sessionId: run.id,
      date: run.date,
      status: 'skipped',
      skipReason: 'tiredOrSore',
    };
    expect(logFor(logSession(plan, entry, run.date), run.id)).toEqual(entry);
  });

  describe('speeds typed in mph', () => {
    const atMph = (mph: number, over: Partial<SessionLog> = {}): SessionLog =>
      treadmill(run, {
        repKph: pacedReps(run, 'mi').map(() => mph * 1.609344),
        repUnit: 'mi',
        ...over,
      });
    const rejects = (entry: SessionLog, field: string) =>
      expectField(() => logSession(plan, entry, run.date), field);

    it('keeps 0.1 mph speeds and their unit', () => {
      const entry = atMph(8.1);
      const logged = logSession(plan, entry, run.date);
      expect(logFor(logged, run.id)).toEqual(entry);
      expect(readableLog(logged)).toEqual({ plan: logged, dropped: 0 });
      expect(logFor(carryLogByPlan(plan, logged), run.id)).toEqual(entry);
    });

    it('accepts every speed the stepper can reach', () => {
      for (let tenths = 19; tenths <= 155; tenths++) {
        expect(() => logSession(plan, atMph(tenths / 10), run.date)).not.toThrow();
      }
    });

    it.each([1.8, 15.6])('rejects %f mph, outside the range in km/h', (mph) =>
      rejects(atMph(mph), 'entry.repKph[0]'),
    );

    it('rejects a speed between two 0.1 mph steps', () => {
      rejects(atMph(8.15), 'entry.repKph[0]');
      expect(() => logSession(plan, atMph(8.15), run.date)).toThrow(
        'must be a multiple of 0.1 mph',
      );
    });

    it('keeps the 0.1 km/h rule and its message without a unit', () => {
      const inKph = Object.fromEntries(
        Object.entries(atMph(8.1)).filter(([k]) => k !== 'repUnit'),
      ) as unknown as SessionLog;
      rejects(inKph, 'entry.repKph[0]');
      expect(() => logSession(plan, inKph, run.date)).toThrow(/^must be a multiple of 0\.1$/);
    });

    it('rejects a unit other than miles', () =>
      rejects(atMph(8.1, { repUnit: 'km' as 'mi' }), 'entry.repUnit'));

    it('rejects a unit without speeds', () =>
      rejects(
        { sessionId: easy.id, date: easy.date, status: 'done', where: 'treadmill', repUnit: 'mi' },
        'entry.repUnit',
      ));

    it('rejects a unit on outdoor speeds', () =>
      rejects(treadmill(run, { where: 'outdoors', repUnit: 'mi' }), 'entry.repUnit'));

    it('rejects a unit on a skipped log', () =>
      rejects({ ...skipped(run), repUnit: 'mi' }, 'entry.repUnit'));
  });

  describe('logSession rejects', () => {
    const outdoors: SessionLog = {
      sessionId: run.id,
      date: run.date,
      status: 'done',
      where: 'outdoors',
      effort: 7,
    };
    const reject = (entry: unknown, field: string, today = run.date): void =>
      expectField(() => logSession(plan, entry as SessionLog, today), field);
    const reps = pacedReps(run, 'km').map((r) => r.plannedKph);
    const withFirst = (v: number): SessionLog => treadmill(run, { repKph: [v, ...reps.slice(1)] });

    it('effort missing on a counted treadmill log', () =>
      reject({ ...treadmill(run), effort: undefined }, 'entry.effort'));
    it('effort 0', () => reject({ ...outdoors, effort: 0 }, 'entry.effort'));
    it('effort 11', () => reject({ ...outdoors, effort: 11 }, 'entry.effort'));
    it('effort 6.5', () => reject({ ...outdoors, effort: 6.5 }, 'entry.effort'));
    it('repKph of the wrong length', () =>
      reject(treadmill(run, { repKph: [...reps, 12] }), 'entry.repKph'));
    it('a rep value of 2.9', () => reject(withFirst(2.9), 'entry.repKph[0]'));
    it('a rep value of 25.1', () => reject(withFirst(25.1), 'entry.repKph[0]'));
    it('a rep value of 12.05', () => reject(withFirst(12.05), 'entry.repKph[0]'));
    const outdoorReps = (values: number[]): unknown => ({
      ...outdoors,
      effort: undefined,
      repKph: values,
    });
    it('outdoor rep speeds follow the treadmill rules', () => {
      reject(outdoorReps([...reps, 12]), 'entry.repKph');
      reject(outdoorReps([2.9, ...reps.slice(1)]), 'entry.repKph[0]');
      reject(outdoorReps([12.05, ...reps.slice(1)]), 'entry.repKph[0]');
    });
    it('rep speeds without a place on a done counted run', () =>
      reject({ sessionId: run.id, date: run.date, status: 'done', repKph: reps }, 'entry.where'));
    it('repKph on an outdoor log of an uncounted session', () =>
      reject(
        {
          sessionId: easy.id,
          date: easy.date,
          status: 'done',
          where: 'outdoors',
          repKph: [12],
        },
        'entry.repKph',
        easy.date,
      ));
    it('a run id on a skipped log', () => reject({ ...skipped(run), runId: 'W1' }, 'entry.runId'));
    it('an empty run id', () => reject({ ...outdoors, runId: '' }, 'entry.runId'));
    it('an attached run without a run id', () =>
      reject({ ...outdoors, runAttached: true }, 'entry.runAttached'));
    it('an attached run that is not true', () =>
      reject({ ...outdoors, runId: 'W1', runAttached: false }, 'entry.runAttached'));
    it('skipReason on a done log', () =>
      reject({ ...outdoors, skipReason: 'ill' }, 'entry.skipReason'));
    it('a skipped log without a reason', () =>
      reject({ sessionId: run.id, date: run.date, status: 'skipped' }, 'entry.skipReason'));
    it('where on a skipped log', () =>
      reject(
        {
          sessionId: run.id,
          date: run.date,
          status: 'skipped',
          skipReason: 'noTime',
          where: 'outdoors',
        },
        'entry.where',
      ));
    it('today before the session date', () => reject(outdoors, 'entry.date', '2026-11-22'));
    it('a date other than the session date', () =>
      reject({ ...outdoors, date: '2026-11-22' }, 'entry.date'));
    it('an unknown session id', () =>
      reject({ ...outdoors, sessionId: '2026-11-22-run-1' }, 'entry.sessionId'));
    it('a strength session', () => {
      const s = sessions(plan).find((x) => x.kind === 'strength') as Session;
      reject({ sessionId: s.id, date: s.date, status: 'done' }, 'entry.sessionId', '2027-02-01');
    });
    it('a race session', () => {
      const s = sessions(plan).find((x) => x.kind === 'race') as Session;
      reject({ sessionId: s.id, date: s.date, status: 'done' }, 'entry.sessionId', '2027-02-01');
    });
    it('a tune-up session', () => {
      const tuned = addTuneUp(
        plan,
        { date: '2026-12-26', distanceM: 5000, name: 'Parkrun' },
        '2026-12-12',
      ).proposed;
      const s = sessions(tuned).find((x) => x.kind === 'tuneUp') as Session;
      expectField(
        () => logSession(tuned, { sessionId: s.id, date: s.date, status: 'done' }, '2027-02-01'),
        'entry.sessionId',
      );
    });
  });

  it('accepts a done outdoor log without effort', () => {
    const entry: SessionLog = {
      sessionId: run.id,
      date: run.date,
      status: 'done',
      where: 'outdoors',
    };
    expect(logFor(logSession(plan, entry, run.date), run.id)).toEqual(entry);
  });

  it('effort is optional on easy and outdoor logs of uncounted sessions', () => {
    const trial = find(plan, 'time-trial-5k');
    const today = '2027-02-01';
    const logged = [
      { sessionId: easy.id, date: easy.date, status: 'done', where: 'treadmill' },
      { sessionId: trial.id, date: trial.date, status: 'done', where: 'outdoors' },
      { sessionId: strides.id, date: strides.date, status: 'done', where: 'outdoors' },
    ] as const;
    const withEasy = logSession(logSession(plan, logged[0], today), logged[1], today);
    expect(withEasy.log).toHaveLength(2);
    expect(logSession(stridesPlan, logged[2], '2027-06-01').log).toEqual([logged[2]]);
  });
});

describe('checkLog', () => {
  it('checkPlan accepts a plan without a log and rejects a log entry for a missing session', () => {
    expect(() => checkPlan(plan)).not.toThrow();
    const broken: Plan = {
      ...plan,
      log: [{ sessionId: '2026-11-22-run-1', date: '2026-11-22', status: 'done' }],
    };
    const e = errorOf(() => checkPlan(broken));
    expect(e).toBeInstanceOf(PlanInvariantError);
    expect((e as PlanInvariantError).rule).toBe('log');
  });

  it('rejects a dismissal that names no logged session', () => {
    const e = errorOf(() => checkPlan({ ...plan, paceDismissed: dismissalOf(run.id) }));
    expect(e).toBeInstanceOf(PlanInvariantError);
    expect((e as PlanInvariantError).rule).toBe('log');
    expectField(
      () => checkLog({ ...plan, paceDismissed: dismissalOf(run.id) }),
      'paceDismissed.sessionId',
    );
  });

  it('rejects a dismissal with an unknown direction', () => {
    const logged = logSession(plan, treadmill(run), run.date);
    const sideways = { sessionId: run.id, direction: 'sideways' } as never;
    expectField(() => checkLog({ ...logged, paceDismissed: sideways }), 'paceDismissed.direction');
  });

  it('rejects a skip dismissal that names no logged session', () => {
    expectField(
      () => checkLog({ ...plan, skipDismissed: skipDismissalOf(run.id) }),
      'skipDismissed.sessionId',
    );
  });

  it('rejects a skip dismissal with an unknown reason', () => {
    const logged = logSession(plan, skipped(run), run.date);
    const unknown = { sessionId: run.id, reason: 'bored' } as never;
    expectField(() => checkLog({ ...logged, skipDismissed: unknown }), 'skipDismissed.reason');
  });

  it('rejects a missed-run dismissal without an ISO date', () => {
    expectField(
      () => checkLog({ ...plan, missedDismissed: { date: 'soon' } }),
      'missedDismissed.date',
    );
  });

  it('rejects a string dismissal', () => {
    const logged = logSession(plan, treadmill(run), run.date);
    expectField(() => checkLog({ ...logged, paceDismissed: run.id as never }), 'paceDismissed');
  });
});

describe('pruneLog', () => {
  it('pruneLog drops entries whose session changed shape', () => {
    const logged = {
      ...logSession(plan, treadmill(run), run.date),
      paceDismissed: dismissalOf(run.id),
    };
    const [first] = run.blocks;
    if (!first) throw new Error('quality run has no blocks');
    const changed: Plan = {
      ...logged,
      weeks: logged.weeks.map((w) => ({
        ...w,
        sessions: w.sessions.map((s) =>
          s.id === run.id ? { ...run, blocks: [{ ...first, repeat: first.repeat + 1 }] } : s,
        ),
      })),
    };
    const pruned = pruneLog(changed);
    expect(pruned).not.toHaveProperty('log');
    expect(pruned).not.toHaveProperty('paceDismissed');
  });

  it('pruneLog drops an outdoor log whose rep speeds no longer fit, and a dismissal naming it', () => {
    const entry: SessionLog = {
      sessionId: run.id,
      date: run.date,
      status: 'done',
      where: 'outdoors',
      repKph: pacedReps(run, 'km').map((r) => r.plannedKph),
    };
    const logged = { ...logSession(plan, entry, run.date), paceDismissed: dismissalOf(run.id) };
    const [first] = run.blocks;
    if (!first) throw new Error('quality run has no blocks');
    const changed: Plan = {
      ...logged,
      weeks: logged.weeks.map((w) => ({
        ...w,
        sessions: w.sessions.map((s) =>
          s.id === run.id ? { ...run, blocks: [{ ...first, repeat: first.repeat + 1 }] } : s,
        ),
      })),
    };
    const pruned = pruneLog(changed);
    expect(pruned).not.toHaveProperty('log');
    expect(pruned).not.toHaveProperty('paceDismissed');
  });

  it('easing a window that covers a logged session keeps the session and its log', () => {
    const logged = logSession(plan, treadmill(run), run.date);
    const { proposed } = easeOff(logged, { start: run.date, days: 3 }, run.date);
    expect(() => checkPlan(proposed)).not.toThrow();
    expect(runsOf(proposed).find((s) => s.id === run.id)).toEqual(run);
    expect(proposed.log).toEqual(logged.log);
  });

  it('regenerating later weeks keeps the log', () => {
    const logged = logSession(plan, treadmill(run), run.date);
    expect(regenerateFrom(logged, addDays(run.date, 7), {}).log).toEqual(logged.log);
  });

  it('pruneLog keeps a skip dismissal while its log survives and drops it with the log', () => {
    const logged = {
      ...logSession(plan, skipped(run), run.date),
      skipDismissed: skipDismissalOf(run.id),
    };
    expect(pruneLog(logged)).toEqual(logged);
    const trip = { start: run.date, end: addDays(run.date, 1), running: 'none' } as const;
    const { log, skipDismissed } = logged;
    const away = pruneLog({ ...goAway(plan, trip, run.date).proposed, log, skipDismissed } as Plan);
    expect(away).not.toHaveProperty('log');
    expect(away).not.toHaveProperty('skipDismissed');
  });

  it('logging another session keeps the skip dismissal', () => {
    const logged = {
      ...logSession(plan, skipped(run), run.date),
      skipDismissed: skipDismissalOf(run.id),
    };
    const next = logSession(
      logged,
      { sessionId: easy.id, date: easy.date, status: 'done' },
      easy.date,
    );
    expect(next.skipDismissed).toEqual(skipDismissalOf(run.id));
    expect(next.log).toHaveLength(2);
  });

  it('pruneLog drops an entry whose date is not its session date', () => {
    const logged = logSession(plan, treadmill(run), run.date);
    const moved: Plan = { ...logged, log: [{ ...treadmill(run), date: addDays(run.date, -1) }] };
    expect(pruneLog(moved)).not.toHaveProperty('log');
  });

  it('repeating an earlier week keeps a later logged run logged at its new id', () => {
    const runWalk = generatePlan(RUNNERS.runWalkFirstTimer as typeof plan.request);
    const week2 = runWalk.weeks.find((w) => w.index === 2);
    const logged = week2?.sessions.find((s): s is RunSession => s.kind === 'run');
    if (!logged) throw new Error('fixture plan has no week 2 run');
    const entry: SessionLog = { sessionId: logged.id, date: logged.date, status: 'done' };
    const withLog = {
      ...logSession(runWalk, entry, logged.date),
      paceDismissed: dismissalOf(logged.id),
    };
    const { proposed } = repeatWeek(withLog, 1);
    const newDate = addDays(logged.date, 7);
    const newId = logged.id.replace(logged.date, newDate);
    expect(logFor(proposed, logged.id)).toBeUndefined();
    expect(logFor(proposed, newId)).toEqual({ ...entry, sessionId: newId, date: newDate });
    expect(proposed.paceDismissed).toEqual({ sessionId: newId, direction: 'down' });
    expect(() => checkPlan(proposed)).not.toThrow();
  });

  it('repeating an earlier week keeps a skip dismissal on its session at the new id', () => {
    const runWalk = generatePlan(RUNNERS.runWalkFirstTimer as typeof plan.request);
    const week2 = runWalk.weeks.find((w) => w.index === 2);
    const logged = week2?.sessions.find((s): s is RunSession => s.kind === 'run');
    if (!logged) throw new Error('fixture plan has no week 2 run');
    const withSkip = {
      ...logSession(runWalk, skipped(logged), logged.date),
      skipDismissed: skipDismissalOf(logged.id),
    };
    const { proposed } = repeatWeek(withSkip, 1);
    const newId = logged.id.replace(logged.date, addDays(logged.date, 7));
    expect(proposed.skipDismissed).toEqual(skipDismissalOf(newId));
    expect(() => checkPlan(proposed)).not.toThrow();
  });

  it('moveSession refuses a logged session', () => {
    const logged = logSession(plan, treadmill(run), run.date);
    const next = runsOf(plan).find((s) => s.date > run.date) as RunSession;
    expectField(() => moveSession(logged, run.id, next.date), 'sessionId');
  });

  it('moveSession refuses to swap a logged run off its day', () => {
    const tempo = runsOf(plan).find((s) => s.id === '2026-12-10-run-1') as RunSession;
    const hills = runsOf(plan).find((s) => s.id === '2026-12-12-run-1') as RunSession;
    expect([tempo.templateId, hills.templateId]).toEqual(['tempo-continuous', 'hill-repeats']);
    const entry: SessionLog = {
      sessionId: tempo.id,
      date: tempo.date,
      status: 'done',
      where: 'outdoors',
      effort: 6,
    };
    const logged = logSession(plan, entry, tempo.date);
    expectField(() => moveSession(logged, hills.id, tempo.date), 'toDate');
  });

  it('a tune-up tomorrow leaves a logged run from yesterday and its log as they were', () => {
    const tempo = runsOf(plan).find((s) => s.id === '2026-12-10-run-1') as RunSession;
    const entry: SessionLog = {
      sessionId: tempo.id,
      date: tempo.date,
      status: 'done',
      where: 'outdoors',
      effort: 6,
    };
    const logged = logSession(plan, entry, tempo.date);
    const today = addDays(tempo.date, 1);
    const tuneUp = { date: addDays(today, 1), distanceM: 5000, name: 'Parkrun' };
    const { proposed } = addTuneUp(logged, tuneUp, today);
    expect(runsOf(proposed).find((s) => s.id === tempo.id)).toEqual(tempo);
    expect(logFor(proposed, tempo.id)).toEqual(entry);
  });

  it('carryLog moves the log onto another plan and prunes it', () => {
    const logged = {
      ...logSession(plan, treadmill(run), run.date),
      paceDismissed: dismissalOf(run.id),
    };
    const carried = carryLog(plan, logged);
    expect(carried.log).toEqual(logged.log);
    expect(carried.paceDismissed).toEqual(dismissalOf(run.id));
    expect(carryLog(logged, plan)).toEqual(plan);
    const other = generatePlan(RUNNERS.beginner5k as typeof plan.request);
    const onOther = carryLog(other, logged);
    expect(onOther).not.toHaveProperty('log');
    expect(onOther).not.toHaveProperty('paceDismissed');
  });
});

describe('carryLogByPlan', () => {
  // The first two runs of a week, and the plan with the later one moved onto the earlier's day:
  // the earlier swaps back to the later's day and takes its id
  const week = plan.weeks[1];
  if (!week) throw new Error('fixture plan has one week');
  const [a, b] = runsOf({ ...plan, weeks: [week] }) as [RunSession, RunSession];
  const swapped = moveSession(plan, b.id, a.date).proposed;
  const onDay = (p: Plan, date: string): RunSession => {
    const s = runsOf(p).find((r) => r.date === date);
    if (!s) throw new Error(`no run on ${date}`);
    return s;
  };
  const movedB = onDay(swapped, a.date);
  const backA = onDay(swapped, b.date);
  const done = (s: RunSession, effort: number): SessionLog => ({
    sessionId: s.id,
    date: s.date,
    status: 'done',
    where: 'outdoors',
    effort,
  });
  const bothLogged = logSession(
    logSession(swapped, done(movedB, 6), movedB.date),
    done(backA, 4),
    backA.date,
  );

  it('the swap gave the run back the other id', () => {
    expect(backA.id).toBe(b.id);
    expect(plannedId(backA)).toBe(a.id);
    expect(plannedId(movedB)).toBe(b.id);
  });

  it('carries each log to the session with the same planned id, on its date', () => {
    const carried = carryLogByPlan(plan, bothLogged);
    expect(logFor(carried, a.id)).toEqual(done(a, 4));
    expect(logFor(carried, b.id)).toEqual(done(b, 6));
    expect(carried.log).toHaveLength(2);
    expect(() => checkLog(carried)).not.toThrow();
  });

  it('carries a log onto a later day', () => {
    const logged = logSession(swapped, done(movedB, 6), movedB.date);
    const carried = carryLogByPlan(plan, logged);
    expect(b.date > movedB.date).toBe(true);
    expect(carried.log).toEqual([done(b, 6)]);
  });

  it('keeps the recorded run of a carried log', () => {
    const logged = logSession(swapped, { ...done(movedB, 6), runId: 'W1' }, movedB.date);
    expect(logFor(carryLogByPlan(plan, logged), b.id)).toEqual({ ...done(b, 6), runId: 'W1' });
  });

  it("moving a session keeps the recorded run of another session's log", () => {
    const logged = logSession(plan, { ...done(a, 5), runId: 'W1' }, a.date);
    const later = plan.weeks[2];
    if (!later) throw new Error('fixture plan has three weeks');
    const [c, d] = runsOf({ ...plan, weeks: [later] }) as [RunSession, RunSession];
    const moved = moveSession(logged, d.id, c.date).proposed;
    expect(logFor(moved, a.id)).toEqual({ ...done(a, 5), runId: 'W1' });
  });

  it('carries a log onto a moved session', () => {
    const carried = carryLogByPlan(swapped, logSession(plan, done(a, 4), a.date));
    expect(carried.log).toEqual([done(backA, 4)]);
  });

  it('the pace dismissal follows its session', () => {
    const carried = carryLogByPlan(plan, { ...bothLogged, paceDismissed: dismissalOf(backA.id) });
    expect(carried.paceDismissed).toEqual(dismissalOf(a.id));
  });

  it('the skip dismissal follows its session', () => {
    const skippedLog = logSession(swapped, skipped(backA), backA.date);
    const carried = carryLogByPlan(plan, {
      ...skippedLog,
      skipDismissed: skipDismissalOf(backA.id),
    });
    expect(carried.skipDismissed).toEqual(skipDismissalOf(a.id));
  });

  it('drops a log whose session is not in the target, and its dismissal', () => {
    const other = generatePlan(RUNNERS.beginner5k as typeof plan.request);
    const carried = carryLogByPlan(other, { ...bothLogged, paceDismissed: dismissalOf(b.id) });
    expect(carried).not.toHaveProperty('log');
    expect(carried).not.toHaveProperty('paceDismissed');
  });

  it('drops a log the target session does not accept', () => {
    const logged = logSession(plan, treadmill(run), run.date);
    const { proposed } = easeOff(plan, { start: run.date, days: 3 }, run.date);
    expect(logFor(carryLogByPlan(proposed, logged), run.id)).toBeUndefined();
  });
});

describe('runByPlannedId', () => {
  it('finds each run of a swapped pair by its planned id', () => {
    const week = plan.weeks[1];
    if (!week) throw new Error('fixture plan has one week');
    const [a, b] = runsOf({ ...plan, weeks: [week] }) as [RunSession, RunSession];
    const swapped = moveSession(plan, b.id, a.date).proposed;
    expect(runByPlannedId(swapped, a.id)?.date).toBe(b.date);
    expect(runByPlannedId(swapped, b.id)?.date).toBe(a.date);
  });

  it('finds no run for an unknown planned id', () => {
    expect(runByPlannedId(plan, 'nope')).toBeUndefined();
  });
});

describe('readableLog', () => {
  const outdoors = (s: RunSession): SessionLog => ({
    sessionId: s.id,
    date: s.date,
    status: 'done',
    where: 'outdoors',
    effort: 6,
  });
  const withRaw = (log: unknown, extra: Record<string, unknown> = {}): Plan =>
    ({ ...plan, log, ...extra }) as unknown as Plan;

  it('keeps a readable log as it is', () => {
    const logged = {
      ...logSession(plan, treadmill(run), run.date),
      paceDismissed: dismissalOf(run.id),
    };
    expect(readableLog(logged)).toEqual({ plan: logged, dropped: 0 });
    expect(readableLog(plan)).toEqual({ plan, dropped: 0 });
  });

  it('keeps the recorded run of an entry', () => {
    const entry: SessionLog = { ...outdoors(run), runId: 'W1' };
    expect(readableLog(withRaw([entry])).plan.log).toEqual([entry]);
  });

  it('drops entries checkLog rejects and keeps the rest', () => {
    const good = outdoors(run);
    const bad = [
      { ...good, sessionId: '2026-11-22-run-1' },
      { ...good, date: addDays(run.date, -1) },
      { ...treadmill(run), repKph: [12] },
      { ...good, effort: 11 },
      'not an entry',
      { ...good, extra: true },
    ];
    const { plan: read, dropped } = readableLog(withRaw([bad[0], good, ...bad.slice(1)]));
    expect(read.log).toEqual([good]);
    expect(dropped).toBe(bad.length);
    expect(() => checkPlan(read)).not.toThrow();
  });

  it('keeps the first of two entries for the same session', () => {
    const first = outdoors(run);
    const { plan: read, dropped } = readableLog(withRaw([first, { ...first, effort: 8 }]));
    expect(read.log).toEqual([first]);
    expect(dropped).toBe(1);
  });

  it('drops a dismissal that no longer names a kept entry, and the emptied fields', () => {
    const broken = withRaw([{ ...outdoors(run), effort: 0 }], {
      paceDismissed: dismissalOf(run.id),
    });
    const { plan: read, dropped } = readableLog(broken);
    expect(read).toEqual(plan);
    expect(dropped).toBe(1);
  });

  it('drops a dismissal stored as a string and keeps the log', () => {
    const entry = outdoors(run);
    const { plan: read, dropped } = readableLog(withRaw([entry], { paceDismissed: run.id }));
    expect(read.log).toEqual([entry]);
    expect(read).not.toHaveProperty('paceDismissed');
    expect(dropped).toBe(0);
  });

  it('keeps a valid skip dismissal and drops an invalid one', () => {
    const entry = skipped(run);
    const valid = withRaw([entry], { skipDismissed: skipDismissalOf(run.id) });
    expect(readableLog(valid)).toEqual({ plan: valid, dropped: 0 });
    const invalid = withRaw([entry], { skipDismissed: { sessionId: run.id, reason: 'bored' } });
    const { plan: read, dropped } = readableLog(invalid);
    expect(read.log).toEqual([entry]);
    expect(read).not.toHaveProperty('skipDismissed');
    expect(dropped).toBe(0);
  });

  it('keeps a valid missed-run dismissal and drops one without an ISO date', () => {
    const valid = withRaw(undefined, { missedDismissed: { date: '2026-12-12' } });
    expect(readableLog(valid)).toEqual({ plan: valid, dropped: 0 });
    const invalid = withRaw(undefined, { missedDismissed: { date: '12 December' } });
    expect(readableLog(invalid)).toEqual({ plan, dropped: 0 });
  });

  it('treats a log that is not an array as one unreadable entry', () => {
    expect(readableLog(withRaw({ sessionId: run.id }))).toEqual({ plan, dropped: 1 });
  });
});

describe('unlinkRun', () => {
  const linked = logSession(
    plan,
    { sessionId: easy.id, date: easy.date, status: 'done', runId: 'W1' },
    easy.date,
  );

  it('removes the run id and keeps the log done', () => {
    const entry = logFor(unlinkRun(linked, 'W1'), easy.id);
    expect(entry?.status).toBe('done');
    expect(entry).not.toHaveProperty('runId');
  });

  it('removes the attached marker with the run id', () => {
    const entry: SessionLog = { sessionId: easy.id, date: easy.date, status: 'done' };
    const attached = logSession(plan, { ...entry, runId: 'W1', runAttached: true }, easy.date);
    expect(logFor(attached, easy.id)?.runAttached).toBe(true);
    expect(logFor(unlinkRun(attached, 'W1'), easy.id)).toEqual(entry);
  });

  it('returns the same plan when no log has the run', () => {
    expect(unlinkRun(linked, 'W2')).toBe(linked);
  });
});

describe('activityDismissed', () => {
  const dismissed = (activityDismissed: unknown): Plan =>
    ({ ...generatePlan(benchmarkRequest()), activityDismissed }) as Plan;

  it('checkLog accepts a run id that is not a logged session', () => {
    expect(() => checkLog(dismissed({ plannedId: 'W1-R1' }))).not.toThrow();
  });

  it.each([
    { plannedId: '' },
    { plannedId: 5 },
    { plannedId: 'a'.repeat(101) },
    { activityId: 'a-1' },
    {},
  ])('checkLog rejects %j', (d) => {
    expect(() => checkLog(dismissed(d))).toThrow(InvalidRequestError);
  });

  it('readableLog drops an unreadable dismissal and keeps a valid one', () => {
    expect(readableLog(dismissed({ plannedId: 'W1-R1' })).plan.activityDismissed).toEqual({
      plannedId: 'W1-R1',
    });
    expect(readableLog(dismissed({ plannedId: '' })).plan.activityDismissed).toBeUndefined();
  });
});

describe('carryLog and the activity dismissal', () => {
  it('keeps the dismissal the changed plan made over the old plan’s', () => {
    const base = generatePlan(benchmarkRequest());
    const from = { ...base, activityDismissed: { plannedId: 'old' } };
    const target = { ...base, activityDismissed: { plannedId: 'new' } };
    expect(carryLog(target, from).activityDismissed).toEqual({ plannedId: 'new' });
    expect(carryLog(base, from).activityDismissed).toEqual({ plannedId: 'old' });
  });
});
