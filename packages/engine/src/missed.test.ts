import { easeOff, goAway } from './adjust.js';
import { addDays } from './dates.js';
import { InvalidRequestError } from './errors.js';
import { benchmarkRequest } from './fixtures/requests.js';
import { RUNNERS } from './fixtures/runners.js';
import { generatePlan } from './generate.js';
import { carryLogByPlan, logSession, pruneLog } from './log.js';
import { daysOff, dismissMissedSuggestion, easeBackIn, missedSuggestion } from './missed.js';
import { moveSession, recalibrate } from './operations.js';
import { skipSuggestion } from './skip.js';
import type { IsoDate, Plan, PlanRequest, SkipReason } from './types.js';

// Benchmark plan: starts Mon 2026-11-23, runs on Mon, Tue, Thu and Sat; the taper starts 2027-01-18
const plan = generatePlan(benchmarkRequest());

const doneOn = (p: Plan, date: IsoDate): Plan => {
  const run = p.weeks.flatMap((w) => w.sessions).find((s) => s.kind === 'run' && s.date === date);
  if (!run) throw new Error(`no run on ${date}`);
  return logSession(
    p,
    { sessionId: run.id, date, status: 'done', where: 'outdoors', effort: 5 },
    date,
  );
};

const late = (daysOff: number, goal = false) => ({
  code: 'REALIGN_LATE',
  params: { daysOff, goal },
});

describe('daysOff', () => {
  const march = (p: Plan): Plan => ({
    ...p,
    weeks: p.weeks.map((w, i) => (i === 0 ? { ...w, startDate: '2026-03-02' } : w)),
  });

  it('counts the days between the last done run and today', () => {
    const p: Plan = {
      ...march(plan),
      log: [{ sessionId: 'x', date: '2026-03-02', status: 'done' }],
    };
    expect(daysOff(p, '2026-03-09')).toBe(6);
  });

  it('counts from the day before the plan starts when nothing is done', () => {
    const p: Plan = {
      ...march(plan),
      log: [{ sessionId: 'x', date: '2026-03-05', status: 'skipped', skipReason: 'noTime' }],
    };
    expect(daysOff(p, '2026-03-09')).toBe(7);
  });
});

describe('easeBackIn', () => {
  const ranMon14 = doneOn(plan, '2026-12-14');

  it('records a realign from today with the days off', () => {
    const today = '2026-12-25';
    const { proposed, warnings } = easeBackIn(ranMon14, today);
    expect(proposed.adjustments?.at(-1)).toEqual({ kind: 'realign', from: today, daysOff: 10 });
    expect(warnings).not.toContainEqual(expect.objectContaining({ code: 'REALIGN_LATE' }));
  });

  it('warns from 14 days off', () => {
    expect(easeBackIn(ranMon14, '2026-12-29').warnings).toContainEqual(late(14));
    expect(easeBackIn(ranMon14, '2026-12-28').warnings).not.toContainEqual(
      expect.objectContaining({ code: 'REALIGN_LATE' }),
    );
  });

  it('warns when the ramp reaches the first taper week', () => {
    // 6 days off ramps 7 days: from Tue 01-12 to Mon 01-18, the taper's first day
    expect(easeBackIn(doneOn(plan, '2027-01-05'), '2027-01-12').warnings).toContainEqual(late(6));
    expect(easeBackIn(doneOn(plan, '2027-01-04'), '2027-01-11').warnings).not.toContainEqual(
      expect.objectContaining({ code: 'REALIGN_LATE' }),
    );
  });

  it('caps the recorded days off at 28 but warns with the real count', () => {
    // Nothing done: counted from Sun 11-22
    const { proposed, warnings } = easeBackIn(plan, '2027-01-02');
    expect(proposed.adjustments?.at(-1)).toEqual({
      kind: 'realign',
      from: '2027-01-02',
      daysOff: 28,
    });
    expect(warnings).toContainEqual(late(40));
  });

  it('says whether the race plan has a goal time', () => {
    const request = benchmarkRequest();
    if (request.kind !== 'race') throw new Error('expected a race request');
    const withGoal = generatePlan({ ...request, race: { ...request.race, goalTimeS: 3000 } });
    expect(easeBackIn(doneOn(withGoal, '2026-12-14'), '2026-12-29').warnings).toContainEqual(
      late(14, true),
    );
  });

  it('never warns on a base plan', () => {
    const base = generatePlan(RUNNERS.baseOpenEnded as PlanRequest);
    const start = base.weeks[0]?.startDate;
    if (!start) throw new Error('no weeks');
    const { proposed, warnings } = easeBackIn(base, addDays(start, 20));
    expect(proposed.adjustments?.at(-1)).toMatchObject({ kind: 'realign', daysOff: 20 });
    expect(warnings).not.toContainEqual(expect.objectContaining({ code: 'REALIGN_LATE' }));
  });

  it('refuses run/walk and recovery plans', () => {
    for (const runner of ['runWalkFirstTimer', 'recoveryAfterMarathon']) {
      const p = generatePlan(RUNNERS[runner] as PlanRequest);
      const start = p.weeks[0]?.startDate;
      if (!start) throw new Error('no weeks');
      expect(() => easeBackIn(p, addDays(start, 20))).toThrow(InvalidRequestError);
    }
  });

  it('refuses fewer than 5 days off', () => {
    expect(() => easeBackIn(plan, '2026-11-27')).toThrow(InvalidRequestError);
  });

  it('refuses a bad date', () => {
    expect(() => easeBackIn(plan, 'soon')).toThrow(InvalidRequestError);
  });
});

const runOn = (p: Plan, date: IsoDate): string => {
  const run = p.weeks.flatMap((w) => w.sessions).find((s) => s.kind === 'run' && s.date === date);
  if (!run) throw new Error(`no run on ${date}`);
  return run.id;
};

// Logs every run up to and including `last` as done
const doneUntil = (p: Plan, last: IsoDate): Plan =>
  p.weeks
    .flatMap((w) => w.sessions)
    .filter((s) => s.kind === 'run' && s.date <= last)
    .reduce((q, s) => doneOn(q, s.date), p);

const skipOn = (p: Plan, date: IsoDate, reason: SkipReason, today: IsoDate): Plan =>
  logSession(p, { sessionId: runOn(p, date), date, status: 'skipped', skipReason: reason }, today);

describe('missedSuggestion', () => {
  const today = '2026-12-14';
  // Ran Mon 12-07, then missed Tue 12-08, Thu 12-10 and Sat 12-12
  const missedThree = doneUntil(plan, '2026-12-07');
  const three = { missed: 3, since: '2026-12-08', fullWeek: false, daysOff: 6, late: false };

  it('suggests easing back in after 3 missed runs and 6 days off', () => {
    expect(missedSuggestion(missedThree, today)).toEqual(three);
  });

  it('needs 3 missed runs', () => {
    expect(missedSuggestion(doneOn(missedThree, '2026-12-08'), today)).toBeUndefined();
  });

  it('needs 5 days off', () => {
    // Missed Mon 12-07, Tue 12-08 and Sat 12-12, ran Thu 12-10
    const ranThu = doneOn(doneUntil(plan, '2026-12-05'), '2026-12-10');
    expect(missedSuggestion(ranThu, today)).toBeUndefined();
    expect(missedSuggestion(ranThu, '2026-12-15')).toBeUndefined();
    expect(missedSuggestion(ranThu, '2026-12-16')).toMatchObject({ daysOff: 5 });
  });

  it('suggests after a full missed week of 2 runs', () => {
    const twice = generatePlan({
      ...benchmarkRequest(),
      runner: {
        ...benchmarkRequest().runner,
        runsPerWeek: 2,
        availableDays: ['tue', 'sat'],
        longRunDay: 'sat',
      },
    } as PlanRequest);
    // Ran Sat 12-05, then missed Tue 12-08 and Sat 12-12
    expect(missedSuggestion(doneUntil(twice, '2026-12-05'), today)).toEqual({
      missed: 2,
      since: '2026-12-08',
      fullWeek: true,
      daysOff: 8,
      late: false,
    });
  });

  it('ignores a missed week the runner has since run past', () => {
    const weekends = generatePlan({
      ...benchmarkRequest(),
      runner: {
        ...benchmarkRequest().runner,
        runsPerWeek: 2,
        availableDays: ['sat', 'sun'],
        longRunDay: 'sun',
      },
    } as PlanRequest);
    // Missed Sat 12-05 and Sun 12-06, ran 12-12 and 12-13
    const back = ['2026-11-28', '2026-11-29', '2026-12-12', '2026-12-13'].reduce(doneOn, weekends);
    expect(missedSuggestion(back, '2026-12-19')).toBeUndefined();
  });

  it('ignores a missed week of a weekly runner who has run since', () => {
    const weekly = generatePlan({
      ...RUNNERS.baseOpenEnded,
      startDate: '2026-11-23',
      runner: {
        ...RUNNERS.baseOpenEnded?.runner,
        runsPerWeek: 1,
        availableDays: ['mon'],
        longRunDay: 'mon',
      },
    } as PlanRequest);
    // Missed Mon 11-30, ran 11-23 and 12-07, then 12-14
    const back = ['2026-11-23', '2026-12-07'].reduce(doneOn, weekly);
    expect(missedSuggestion(back, '2026-12-13')).toBeUndefined();
    expect(missedSuggestion(doneOn(back, '2026-12-14'), '2026-12-20')).toBeUndefined();
  });

  it('counts skipped runs as missed', () => {
    const skipped = ['2026-12-08', '2026-12-10', '2026-12-12'].reduce(
      (p, date) => skipOn(p, date, 'noTime', today),
      missedThree,
    );
    expect(missedSuggestion(skipped, today)).toEqual(three);
  });

  it('counts the days since the plan started when nothing is done', () => {
    expect(missedSuggestion(plan, '2026-12-02')).toEqual({
      missed: 6,
      since: '2026-11-23',
      fullWeek: false,
      daysOff: 9,
      late: false,
    });
  });

  it('counts a missed run moved to another day once', () => {
    const moved = moveSession(plan, runOn(plan, '2026-12-10'), '2026-12-11').proposed;
    expect(missedSuggestion(doneUntil(moved, '2026-12-07'), today)).toEqual(three);
  });

  it('suggests nothing on run/walk and recovery plans', () => {
    for (const runner of ['runWalkFirstTimer', 'recoveryAfterMarathon']) {
      const p = generatePlan(RUNNERS[runner] as PlanRequest);
      const start = p.weeks[0]?.startDate;
      if (!start) throw new Error('no weeks');
      expect(missedSuggestion(p, addDays(start, 20))).toBeUndefined();
    }
  });

  it('leaves the card to a body-related skip suggestion', () => {
    const day = '2026-12-13';
    expect(missedSuggestion(skipOn(missedThree, '2026-12-12', 'noTime', day), day)).toBeDefined();
    const ill = skipOn(missedThree, '2026-12-12', 'ill', day);
    expect(skipSuggestion(ill, day)).toBeDefined();
    expect(missedSuggestion(ill, day)).toBeUndefined();
  });

  it('suggests nothing while a trip, easing or realign covers today', () => {
    const trip = goAway(missedThree, { start: today, end: '2026-12-16', running: 'none' }, today);
    const easing = easeOff(missedThree, { start: today, days: 5 }, today);
    const realign = easeBackIn(missedThree, today);
    for (const { proposed } of [trip, easing, realign]) {
      expect(missedSuggestion(proposed, today)).toBeUndefined();
    }
  });

  it('suggests nothing when the ramp would change nothing in the taper', () => {
    // Ran Mon 2027-01-11, missed Tue 01-12, Thu 01-14 and Sat 01-16; today is in the taper
    expect(() => missedSuggestion(doneUntil(plan, '2027-01-11'), '2027-01-19')).not.toThrow();
    expect(missedSuggestion(doneUntil(plan, '2027-01-11'), '2027-01-19')).toBeUndefined();
  });

  it('refuses a bad date', () => {
    expect(() => missedSuggestion(plan, 'soon')).toThrow(InvalidRequestError);
  });
});

describe('dismissMissedSuggestion', () => {
  const today = '2026-12-14';
  const dismissed = dismissMissedSuggestion(doneUntil(plan, '2026-12-07'), today);

  it('hides the card and stores the newest missed run date', () => {
    expect(dismissed.missedDismissed).toEqual({ date: '2026-12-12' });
    expect(missedSuggestion(dismissed, today)).toBeUndefined();
  });

  it('stays hidden on a later day with no new missed run', () => {
    // Dismissed on Sun 12-13 with Sat 12-12 the newest miss; Mon 12-14 is today, not missed
    const sunday = '2026-12-13';
    const missedThree = doneUntil(plan, '2026-12-07');
    expect(missedSuggestion(missedThree, today)).toBeDefined();
    const early = dismissMissedSuggestion(missedThree, sunday);
    expect(early.missedDismissed).toEqual({ date: '2026-12-12' });
    expect(missedSuggestion(early, today)).toBeUndefined();
  });

  it('brings the card back once a later run is missed', () => {
    // Mon 12-14 and Tue 12-15 missed too
    expect(missedSuggestion(dismissed, '2026-12-16')).toEqual({
      missed: 5,
      since: '2026-12-08',
      fullWeek: false,
      daysOff: 8,
      late: false,
    });
  });

  it('counts days off from a run done after the dismissal', () => {
    // Ran Mon 12-14, then missed Tue 12-15, Thu 12-17 and Sat 12-19
    const ran = doneOn(dismissed, today);
    expect(ran.missedDismissed).toEqual({ date: '2026-12-12' });
    expect(missedSuggestion(ran, '2026-12-19')).toBeUndefined();
    expect(missedSuggestion(ran, '2026-12-20')).toEqual({
      missed: 6,
      since: '2026-12-08',
      fullWeek: false,
      daysOff: 5,
      late: false,
    });
  });

  it('throws when there is no suggestion', () => {
    expect(() => dismissMissedSuggestion(plan, '2026-11-25')).toThrow(InvalidRequestError);
  });

  it('survives logging, moving a run and recalibrating', () => {
    const kept = { date: '2026-12-12' };
    expect(pruneLog(dismissed).missedDismissed).toEqual(kept);
    expect(
      moveSession(dismissed, runOn(dismissed, '2026-12-15'), '2026-12-16').proposed.missedDismissed,
    ).toEqual(kept);
    const result = { distanceM: 5000, timeS: 1410, date: '2026-12-13' };
    expect(recalibrate(dismissed, result).proposed.missedDismissed).toEqual(kept);
    // Undo restores an earlier plan but keeps the current log and dismissals
    expect(carryLogByPlan(plan, dismissed).missedDismissed).toEqual(kept);
  });
});
