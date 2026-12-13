import { describe, expect, it } from 'vitest';
import { addDays, mondayOf } from './dates.js';
import { benchmarkRequest } from './fixtures/requests.js';
import { generatePlan } from './generate.js';
import { countsForPaceCheck, logFor, pacedReps, plannedSteps, stepPace } from './log.js';
import { matchRecording } from './recording.js';
import { importRun } from './runimport.js';
import type { FoundRun, IsoDate, RunSession } from './types.js';
import { watchWorkout } from './watch.js';

const plan = generatePlan(benchmarkRequest());
const runs = plan.weeks.flatMap((w) => w.sessions).filter((s): s is RunSession => s.kind === 'run');
const quality = runs.find(
  (s) => countsForPaceCheck(s) && pacedReps(s).every((r) => r.goal.type === 'time'),
) as RunSession;
const easy = runs.find((s) => !countsForPaceCheck(s)) as RunSession;
// An easy run the day after its week starts, so it can move a day early
const midweek = runs.find(
  (s) =>
    !countsForPaceCheck(s) &&
    addDays(s.date, -1) >= mondayOf(s.date) &&
    s.date !== mondayOf(s.date),
) as RunSession;
const today = '2027-12-31';

// Warm-up, cool-down and walks at 6 km/h, each paced rep at its planned speed
function recorded(session: RunSession): FoundRun['steps'] {
  const reps = pacedReps(session);
  let rep = 0;
  return plannedSteps(session).map((step) => {
    const kph = stepPace(step) ? (reps[rep++]?.plannedKph ?? 0) : 6;
    const seconds = step.goal.type === 'time' ? step.goal.seconds : 300;
    return { durationS: seconds, distanceM: (kph / 3.6) * seconds };
  });
}

const found = (session: RunSession, over: Partial<FoundRun> = {}): FoundRun => ({
  date: session.date,
  steps: recorded(session),
  ...over,
});
const outdoor = (session: RunSession) => watchWorkout(session, 'outdoor');

describe('importRun', () => {
  it('logs a matching outdoor quality run with rep speeds and the watch effort', () => {
    const run = found(quality, { effort: 7 });
    const result = importRun(plan, outdoor(quality), run, today);
    const match = matchRecording(quality, { steps: run.steps });
    expect(result.kind).toBe('logged');
    if (result.kind !== 'logged' || !('repKph' in match)) throw new Error('not logged');
    expect(result.sessionId).toBe(quality.id);
    expect(result).not.toHaveProperty('movedFrom');
    expect(logFor(result.plan, quality.id)).toEqual({
      sessionId: quality.id,
      date: quality.date,
      status: 'done',
      where: 'outdoors',
      effort: 7,
      repKph: match.repKph,
    });
  });

  it('logs a matching run without effort when the watch has no rating', () => {
    const result = importRun(plan, outdoor(quality), found(quality), today);
    if (result.kind !== 'logged') throw new Error('not logged');
    const entry = logFor(result.plan, quality.id);
    expect(entry).not.toHaveProperty('effort');
    expect(entry?.repKph).toHaveLength(pacedReps(quality).length);
  });

  it('logs a run whose steps do not match without rep speeds', () => {
    const run = found(quality, { effort: 6, steps: recorded(quality).slice(1) });
    const result = importRun(plan, outdoor(quality), run, today);
    if (result.kind !== 'logged') throw new Error('not logged');
    expect(logFor(result.plan, quality.id)).toEqual({
      sessionId: quality.id,
      date: quality.date,
      status: 'done',
      where: 'outdoors',
      effort: 6,
    });
  });

  it('logs a non-matching quality run without effort when the watch has no rating', () => {
    const run = found(quality, { steps: recorded(quality).slice(1) });
    const result = importRun(plan, outdoor(quality), run, today);
    if (result.kind !== 'logged') throw new Error('not logged');
    expect(logFor(result.plan, quality.id)).toEqual({
      sessionId: quality.id,
      date: quality.date,
      status: 'done',
      where: 'outdoors',
    });
  });

  it('logs an easy run as done without rep speeds', () => {
    const result = importRun(plan, outdoor(easy), found(easy), today);
    if (result.kind !== 'logged') throw new Error('not logged');
    expect(logFor(result.plan, easy.id)).toEqual({
      sessionId: easy.id,
      date: easy.date,
      status: 'done',
      where: 'outdoors',
    });
  });

  it('logs a changed session without rep speeds', () => {
    const older = {
      ...quality,
      blocks: quality.blocks.map((b) => ({ ...b, repeat: b.repeat + 1 })),
    };
    const result = importRun(plan, outdoor(older), found(quality, { effort: 7 }), today);
    if (result.kind !== 'logged') throw new Error('not logged');
    expect(logFor(result.plan, quality.id)).not.toHaveProperty('repKph');
  });

  it('skips a run whose session is gone', () => {
    const sent = { ...outdoor(quality), sessionId: '2000-01-01-run-0' };
    expect(importRun(plan, sent, found(quality), today)).toEqual({
      kind: 'skipped',
      reason: 'gone',
    });
  });

  it('skips a run whose session now has another date', () => {
    const sent = { ...outdoor(quality), date: addDays(quality.date, 1) };
    expect(importRun(plan, sent, found(quality), today)).toEqual({
      kind: 'skipped',
      reason: 'gone',
    });
  });

  it('skips a session that is already logged', () => {
    const logged = importRun(plan, outdoor(easy), found(easy), today);
    if (logged.kind !== 'logged') throw new Error('not logged');
    expect(importRun(logged.plan, outdoor(easy), found(easy), today)).toEqual({
      kind: 'skipped',
      reason: 'alreadyLogged',
    });
  });

  it('reports the run date of a treadmill run', () => {
    const early = addDays(quality.date, -1) as IsoDate;
    expect(
      importRun(plan, watchWorkout(quality, 'treadmill'), found(quality, { date: early }), today),
    ).toEqual({ kind: 'treadmill', sessionId: quality.id, date: early });
  });

  it('returns treadmill for a workout sent indoors', () => {
    const sent = watchWorkout(quality, 'treadmill');
    expect(importRun(plan, sent, found(quality), today)).toEqual({
      kind: 'treadmill',
      sessionId: quality.id,
      date: quality.date,
    });
  });

  it('moves a session run a day early and logs it on the day it was run', () => {
    const early = addDays(midweek.date, -1) as IsoDate;
    const result = importRun(plan, outdoor(midweek), found(midweek, { date: early }), today);
    if (result.kind !== 'logged') throw new Error('not logged');
    const slot = midweek.id.slice(`${midweek.date}-run-`.length);
    expect(mondayOf(early)).toBe(mondayOf(midweek.date));
    expect(result.sessionId).toBe(`${early}-run-${slot}`);
    expect(result.movedFrom).toEqual({ sessionId: midweek.id, date: midweek.date });
    expect(logFor(result.plan, result.sessionId)).toMatchObject({ date: early, status: 'done' });
  });

  it('logs a run on its planned day when that day is weeks behind', () => {
    const late = addDays(easy.date, 21) as IsoDate;
    const result = importRun(plan, outdoor(easy), found(easy, { date: late }), today);
    if (result.kind !== 'logged') throw new Error('not logged');
    expect(result.sessionId).toBe(easy.id);
    expect(result).not.toHaveProperty('movedFrom');
    expect(logFor(result.plan, easy.id)).toMatchObject({ date: easy.date, status: 'done' });
  });

  it('logs a Monday run done the Sunday before on its Monday, though that is after today', () => {
    const monday = runs.find((s) => s.date === mondayOf(s.date)) as RunSession;
    const sunday = addDays(monday.date, -1) as IsoDate;
    const result = importRun(
      plan,
      outdoor(monday),
      found(monday, { date: sunday, effort: 5 }),
      sunday,
    );
    if (result.kind !== 'logged') throw new Error('not logged');
    expect(result.sessionId).toBe(monday.id);
    expect(result).not.toHaveProperty('movedFrom');
    expect(logFor(result.plan, monday.id)).toMatchObject({
      date: monday.date,
      status: 'done',
      effort: 5,
    });
  });
});
