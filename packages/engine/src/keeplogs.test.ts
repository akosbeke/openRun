import { easeOff, goAway } from './adjust.js';
import { addDays, mondayOf } from './dates.js';
import { changeDays } from './days.js';
import { InvalidRequestError } from './errors.js';
import { benchmarkRequest } from './fixtures/requests.js';
import { RUNNERS } from './fixtures/runners.js';
import { generatePlan } from './generate.js';
import { countsForPaceCheck, doneDays, logSession, pacedReps } from './log.js';
import { dismissMissedSuggestion, easeBackIn, missedSuggestion } from './missed.js';
import { recalibrate } from './operations.js';
import { runDaysOn } from './records.js';
import { changeStyle } from './restyle.js';
import { changeUnit } from './reunit.js';
import { addTuneUp } from './tuneup.js';
import type { IsoDate, Plan, PlanRequest, Proposal, RunSession } from './types.js';

const bench = generatePlan(benchmarkRequest());
const plans = [bench, generatePlan(RUNNERS.baseOpenEnded as PlanRequest)];

const runsOf = (plan: Plan): RunSession[] =>
  plan.weeks
    .slice(1, -2)
    .flatMap((w) => w.sessions)
    .filter((s): s is RunSession => s.kind === 'run');

function logged(plan: Plan, s: RunSession): Plan {
  const repKph = countsForPaceCheck(s) ? pacedReps(s, 'km').map((r) => r.plannedKph) : [];
  const entry = {
    sessionId: s.id,
    date: s.date,
    status: 'done',
    where: 'treadmill',
    effort: 5,
    ...(repKph.length > 0 && { repKph }),
  } as const;
  return logSession(plan, entry, s.date);
}

const skipped = (plan: Plan, s: RunSession): Plan =>
  logSession(
    plan,
    { sessionId: s.id, date: s.date, status: 'skipped', skipReason: 'other' },
    s.date,
  );

const dayOf = (plan: Plan, date: IsoDate) =>
  plan.weeks.flatMap((w) => w.sessions).filter((s) => s.date === date);

const refusal = (fn: () => unknown): string | undefined => {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(InvalidRequestError);
    return (e as InvalidRequestError).field;
  }
  return undefined;
};

const adjustments: [string, (plan: Plan, day: IsoDate, waiting?: readonly string[]) => Proposal][] =
  [
    [
      'a trip without running',
      (plan, day, waiting) =>
        goAway(plan, { start: day, end: addDays(day, 5), running: 'none' }, day, waiting),
    ],
    [
      'a trip with easy runs',
      (plan, day, waiting) =>
        goAway(plan, { start: day, end: addDays(day, 5), running: 'easy' }, day, waiting),
    ],
    ['easing off', (plan, day, waiting) => easeOff(plan, { start: day, days: 5 }, day, waiting)],
  ];

describe('doneDays', () => {
  const [first, second] = runsOf(bench) as [RunSession, RunSession];

  it('holds the days of logged and of waiting runs', () => {
    expect([...doneDays(logged(bench, first), [second.id])].sort()).toEqual([
      first.date,
      second.date,
    ]);
  });

  it('ignores a waiting run that is not in the plan', () => {
    expect(doneDays(bench, ['2020-01-01-run-1']).size).toBe(0);
  });
});

describe.each(adjustments)('%s from the day of a run', (_, adjust) => {
  it('keeps a logged day as it was and changes the days after it', () => {
    for (const plan of plans) {
      let changedLater = 0;
      for (const s of runsOf(plan)) {
        const before = logged(plan, s);
        const { proposed, diff } = adjust(before, s.date);
        expect(dayOf(proposed, s.date)).toEqual(dayOf(plan, s.date));
        expect(proposed.log).toEqual(before.log);
        changedLater += diff.days.length;
      }
      expect(changedLater).toBeGreaterThan(0);
    }
  });

  it('keeps the day of a run waiting for its speeds', () => {
    for (const s of runsOf(bench)) {
      expect(dayOf(adjust(bench, s.date, [s.id]).proposed, s.date)).toEqual(dayOf(bench, s.date));
    }
  });

  it('keeps the day of a skipped run', () => {
    const [s] = runsOf(bench) as [RunSession];
    expect(dayOf(adjust(skipped(bench, s), s.date).proposed, s.date)).toEqual(dayOf(bench, s.date));
  });

  it('still changes a day that is not logged', () => {
    const changes = runsOf(bench).some((s) => adjust(bench, s.date).diff.days[0]?.date === s.date);
    expect(changes).toBe(true);
  });
});

describe('easing back in', () => {
  const late = runsOf(bench).filter((r) => r.date >= addDays(bench.request.startDate, 14));

  it('keeps the day of a skipped run', () => {
    for (const s of late) {
      const { proposed } = easeBackIn(skipped(bench, s), s.date);
      expect(dayOf(proposed, s.date)).toEqual(dayOf(bench, s.date));
      expect(proposed.log).toHaveLength(1);
    }
  });

  it('counts a run waiting for its speeds as the last run done', () => {
    const [s] = late as [RunSession];
    const tomorrow = addDays(s.date, 1);
    expect(missedSuggestion(bench, tomorrow)).toBeDefined();
    expect(missedSuggestion(bench, tomorrow, [s.id])).toBeUndefined();
    expect(refusal(() => easeBackIn(bench, tomorrow, [s.id]))).toBe('plan');
    expect(refusal(() => dismissMissedSuggestion(bench, tomorrow, [s.id]))).toBe('plan');
  });
});

describe('a new race result', () => {
  const result = { distanceM: 5000, timeS: 1500, date: '2026-11-20' } as const;

  // A run done the day before its planned Monday is logged on that Monday
  const early = runsOf(bench).filter((s) => s.date === mondayOf(s.date));

  it.each(adjustments)('after %s keeps a run logged ahead of its day', (_, adjust) => {
    expect(early.length).toBeGreaterThan(0);
    for (const s of early) {
      const sunday = addDays(s.date, -1);
      const plan = logged(bench, s);
      const adjusted = adjust(plan, s.date).proposed;
      const { proposed } = recalibrate(adjusted, result, sunday);
      expect(dayOf(proposed, s.date)).toEqual(dayOf(bench, s.date));
      expect(proposed.log).toEqual(plan.log);

      const waiting = recalibrate(adjust(bench, s.date, [s.id]).proposed, result, sunday, [s.id]);
      expect(dayOf(waiting.proposed, s.date)).toEqual(dayOf(bench, s.date));
    }
  });

  it('changes the weeks after the last logged run', () => {
    const [s] = early as [RunSession];
    const { diff } = recalibrate(logged(bench, s), result, addDays(s.date, -1));
    expect(diff.days.length).toBeGreaterThan(0);
    expect(diff.days.every((d) => d.date >= addDays(s.date, 7))).toBe(true);
  });

  it('is refused when no week is left after the last logged run', () => {
    const last = bench.weeks
      .flatMap((w) => w.sessions)
      .filter((s): s is RunSession => s.kind === 'run')
      .at(-1) as RunSession;
    expect(refusal(() => recalibrate(logged(bench, last), result))).toBe('notBefore');
  });
});

describe('a lasting change', () => {
  const monday = bench.weeks[3]?.startDate as IsoDate;
  const inWeek = runsOf(bench).find((s) => s.date >= monday) as RunSession;
  const days = runDaysOn(bench, monday);
  const changes: [string, (plan: Plan, from: IsoDate, waiting?: readonly string[]) => Proposal][] =
    [
      [
        'days',
        (plan, from, waiting) =>
          changeDays(
            plan,
            { from, days: { ...days, runsPerWeek: days.runsPerWeek - 1 } },
            monday,
            waiting,
          ),
      ],
      [
        'style',
        (plan, from, waiting) =>
          changeStyle(
            plan,
            { from, style: { volume: 'steady', difficulty: 'comfortable' } },
            monday,
            waiting,
          ),
      ],
      ['unit', (plan, from, waiting) => changeUnit(plan, { from, unit: 'mi' }, monday, waiting)],
    ];

  it.each(changes)('of the %s starts after the week of a logged run', (_, change) => {
    const plan = logged(bench, inWeek);
    expect(inWeek.date < addDays(monday, 7)).toBe(true);
    expect(refusal(() => change(plan, monday))).toBe('change.from');
    expect(change(plan, addDays(monday, 7)).proposed.log).toEqual(plan.log);
  });

  it.each(changes)('of the %s starts after the week of a waiting run', (_, change) => {
    expect(refusal(() => change(bench, monday, [inWeek.id]))).toBe('change.from');
    expect(refusal(() => change(bench, addDays(monday, 7), [inWeek.id]))).toBeUndefined();
  });

  it.each(changes)('of the %s starts this week without a logged run in it', (_, change) => {
    expect(refusal(() => change(bench, monday))).toBeUndefined();
  });
});

describe('a tune-up', () => {
  const race = (date: IsoDate) => ({ date, distanceM: 5000, name: 'Parkrun' });
  const fits = runsOf(bench).filter(
    (s) => refusal(() => addTuneUp(bench, race(s.date), s.date)) === undefined,
  );

  it('is refused on the day of a logged or waiting run', () => {
    expect(fits.length).toBeGreaterThan(0);
    for (const s of fits) {
      expect(refusal(() => addTuneUp(logged(bench, s), race(s.date), s.date))).toBe('race.date');
      expect(refusal(() => addTuneUp(bench, race(s.date), s.date, [s.id]))).toBe('race.date');
    }
  });

  it('takes the day of a skipped run, and the day after a skipped hard run', () => {
    for (const s of fits) {
      expect(refusal(() => addTuneUp(skipped(bench, s), race(s.date), s.date))).toBeUndefined();
    }
    for (const s of runsOf(bench)) {
      const tomorrow = race(addDays(s.date, 1));
      if (refusal(() => addTuneUp(bench, tomorrow, s.date)) !== undefined) continue;
      expect(refusal(() => addTuneUp(skipped(bench, s), tomorrow, s.date))).toBeUndefined();
    }
  });

  it('is refused the day after a hard run waiting for its speeds', () => {
    const refused = runsOf(bench).filter((s) => {
      const tomorrow = race(addDays(s.date, 1));
      return (
        refusal(() => addTuneUp(bench, tomorrow, s.date)) === undefined &&
        refusal(() => addTuneUp(bench, tomorrow, s.date, [s.id])) === 'race.date'
      );
    });
    expect(refused.length).toBeGreaterThan(0);
  });

  it('tomorrow keeps the run logged today, or is refused after a hard one', () => {
    let kept = 0;
    let refused = 0;
    for (const s of runsOf(bench)) {
      const tomorrow = race(addDays(s.date, 1));
      if (refusal(() => addTuneUp(bench, tomorrow, s.date)) !== undefined) continue;
      const plan = logged(bench, s);
      if (refusal(() => addTuneUp(plan, tomorrow, s.date)) === 'race.date') {
        refused++;
        continue;
      }
      const { proposed } = addTuneUp(plan, tomorrow, s.date);
      expect(dayOf(proposed, s.date)).toEqual(dayOf(bench, s.date));
      expect(proposed.log).toEqual(plan.log);
      kept++;
    }
    expect(kept).toBeGreaterThan(0);
    expect(refused).toBeGreaterThan(0);
  });
});
