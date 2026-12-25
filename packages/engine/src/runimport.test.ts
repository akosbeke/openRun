import { describe, expect, it } from 'vitest';
import { hotDay } from './conditions.js';
import { addDays, mondayOf } from './dates.js';
import { changeDays } from './days.js';
import { benchmarkRequest } from './fixtures/requests.js';
import { RUNNERS } from './fixtures/runners.js';
import { generatePlan } from './generate.js';
import {
  countsForPaceCheck,
  logFor,
  logSession,
  pacedReps,
  plannedSteps,
  runById,
  stepPace,
} from './log.js';
import { moveSession, plannedId, relocated } from './operations.js';
import { matchRecording } from './recording.js';
import { runDaysOn } from './records.js';
import { importRun } from './runimport.js';
import type {
  Block,
  DistanceUnit,
  FoundRun,
  IsoDate,
  Plan,
  PlanRequest,
  RunSession,
  SentWorkout,
  Step,
  WatchMode,
} from './types.js';
import { changeUnit } from './reunit.js';
import { undoPlan } from './undo.js';
import { watchWorkout } from './watch.js';

const plan = generatePlan(benchmarkRequest());
const runsIn = (p: Plan): RunSession[] =>
  p.weeks.flatMap((w) => w.sessions).filter((s): s is RunSession => s.kind === 'run');
const runs = runsIn(plan);
const quality = runs.find(
  (s) => countsForPaceCheck(s) && pacedReps(s, 'km').every((r) => r.goal.type === 'time'),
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

const goalSeconds = ({ goal }: Step, kph: number): number =>
  goal.type === 'distance' ? (goal.metres / kph) * 3.6 : 300;

// Warm-up, cool-down and walks at 6 km/h, each paced rep at its planned speed
function recorded(session: RunSession): FoundRun['steps'] {
  const reps = pacedReps(session, 'km');
  let rep = 0;
  return plannedSteps(session).map((step) => {
    const kph = stepPace(step) ? (reps[rep++]?.plannedKph ?? 0) : 6;
    const seconds = step.goal.type === 'time' ? step.goal.seconds : goalSeconds(step, kph);
    return { durationS: seconds, distanceM: (kph / 3.6) * seconds };
  });
}

const found = (session: RunSession, over: Partial<FoundRun> = {}): FoundRun => ({
  runId: 'W1',
  date: session.date,
  steps: recorded(session),
  ...over,
});
const sentOf = (session: RunSession, mode: WatchMode = 'outdoor'): SentWorkout => ({
  plannedId: session.id,
  workout: watchWorkout(session, mode, 'km'),
});

// A marathon-pace run on the Saturday before its week, whose running days then changed: that week now
// plans another workout on the run's day
const movedOut = (() => {
  const marathon = generatePlan(RUNNERS.marathon315 as PlanRequest);
  const out = moveSession(marathon, '2027-03-09-run-1', '2027-03-06').proposed;
  const from = '2027-03-08';
  const usual = runDaysOn(out, from);
  const days = { ...usual, runsPerWeek: usual.runsPerWeek - 1 };
  const plan = changeDays(out, { from, days }, '2027-03-06').proposed;
  return { plan, run: runById(plan, '2027-03-06-run-1') as RunSession, day: '2027-03-09' };
})();

describe('importRun', () => {
  it('a run done on a day with only strength joins it, and the strength session stays', () => {
    const sessions = plan.weeks.flatMap((w) => w.sessions);
    const strength = sessions.find(
      (s) =>
        s.kind === 'strength' &&
        !runs.some((r) => r.date === s.date) &&
        runs.some((r) => r.date === addDays(s.date, -1) && mondayOf(r.date) === mondayOf(s.date)),
    );
    const run = runs.find((r) => strength && r.date === addDays(strength.date, -1));
    if (!strength || !run) throw new Error('no run the day before a strength day');
    const result = importRun(plan, sentOf(run), found(run, { date: strength.date }), today);
    if (result.kind !== 'logged') throw new Error('not logged');
    const after = result.plan.weeks.flatMap((w) => w.sessions);
    expect(after.filter((s) => s.date === strength.date).map((s) => s.kind)).toEqual([
      'run',
      'strength',
    ]);
    expect(after).toContainEqual(strength);
  });

  it('logs a matching outdoor quality run with rep speeds and the watch effort', () => {
    const run = found(quality, { effort: 7 });
    const result = importRun(plan, sentOf(quality), run, today);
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
      runId: run.runId,
    });
  });

  it('writes the run id into the log it creates', () => {
    const run = found(quality);
    const result = importRun(plan, sentOf(quality), run, today);
    if (result.kind !== 'logged') throw new Error('not logged');
    expect(logFor(result.plan, quality.id)?.runId).toBe(run.runId);
  });

  it('logs a matching run without effort when the watch has no rating', () => {
    const result = importRun(plan, sentOf(quality), found(quality), today);
    if (result.kind !== 'logged') throw new Error('not logged');
    const entry = logFor(result.plan, quality.id);
    expect(entry).not.toHaveProperty('effort');
    expect(entry?.repKph).toHaveLength(pacedReps(quality, 'km').length);
  });

  it('logs a run whose steps do not match without rep speeds', () => {
    const run = found(quality, { effort: 6, steps: recorded(quality).slice(1) });
    const result = importRun(plan, sentOf(quality), run, today);
    if (result.kind !== 'logged') throw new Error('not logged');
    expect(logFor(result.plan, quality.id)).toEqual({
      sessionId: quality.id,
      date: quality.date,
      status: 'done',
      where: 'outdoors',
      effort: 6,
      runId: 'W1',
    });
  });

  it('logs a non-matching quality run without effort when the watch has no rating', () => {
    const run = found(quality, { steps: recorded(quality).slice(1) });
    const result = importRun(plan, sentOf(quality), run, today);
    if (result.kind !== 'logged') throw new Error('not logged');
    expect(logFor(result.plan, quality.id)).toEqual({
      sessionId: quality.id,
      date: quality.date,
      status: 'done',
      where: 'outdoors',
      runId: 'W1',
    });
  });

  it('logs an easy run as done without rep speeds', () => {
    const result = importRun(plan, sentOf(easy), found(easy), today);
    if (result.kind !== 'logged') throw new Error('not logged');
    expect(logFor(result.plan, easy.id)).toEqual({
      sessionId: easy.id,
      date: easy.date,
      status: 'done',
      where: 'outdoors',
      runId: 'W1',
    });
  });

  it('logs a changed session without rep speeds', () => {
    const older = {
      ...quality,
      blocks: quality.blocks.map((b) => ({ ...b, repeat: b.repeat + 1 })),
    };
    const result = importRun(plan, sentOf(older), found(quality, { effort: 7 }), today);
    if (result.kind !== 'logged') throw new Error('not logged');
    expect(logFor(result.plan, quality.id)).not.toHaveProperty('repKph');
  });

  it('keeps rep speeds of a workout sent in miles', () => {
    const miles = generatePlan({ ...benchmarkRequest(), unit: 'mi' });
    const session = miles.weeks
      .flatMap((w) => w.sessions)
      .find(
        (s): s is RunSession =>
          s.kind === 'run' &&
          countsForPaceCheck(s) &&
          pacedReps(s, 'mi').every((r) => r.goal.type === 'time'),
      ) as RunSession;
    const workout = watchWorkout(session, 'outdoor', 'mi');
    expect(workout.warmup?.goalUnit).toBe('mi');
    const result = importRun(miles, { plannedId: session.id, workout }, found(session), today);
    if (result.kind !== 'logged') throw new Error('not logged');
    expect(logFor(result.plan, session.id)).toHaveProperty('repKph');
  });

  it.each(['outdoor', 'treadmill'] as const)(
    'reads an %s workout from storage as the one that was sent',
    (mode) => {
      const sent = sentOf(quality, mode);
      const stored = JSON.parse(JSON.stringify(sent)) as SentWorkout;
      expect(stored).toStrictEqual(sent);
      const result = importRun(plan, stored, found(quality), today);
      expect(result).toEqual(importRun(plan, sent, found(quality), today));
      expect(result.kind).toBe(mode === 'outdoor' ? 'logged' : 'treadmill');
      if (result.kind === 'logged')
        expect(logFor(result.plan, quality.id)).toHaveProperty('repKph');
    },
  );

  describe('a session planned in miles', () => {
    const miles = generatePlan({ ...benchmarkRequest(), unit: 'mi' });
    const session = runsIn(miles).find(
      (s) => countsForPaceCheck(s) && pacedReps(s, 'mi').every((r) => r.goal.type === 'time'),
    ) as RunSession;
    const logAfter = (sent: RunSession, unit: DistanceUnit) => {
      const workout = watchWorkout(sent, 'outdoor', unit);
      const result = importRun(miles, { plannedId: session.id, workout }, found(session), today);
      if (result.kind !== 'logged') throw new Error('not logged');
      return logFor(result.plan, session.id);
    };
    const withBlocks = (change: (b: Block) => Block): RunSession => ({
      ...session,
      blocks: session.blocks.map(change),
    });

    it('keeps rep speeds when it was sent in km', () => {
      expect(logAfter(session, 'km')?.repKph).toHaveLength(pacedReps(session, 'mi').length);
    });

    it.each([
      ['a repeat', withBlocks((b) => ({ ...b, repeat: b.repeat + 1 }))],
      [
        'a goal',
        withBlocks((b) => ({
          ...b,
          steps: b.steps.map((s) => ({ ...s, goal: { type: 'time', seconds: 90 } })),
        })),
      ],
    ])('is logged without rep speeds when %s changed since it was sent', (_what, older) => {
      const entry = logAfter(older, 'mi');
      expect(entry).toMatchObject({ sessionId: session.id, status: 'done' });
      expect(entry).not.toHaveProperty('repKph');
    });
  });

  it.each([
    ['name', 'cruise-1k', true],
    ['goals', 'tempo-continuous', false],
  ])(
    'logs a workout sent in km before a switch to miles changed its %s, without rep speeds',
    (_what, templateId, renamed) => {
      const start = plan.request.startDate;
      const switched = changeUnit(plan, { from: start, unit: 'mi' }, start).proposed;
      const before = runs.find((s) => s.templateId === templateId) as RunSession;
      const after = runById(switched, before.id) as RunSession;
      expect(after.templateId).toBe(templateId);
      expect(after.nameId !== before.nameId).toBe(renamed);
      const entryFor = (sent: SentWorkout) => {
        const result = importRun(switched, sent, found(after), today);
        if (result.kind !== 'logged') throw new Error('not logged');
        expect(result.sessionId).toBe(before.id);
        return logFor(result.plan, before.id);
      };
      expect(entryFor(sentOf(before))).not.toHaveProperty('repKph');
      // The same run keeps its speeds when the session was sent after the switch
      expect(entryFor(sentOf(after))).toHaveProperty('repKph');
    },
  );

  it('logs a session renamed only without rep speeds', () => {
    const renamed = {
      ...sentOf(quality),
      workout: { ...sentOf(quality).workout, nameId: 'easy' as const },
    };
    const result = importRun(plan, renamed, found(quality, { effort: 7 }), today);
    if (result.kind !== 'logged') throw new Error('not logged');
    expect(logFor(result.plan, quality.id)).not.toHaveProperty('repKph');
  });

  it('skips a run whose session is gone', () => {
    const sent = { ...sentOf(quality), plannedId: '2000-01-01-run-0' };
    expect(importRun(plan, sent, found(quality), today)).toEqual({
      kind: 'skipped',
      reason: 'gone',
    });
  });

  it('a session moved after sending is still logged', () => {
    const early = addDays(midweek.date, -1) as IsoDate;
    const moved = moveSession(plan, midweek.id, early).proposed;
    const result = importRun(moved, sentOf(midweek), found(midweek, { date: early }), today);
    if (result.kind !== 'logged') throw new Error('not logged');
    expect(result.sessionId).toBe(relocated(midweek, early).id);
    expect(result).not.toHaveProperty('movedFrom');
    expect(logFor(result.plan, result.sessionId)).toMatchObject({ date: early, status: 'done' });
  });

  it('keeps rep speeds when only the date and id of the session changed', () => {
    const later = addDays(quality.date, 1) as IsoDate;
    const sent = {
      ...sentOf(quality),
      workout: watchWorkout(relocated(quality, later) as RunSession, 'outdoor', 'km'),
    };
    const result = importRun(plan, sent, found(quality), today);
    if (result.kind !== 'logged') throw new Error('not logged');
    expect(logFor(result.plan, quality.id)).toHaveProperty('repKph');
  });

  it('logs the second run of a swapped pair on its own session', () => {
    const [a, b] = plan.weeks[1]?.sessions.filter((s): s is RunSession => s.kind === 'run') ?? [];
    if (!a || !b) throw new Error('week 2 has fewer than two runs');
    const first = importRun(plan, sentOf(b), found(b, { date: a.date }), today);
    if (first.kind !== 'logged') throw new Error('not logged');
    const second = importRun(first.plan, sentOf(a), found(a, { date: b.date }), today);
    if (second.kind !== 'logged') throw new Error(`not logged: ${JSON.stringify(second)}`);
    const logged = runById(second.plan, second.sessionId);
    expect(logged && plannedId(logged)).toBe(a.id);
    expect(logFor(second.plan, second.sessionId)).toMatchObject({ date: b.date, status: 'done' });
    expect(logFor(second.plan, first.sessionId)).toMatchObject({ date: a.date, status: 'done' });
  });

  it('logs on its own day when the run of that day waits for its treadmill speeds', () => {
    const [a, b] = plan.weeks[1]?.sessions.filter((s): s is RunSession => s.kind === 'run') ?? [];
    if (!a || !b) throw new Error('week 2 has fewer than two runs');
    const result = importRun(plan, sentOf(b), found(b, { date: a.date }), today, [a.id]);
    if (result.kind !== 'logged') throw new Error('not logged');
    expect(result.sessionId).toBe(b.id);
    expect(result).not.toHaveProperty('movedFrom');
    expect(runById(result.plan, a.id)).toEqual(a);
  });

  it('skips a session that is already logged', () => {
    const logged = importRun(plan, sentOf(easy), found(easy), today);
    if (logged.kind !== 'logged') throw new Error('not logged');
    expect(importRun(logged.plan, sentOf(easy), found(easy), today)).toEqual({
      kind: 'skipped',
      reason: 'alreadyLogged',
    });
  });

  it('reports the run date of a treadmill run', () => {
    const early = addDays(quality.date, -1) as IsoDate;
    expect(
      importRun(plan, sentOf(quality, 'treadmill'), found(quality, { date: early }), today),
    ).toEqual({ kind: 'treadmill', sessionId: quality.id, date: early });
  });

  it('returns treadmill for a workout sent indoors', () => {
    const sent = sentOf(quality, 'treadmill');
    expect(importRun(plan, sent, found(quality), today)).toEqual({
      kind: 'treadmill',
      sessionId: quality.id,
      date: quality.date,
    });
  });

  it('moves a session run a day early and logs it on the day it was run', () => {
    const early = addDays(midweek.date, -1) as IsoDate;
    const result = importRun(plan, sentOf(midweek), found(midweek, { date: early }), today);
    if (result.kind !== 'logged') throw new Error('not logged');
    const slot = midweek.id.slice(`${midweek.date}-run-`.length);
    expect(mondayOf(early)).toBe(mondayOf(midweek.date));
    expect(result.sessionId).toBe(`${early}-run-${slot}`);
    expect(result.movedFrom).toEqual({ sessionId: midweek.id, date: midweek.date });
    expect(logFor(result.plan, result.sessionId)).toMatchObject({ date: early, status: 'done' });
  });

  it('logs a run on its planned day when that day is weeks behind', () => {
    const late = addDays(easy.date, 21) as IsoDate;
    const result = importRun(plan, sentOf(easy), found(easy, { date: late }), today);
    if (result.kind !== 'logged') throw new Error('not logged');
    expect(result.sessionId).toBe(easy.id);
    expect(result).not.toHaveProperty('movedFrom');
    expect(logFor(result.plan, easy.id)).toMatchObject({ date: easy.date, status: 'done' });
  });

  describe('in a neighbouring week', () => {
    const [longRun, saturdayRun] = ['2026-12-07', '2026-12-05'].map((date) =>
      runs.find((s) => s.date === date),
    ) as [RunSession, RunSession];
    const sunday = addDays(longRun.date, -1);
    const logged = (p: Plan, session: RunSession, date: IsoDate, waiting: string[] = []) => {
      const result = importRun(p, sentOf(session), found(session, { date }), today, waiting);
      if (result.kind !== 'logged') throw new Error('not logged');
      return result;
    };

    it("Monday's workout done on Sunday moves there and is logged", () => {
      const result = logged(plan, longRun, sunday);
      expect(result.movedFrom).toEqual({ sessionId: longRun.id, date: longRun.date });
      const moved = runById(result.plan, result.sessionId) as RunSession;
      expect(moved).toMatchObject({ date: sunday, movedFrom: longRun.date });
      expect(logFor(result.plan, moved.id)).toMatchObject({ date: sunday, status: 'done' });
      expect(result.plan.weeks.find((w) => w.sessions.includes(moved))?.startDate).toBe(
        mondayOf(sunday),
      );
      expect(runsIn(result.plan)).toHaveLength(runs.length);
    });

    it("Saturday's workout done on the Wednesday after moves there", () => {
      const wednesday = '2026-12-09';
      const result = logged(plan, saturdayRun, wednesday);
      expect(runById(result.plan, result.sessionId)).toMatchObject({
        date: wednesday,
        movedFrom: saturdayRun.date,
      });
    });

    it.each<[string, Plan, string[]]>([
      ['open', plan, []],
      ['waiting for its treadmill speeds', plan, [saturdayRun.id]],
      [
        'logged',
        logSession(
          plan,
          {
            sessionId: saturdayRun.id,
            date: saturdayRun.date,
            status: 'done',
            where: 'outdoors',
          },
          today,
        ),
        [],
      ],
    ])('with another run on that day, %s, it is logged on its planned day', (_what, p, waiting) => {
      const result = logged(p, longRun, saturdayRun.date, waiting);
      expect(result.sessionId).toBe(longRun.id);
      expect(result).not.toHaveProperty('movedFrom');
      expect(result.plan.weeks).toEqual(p.weeks);
      expect(logFor(result.plan, longRun.id)).toMatchObject({ date: longRun.date });
    });

    const thursday = runs.find((s) => s.date === '2026-12-03') as RunSession;
    const strengthOf = (p: Plan) =>
      p.weeks
        .flatMap((w) => w.sessions)
        .filter((s) => s.kind === 'strength')
        .map((s) => [plannedId(s), s.date]);

    it('takes its planned strength to a day without strength', () => {
      const friday = '2026-12-11';
      const result = logged(plan, thursday, friday);
      expect(runById(result.plan, result.sessionId)?.date).toBe(friday);
      expect(strengthOf(result.plan)).toContainEqual(['2026-12-03-strength-1', friday]);
    });

    it('leaves both strength sessions where they are when the day has one', () => {
      const result = logged(plan, thursday, '2026-12-09');
      expect(runById(result.plan, result.sessionId)?.date).toBe('2026-12-09');
      expect(result.movedFrom).toEqual({ sessionId: thursday.id, date: thursday.date });
      expect(strengthOf(result.plan)).toEqual(strengthOf(plan));
      expect(undoPlan(plan, result.plan).weeks).toEqual(plan.weeks);
    });

    it('within a week, and when the runner moves it, the strength sessions still swap', () => {
      const wednesday = '2026-12-02';
      const swapped = [
        ['2026-12-02-strength-1', '2026-12-03'],
        ['2026-12-03-strength-1', wednesday],
      ];
      expect(strengthOf(logged(plan, thursday, wednesday).plan)).toEqual(
        expect.arrayContaining(swapped),
      );
      const byHand = moveSession(plan, thursday.id, '2026-12-09').proposed;
      expect(strengthOf(byHand)).toEqual(
        expect.arrayContaining([
          ['2026-12-03-strength-1', '2026-12-09'],
          ['2026-12-09-strength-1', '2026-12-03'],
        ]),
      );
    });

    it('stays where it is, with its speeds, when its week now plans another workout that day', () => {
      const { plan: changed, run, day } = movedOut;
      const byHand = moveSession(changed, run.id, day).proposed;
      expect(runsIn(byHand).find((s) => s.date === day)?.templateId).not.toBe(run.templateId);

      const sent = { ...sentOf(run), plannedId: plannedId(run) };
      const result = importRun(changed, sent, found(run, { date: day }), day);
      if (result.kind !== 'logged') throw new Error('not logged');
      expect(result).not.toHaveProperty('movedFrom');
      expect(result.plan.weeks).toEqual(changed.weeks);
      expect(logFor(result.plan, run.id)).toMatchObject({
        date: run.date,
        repKph: pacedReps(run, 'km').map((r) => r.plannedKph),
      });
    });

    it('moves to a hot day, which changes the paces and not the workout', () => {
      const day = addDays(quality.date, 1);
      const hot = hotDay(plan, { date: day, celsius: 26 }, plan.request.startDate).proposed;
      const result = logged(hot, quality, day);
      expect(result.movedFrom).toEqual({ sessionId: quality.id, date: quality.date });
      expect(runById(result.plan, result.sessionId)).toHaveProperty('baseSteps');
    });

    it('two weeks away it is logged on its planned day', () => {
      const result = logged(plan, longRun, addDays(longRun.date, -8));
      expect(result.sessionId).toBe(longRun.id);
      expect(result.plan.weeks).toEqual(plan.weeks);
    });
  });

  it('within a week two runs still swap', () => {
    const [a, b] = runs.filter((s) => mondayOf(s.date) === '2026-12-07') as [
      RunSession,
      RunSession,
    ];
    const result = importRun(plan, sentOf(b), found(b, { date: a.date }), today);
    if (result.kind !== 'logged') throw new Error('not logged');
    expect(result.movedFrom).toEqual({ sessionId: b.id, date: b.date });
    expect(runsIn(result.plan).find((s) => plannedId(s) === a.id)?.date).toBe(b.date);
  });

  it('logs a run done the day before the plan starts on its day, though that is after today', () => {
    const monday = runs[0] as RunSession;
    const sunday = addDays(mondayOf(monday.date), -1);
    const result = importRun(
      plan,
      sentOf(monday),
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
