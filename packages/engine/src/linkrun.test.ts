import { describe, expect, it } from 'vitest';
import { checkPlan } from './checks.js';
import { hotDay } from './conditions.js';
import { addDays, mondayOf } from './dates.js';
import { InvalidRequestError } from './errors.js';
import { benchmarkRequest } from './fixtures/requests.js';
import { generatePlan } from './generate.js';
import { linkableRuns, linkableSessions, linkRun, needsSpeeds, unlinkLog } from './linkrun.js';
import {
  countsForPaceCheck,
  logFor,
  logSession,
  pacedReps,
  plannedSteps,
  runById,
  stepPace,
} from './log.js';
import { plannedId } from './operations.js';
import { addTuneUp } from './tuneup.js';
import type {
  IsoDate,
  Plan,
  RecordedStep,
  RunSession,
  RunSummary,
  SessionLog,
  Week,
} from './types.js';

const plan = generatePlan(benchmarkRequest());
const start = plan.request.startDate;
const today = '2027-12-31';
const runsIn = (w: Week): RunSession[] =>
  w.sessions.filter((s): s is RunSession => s.kind === 'run');
const runs = plan.weeks.flatMap(runsIn);
const quality = runs.find(
  (s) => countsForPaceCheck(s) && pacedReps(s, 'km').every((r) => r.goal.type === 'time'),
) as RunSession;
const easy = runs.find((s) => !countsForPaceCheck(s)) as RunSession;
const weekOf = (s: RunSession): RunSession[] =>
  runs.filter((r) => mondayOf(r.date) === mondayOf(s.date));
const other = weekOf(quality).find((s) => s.id !== quality.id) as RunSession;
// A day of the week of `s` without a run
const freeDay = (s: RunSession): IsoDate =>
  [0, 1, 2, 3, 4, 5, 6]
    .map((n) => addDays(mondayOf(s.date), n))
    .find((d) => d >= start && weekOf(s).every((r) => r.date !== d)) as IsoDate;

const recorded = (session: RunSession, kph: number): RecordedStep[] =>
  plannedSteps(session).map((step) => {
    const speed = stepPace(step) ? kph : 6;
    const durationS =
      step.goal.type === 'time'
        ? step.goal.seconds
        : step.goal.type === 'distance'
          ? (step.goal.metres / speed) * 3.6
          : 300;
    return { durationS, distanceM: (speed / 3.6) * durationS };
  });

const summary = (date: IsoDate, over: Partial<RunSummary> = {}): RunSummary => ({
  id: 'R1',
  source: { bundleId: 'com.example.run', app: 'Example' },
  start: `${date}T07:00:00Z`,
  end: `${date}T08:00:00Z`,
  date,
  location: 'outdoor',
  distanceM: 8000,
  movingS: 2700,
  elapsedS: 3600,
  hasTrack: false,
  bests: [],
  ...over,
});
const speeds = (s: RunSession) => ({
  effort: 8,
  repKph: pacedReps(s, 'km').map((r) => r.plannedKph),
});
const done = (s: RunSession, over: Partial<SessionLog> = {}): SessionLog => ({
  sessionId: s.id,
  date: s.date,
  status: 'done',
  where: 'outdoors',
  ...over,
});
const skipped = (s: RunSession): SessionLog => ({
  sessionId: s.id,
  date: s.date,
  status: 'skipped',
  skipReason: 'ill',
});
const refused = (field: string, act: () => unknown): void => {
  let error: unknown;
  try {
    act();
  } catch (e) {
    error = e;
  }
  expect(error).toBeInstanceOf(InvalidRequestError);
  expect((error as InvalidRequestError).field).toBe(field);
};

describe('linkRun on an open session', () => {
  it('logs the session as done on its day, with the place and effort of the run', () => {
    const result = linkRun(plan, easy.id, summary(easy.date, { effort: 4 }), today);
    expect(result.sessionId).toBe(easy.id);
    expect(result).not.toHaveProperty('movedFrom');
    expect(result.plan.log).toEqual([done(easy, { effort: 4, runId: 'R1' })]);
  });

  it('logs an indoor easy run on the treadmill without speeds', () => {
    const result = linkRun(plan, easy.id, summary(easy.date, { location: 'indoor' }), today);
    expect(result.plan.log).toEqual([done(easy, { where: 'treadmill', runId: 'R1' })]);
  });

  it('moves the session to the day of the run', () => {
    const day = freeDay(quality);
    const result = linkRun(plan, quality.id, summary(day), today);
    expect(result.movedFrom).toEqual({ sessionId: quality.id, date: quality.date });
    expect(plannedId(runById(result.plan, result.sessionId) as RunSession)).toBe(quality.id);
    expect(result.plan.log).toEqual([
      { sessionId: result.sessionId, date: day, status: 'done', where: 'outdoors', runId: 'R1' },
    ]);
  });

  it('logs on its own day when the day of the run holds a logged session', () => {
    const taken = logSession(plan, done(other), today);
    const result = linkRun(taken, quality.id, summary(other.date), today);
    expect(result.sessionId).toBe(quality.id);
    expect(result).not.toHaveProperty('movedFrom');
    expect(logFor(result.plan, quality.id)).toMatchObject({ date: quality.date, runId: 'R1' });
    expect(logFor(result.plan, other.id)).toEqual(done(other));
  });

  it('logs on its own day when the run of that day waits for its treadmill speeds', () => {
    const result = linkRun(plan, quality.id, summary(other.date), today, undefined, [other.id]);
    expect(result.sessionId).toBe(quality.id);
    expect(result).not.toHaveProperty('movedFrom');
    expect(runById(result.plan, other.id)).toEqual(other);
  });

  it('logs on its own day when the run was on the race day', () => {
    const race = plan.weeks.flatMap((w) => w.sessions).find((s) => s.kind === 'race');
    const session = runs.find(
      (s) => race && mondayOf(s.date) === mondayOf(race.date),
    ) as RunSession;
    const result = linkRun(plan, session.id, summary(race?.date as IsoDate), today);
    expect(result.sessionId).toBe(session.id);
    expect(result).not.toHaveProperty('movedFrom');
  });

  it('logs on a planned day that is after today when the day of the run is taken', () => {
    const [first, later] = weekOf(quality) as [RunSession, RunSession];
    const taken = logSession(plan, done(first), first.date);
    const result = linkRun(taken, later.id, summary(first.date), first.date);
    expect(logFor(result.plan, later.id)).toMatchObject({ date: later.date, runId: 'R1' });
  });

  it('logs rep speeds when the recorded steps match', () => {
    const run = summary(quality.date, { steps: recorded(quality, 12) });
    const { plan: linked } = linkRun(plan, quality.id, run, today);
    expect(logFor(linked, quality.id)?.repKph).toEqual(pacedReps(quality, 'km').map(() => 12));
  });

  it.each([
    ['are none', {}],
    ['do not match', { steps: recorded(quality, 12).slice(1) }],
  ])('logs no rep speeds when the recorded steps %s', (_what, over) => {
    const { plan: linked } = linkRun(plan, quality.id, summary(quality.date, over), today);
    expect(logFor(linked, quality.id)).toEqual(done(quality, { runId: 'R1' }));
  });
});

describe('linkRun on the treadmill', () => {
  const indoor = summary(quality.date, { location: 'indoor', effort: 6 });

  it('logs the typed effort and speeds', () => {
    const typed = speeds(quality);
    const { plan: linked } = linkRun(plan, quality.id, indoor, today, typed);
    expect(logFor(linked, quality.id)).toEqual(
      done(quality, { where: 'treadmill', ...typed, runId: 'R1' }),
    );
  });

  it('keeps the unit the speeds were typed in', () => {
    const typed = { effort: 8, repKph: pacedReps(quality, 'mi').map((r) => r.plannedKph) };
    const { plan: linked } = linkRun(plan, quality.id, indoor, today, { ...typed, repUnit: 'mi' });
    expect(logFor(linked, quality.id)?.repUnit).toBe('mi');
  });

  it('refuses a session with paced reps without speeds', () => {
    refused('treadmill', () => linkRun(plan, quality.id, indoor, today));
  });

  it('refuses speeds for a run that needs none', () => {
    const typed = speeds(quality);
    refused('treadmill', () => linkRun(plan, quality.id, summary(quality.date), today, typed));
    refused('treadmill', () =>
      linkRun(plan, easy.id, summary(easy.date, { location: 'indoor' }), today, typed),
    );
    const logged = logSession(plan, done(quality), today);
    refused('treadmill', () => linkRun(logged, quality.id, indoor, today, typed));
  });

  it('stays on its own day when heat takes the paces away on the day of the run', () => {
    const day = freeDay(quality);
    const hot = hotDay(plan, { date: day, celsius: 35 }, start).proposed;
    const typed = speeds(quality);
    const result = linkRun(hot, quality.id, { ...indoor, date: day }, today, typed);
    expect(result).not.toHaveProperty('movedFrom');
    expect(logFor(result.plan, quality.id)).toMatchObject({ date: quality.date, ...typed });
  });

  it('stays on its own day when only the day of the run would ask for speeds', () => {
    const hot = hotDay(plan, { date: quality.date, celsius: 35 }, start).proposed;
    const run = { ...indoor, date: freeDay(quality) };
    expect(needsSpeeds(runById(hot, quality.id) as RunSession, run)).toBe(false);
    const result = linkRun(hot, quality.id, run, today);
    expect(result).not.toHaveProperty('movedFrom');
    expect(logFor(result.plan, quality.id)).toMatchObject({ date: quality.date, effort: 6 });
  });
});

describe('linkRun on a log made by hand', () => {
  it('only attaches the run', () => {
    const entry = done(quality, { where: 'treadmill', ...speeds(quality) });
    const logged = logSession(plan, entry, today);
    const run = summary(freeDay(quality), { effort: 3, steps: recorded(quality, 12) });
    const result = linkRun(logged, quality.id, run, today);
    expect(result).toEqual({
      plan: { ...logged, log: [{ ...entry, runId: 'R1', runAttached: true }] },
      sessionId: quality.id,
    });
  });

  it('attaches an indoor run without asking for speeds', () => {
    const logged = logSession(plan, done(quality), today);
    const run = summary(quality.date, { location: 'indoor' });
    expect(logFor(linkRun(logged, quality.id, run, today).plan, quality.id)).toEqual(
      done(quality, { runId: 'R1', runAttached: true }),
    );
  });
});

describe('linkRun refuses', () => {
  it('a run outside the week of the session', () => {
    const monday = mondayOf(quality.date);
    for (const date of [addDays(monday, -1), addDays(monday, 7)])
      refused('run.date', () => linkRun(plan, quality.id, summary(date), today));
  });

  it('a run that is already linked', () => {
    const linked = linkRun(plan, other.id, summary(other.date), today).plan;
    refused('run.id', () => linkRun(linked, quality.id, summary(quality.date), today));
  });

  it('a session that has a run', () => {
    const linked = linkRun(plan, quality.id, summary(quality.date), today).plan;
    refused('sessionId', () =>
      linkRun(linked, quality.id, summary(quality.date, { id: 'R2' }), today),
    );
  });

  it('a skipped session', () => {
    const logged = logSession(plan, skipped(quality), today);
    refused('sessionId', () => linkRun(logged, quality.id, summary(quality.date), today));
  });

  it('a session that is not a run of the plan', () => {
    const race = plan.weeks.flatMap((w) => w.sessions).find((s) => s.kind === 'race');
    refused('sessionId', () => linkRun(plan, 'gone', summary(quality.date), today));
    refused('sessionId', () =>
      linkRun(plan, race?.id as string, summary(race?.date as IsoDate), today),
    );
  });
});

describe('linkableSessions', () => {
  const ids = (sessions: readonly RunSession[]) => sessions.map((s) => s.id);

  it('offers the runs of the week, same day first, then by date', () => {
    const last = weekOf(quality).at(-1) as RunSession;
    expect(ids(linkableSessions(plan, last.date, []))).toEqual([
      last.id,
      ...ids(weekOf(quality)).filter((id) => id !== last.id),
    ]);
  });

  it('offers a done log without a run, not a skipped one or one with a run', () => {
    const [a, b, c, ...rest] = weekOf(quality) as [RunSession, RunSession, RunSession];
    const logged = [done(a), skipped(b), done(c, { runId: 'R9' })].reduce(
      (p, entry) => logSession(p, entry, today),
      plan,
    );
    expect(ids(linkableSessions(logged, a.date, []))).toEqual([a.id, ...ids(rest)]);
  });

  it('leaves out a session waiting for treadmill speeds', () => {
    expect(ids(linkableSessions(plan, quality.date, [quality.id]))).not.toContain(quality.id);
  });

  it('offers nothing outside the plan', () => {
    expect(linkableSessions(plan, addDays(mondayOf(start), -1), [])).toEqual([]);
  });

  it('leaves out races and tune-ups', () => {
    const saturday = addDays(mondayOf(start), 4 * 7 + 5);
    const tuned = addTuneUp(
      plan,
      { date: saturday, distanceM: 5000, name: 'Park 5K' },
      start,
    ).proposed;
    const special = tuned.weeks
      .flatMap((w) => w.sessions)
      .filter((s) => s.kind === 'race' || s.kind === 'tuneUp');
    expect(special).toHaveLength(2);
    for (const s of special) expect(ids(linkableSessions(tuned, s.date, []))).not.toContain(s.id);
  });

  it('offers only what linkRun takes', () => {
    const typed = (p: Plan, s: RunSession) =>
      countsForPaceCheck(s) && !logFor(p, s.id) ? speeds(s) : undefined;
    const logged = logSession(logSession(plan, done(other), today), skipped(easy), today);
    for (const n of Array.from({ length: 63 }, (_, i) => i)) {
      const date = addDays(start, n);
      for (const s of linkableSessions(logged, date, [])) {
        linkRun(logged, s.id, summary(date), today);
        linkRun(logged, s.id, summary(date, { location: 'indoor' }), today, typed(logged, s));
      }
    }
  });
});

describe('linkableRuns', () => {
  const monday = mondayOf(quality.date);
  const days = [6, 0, 3].map((n) => summary(addDays(monday, n), { id: `R${n}` }));
  const same = summary(quality.date, { id: 'same' });
  const ids = (list: readonly RunSummary[]) => list.map((r) => r.id);

  it('offers the runs of the week, same day first, then by date', () => {
    const outside = [-1, 7].map((n) => summary(addDays(monday, n), { id: `out${n}` }));
    const offered = linkableRuns(plan, quality, [...outside, ...days, same], new Set());
    expect(offered[0]?.date).toBe(quality.date);
    expect(ids(offered).sort()).toEqual(['R0', 'R3', 'R6', 'same']);
    const rest = offered.filter((r) => r.date !== quality.date).map((r) => r.date);
    expect(rest).toEqual([...rest].sort());
  });

  it('leaves out a run a log points at and a run waiting for treadmill speeds', () => {
    const linked = linkRun(plan, other.id, summary(other.date), today).plan;
    const list = [summary(quality.date), same, summary(quality.date, { id: 'waits' })];
    expect(ids(linkableRuns(linked, quality, list, new Set(['waits'])))).toEqual(['same']);
  });

  it('offers nothing for a skipped session or one with a run', () => {
    for (const entry of [skipped(quality), done(quality, { runId: 'R9' })])
      expect(linkableRuns(logSession(plan, entry, today), quality, [same], new Set())).toEqual([]);
  });

  it('offers runs for a done log without a run', () => {
    const logged = logSession(plan, done(quality), today);
    expect(ids(linkableRuns(logged, quality, [same], new Set()))).toEqual(['same']);
  });
});

describe('needsSpeeds', () => {
  it('is only for an indoor run of a session with paced reps', () => {
    const indoor = summary(quality.date, { location: 'indoor' });
    expect(needsSpeeds(quality, indoor)).toBe(true);
    expect(needsSpeeds(quality, summary(quality.date))).toBe(false);
    expect(needsSpeeds(easy, indoor)).toBe(false);
  });
});

describe('unlinkLog', () => {
  it('opens a session that linking logged', () => {
    const { plan: linked } = linkRun(plan, quality.id, summary(quality.date), today);
    expect(unlinkLog(linked, 'R1')).toEqual(plan);
  });

  it('leaves a moved session on its new day', () => {
    const { plan: linked, sessionId } = linkRun(plan, quality.id, summary(freeDay(quality)), today);
    const unlinked = unlinkLog(linked, 'R1');
    expect(unlinked).not.toHaveProperty('log');
    expect(runById(unlinked, sessionId)?.date).toBe(freeDay(quality));
  });

  it('removes the dismissals of the log and keeps the other ones', () => {
    const { plan: linked } = linkRun(plan, quality.id, summary(quality.date), today);
    const dismissed: Plan = {
      ...logSession(linked, skipped(other), today),
      paceDismissed: { sessionId: quality.id, direction: 'up' },
      skipDismissed: { sessionId: other.id, reason: 'ill' },
    };
    const unlinked = unlinkLog(dismissed, 'R1');
    expect(unlinked).not.toHaveProperty('paceDismissed');
    expect(unlinked.skipDismissed).toEqual(dismissed.skipDismissed);
    expect(unlinked.log).toEqual([skipped(other)]);
  });

  it('keeps a log made by hand, without the run', () => {
    const logged = logSession(plan, done(quality, { effort: 5 }), today);
    const { plan: linked } = linkRun(logged, quality.id, summary(quality.date), today);
    expect(unlinkLog(linked, 'R1')).toEqual(logged);
  });

  it('gives the open session the paces of a hot day set since', () => {
    const { plan: linked } = linkRun(plan, quality.id, summary(quality.date), start);
    const day = { date: quality.date, celsius: 27 };
    const unlinked = unlinkLog(hotDay(linked, day, start).proposed, 'R1');
    expect(() => checkPlan(unlinked)).not.toThrow();
    expect(runById(unlinked, quality.id)).toEqual(
      runById(hotDay(plan, day, start).proposed, quality.id),
    );
  });

  it('returns the same plan when no log has the run', () => {
    expect(unlinkLog(plan, 'R1')).toBe(plan);
  });
});
