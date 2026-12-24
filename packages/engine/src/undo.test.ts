import { easeOff, goAway } from './adjust.js';
import { checkPlan } from './checks.js';
import { atAltitude } from './conditions.js';
import { addDays, mondayOf, WEEKDAYS } from './dates.js';
import { changeDays } from './days.js';
import { InvalidRequestError } from './errors.js';
import { benchmarkRequest } from './fixtures/requests.js';
import { RUNNERS } from './fixtures/runners.js';
import { marksOf } from './fixtures/weeks.js';
import { generatePlan } from './generate.js';
import { linkRun, unlinkLog } from './linkrun.js';
import { countsForPaceCheck, logSession, pacedReps } from './log.js';
import { addActivity } from './plannedactivity.js';
import {
  extendPlan,
  lastDay,
  moveSession,
  plannedId,
  recalibrate,
  repeatWeek,
} from './operations.js';
import { runDaysOn, styleOn, unitOn } from './records.js';
import { changeStyle } from './restyle.js';
import { changeUnit } from './reunit.js';
import { shortenLimits, shortenSession } from './shorten.js';
import { addTuneUp } from './tuneup.js';
import type { IsoDate, Plan, PlanRequest, Proposal, RunSession, Session, Week } from './types.js';
import { undoPlan } from './undo.js';

const bench = generatePlan(benchmarkRequest());
const plans = [
  bench,
  generatePlan(RUNNERS.half205Hilly as PlanRequest),
  generatePlan(RUNNERS.baseOpenEnded as PlanRequest),
];

const runsOf = (plan: Plan): RunSession[] =>
  plan.weeks.flatMap((w) => w.sessions).filter((s): s is RunSession => s.kind === 'run');
const onDay = (plan: Plan, date: IsoDate): Session[] =>
  plan.weeks.flatMap((w) => w.sessions).filter((s) => s.date === date);
const after = (plan: Plan, date: IsoDate): Session[] =>
  plan.weeks.flatMap((w) => w.sessions).filter((s) => s.date > date);
// The reasons may name the change that was undone
const content = (sessions: readonly Session[]) => sessions.map((s) => ({ ...s, why: [] }));

function run(plan: Plan, s: RunSession): Plan {
  const repKph = countsForPaceCheck(s) ? pacedReps(s, 'km').map((r) => r.plannedKph) : [];
  return logSession(
    plan,
    {
      sessionId: s.id,
      date: s.date,
      status: 'done',
      where: 'treadmill',
      effort: 5,
      ...(repKph.length > 0 && { repKph }),
    },
    s.date,
  );
}

const attempt = (fn: () => Proposal): Plan | undefined => {
  try {
    return fn().proposed;
  } catch (e) {
    if (e instanceof InvalidRequestError) return undefined;
    throw e;
  }
};

// Each change from a day; a lasting change starts on the Monday of that day
const changes: [string, (plan: Plan, day: IsoDate) => Proposal][] = [
  [
    'trip without running',
    (p, d) => goAway(p, { start: d, end: addDays(d, 3), running: 'none' }, d),
  ],
  [
    'trip with easy runs',
    (p, d) => goAway(p, { start: d, end: addDays(d, 5), running: 'easy' }, d),
  ],
  ['easing', (p, d) => easeOff(p, { start: d, days: 7 }, d)],
  ['tune-up', (p, d) => addTuneUp(p, { date: addDays(d, 2), distanceM: 5000, name: 'Race' }, d)],
  [
    'days change',
    (p, d) => {
      const days = runDaysOn(p, mondayOf(d));
      const all = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
      const free = all.filter((x) => x !== days.longRunDay && !days.availableDays.includes(x));
      return changeDays(
        p,
        {
          from: mondayOf(d),
          days: {
            ...days,
            availableDays: [...free, days.longRunDay],
            runsPerWeek: Math.min(days.runsPerWeek, free.length + 1),
          },
        },
        mondayOf(d),
      );
    },
  ],
  [
    'style change',
    (p, d) => {
      const { volume, difficulty } = styleOn(p, mondayOf(d));
      const next = {
        volume: volume === 'steady' ? 'progressive' : 'steady',
        difficulty: difficulty === 'comfortable' ? 'challenging' : 'comfortable',
      } as const;
      return changeStyle(p, { from: mondayOf(d), style: next }, mondayOf(d));
    },
  ],
  ['unit change', (p, d) => changeUnit(p, { from: mondayOf(d), unit: 'mi' }, mondayOf(d))],
];

describe.each(changes)('undoing a %s', (_, change) => {
  it('without a run since gives back the old plan', () => {
    for (const plan of plans) {
      for (const day of runsOf(plan).map((s) => s.date)) {
        const changed = attempt(() => change(plan, day));
        if (changed) expect(undoPlan(plan, changed)).toEqual(plan);
      }
    }
  });

  it('keeps every run done since as it was and gives back later weeks', () => {
    let tried = 0;
    for (const plan of plans) {
      for (const day of runsOf(plan).map((s) => s.date)) {
        const changed = attempt(() => change(plan, day));
        if (!changed) continue;
        const since = runsOf(changed).filter((s) => s.date >= day);
        for (const count of [1, 2, 3]) {
          const done = since.slice(0, count);
          const last = done.at(-1);
          if (!last || done.length < count) continue;
          const current = done.reduce(run, changed);
          const undone = undoPlan(plan, current);
          tried++;
          expect(undone.log).toEqual(current.log);
          for (const s of done) {
            const kept = runsOf(undone).filter((r) => r.id === s.id);
            expect(content(kept)).toEqual(content([s]));
          }
          expect(() => checkPlan(undone)).not.toThrow();
          const settled = addDays(mondayOf(last.date), 13);
          expect(content(after(undone, settled))).toEqual(content(after(plan, settled)));
        }
      }
    }
    expect(tried).toBeGreaterThan(50);
  });
});

describe('undoing', () => {
  const [first, second] = runsOf(bench).filter((s) => s.quality) as [RunSession, RunSession];
  const eased = easeOff(bench, { start: first.date, days: 7 }, first.date).proposed;

  it('gives back the rest of the week after an eased run', () => {
    const s = runsOf(eased).find((r) => r.id === first.id) as RunSession;
    const undone = undoPlan(bench, run(eased, s));
    expect(content(onDay(undone, first.date))).toEqual(content(onDay(eased, first.date)));
    expect(content(after(undone, first.date))).toEqual(content(after(bench, first.date)));
    expect(undone.adjustments).toBeUndefined();
  });

  it('keeps the day of a run waiting for its speeds', () => {
    const undone = undoPlan(bench, eased, [first.id]);
    expect(content(onDay(undone, first.date))).toEqual(content(onDay(eased, first.date)));
    expect(content(after(undone, first.date))).toEqual(content(after(bench, first.date)));
  });

  it('gives back the workout of a skipped run, with the skip', () => {
    const skipped = logSession(
      eased,
      { sessionId: first.id, date: first.date, status: 'skipped', skipReason: 'ill' },
      first.date,
    );
    const undone = undoPlan(bench, skipped);
    expect(undone.weeks).toEqual(bench.weeks);
    expect(undone.log).toEqual(skipped.log);
  });

  it('returns a run that was only moved to its planned day', () => {
    const to = addDays(second.date, -1);
    const moved = moveSession(bench, second.id, to).proposed;
    const s = runsOf(moved).find((r) => plannedId(r) === second.id) as RunSession;
    const undone = undoPlan(bench, run(moved, s));
    expect(undone.weeks).toEqual(bench.weeks);
    expect(undone.log?.map((l) => l.sessionId)).toEqual([second.id]);
  });

  it('keeps every session and log when a move and another change share a week', () => {
    const idsOf = (p: Plan) => p.weeks.flatMap((w) => w.sessions).map(plannedId);
    const loggedIds = (p: Plan) =>
      (p.log ?? [])
        .map((l) => plannedId(runsOf(p).find((s) => s.id === l.sessionId) as RunSession))
        .sort();
    const lost: string[] = [];
    let tried = 0;
    for (const plan of plans.slice(0, 2)) {
      for (const week of plan.weeks.slice(2, 4)) {
        const day = week.startDate;
        for (const [name, change] of changes) {
          for (const s of week.sessions) {
            for (let i = 0; i < 7; i++) {
              const move = (p: Plan) => moveSession(p, s.id, addDays(day, i));
              const orders = {
                'move first': [move, (p: Plan) => change(p, day)],
                'move last': [(p: Plan) => change(p, day), move],
              };
              for (const [order, [one, two]] of Object.entries(orders)) {
                const first = one && attempt(() => one(plan));
                const changed = first && two && attempt(() => two(first));
                if (!changed) continue;
                const since = runsOf(changed).filter((r) => r.date >= day);
                for (const count of [1, 3]) {
                  const current = since.slice(0, count).reduce(run, changed);
                  const undone = undoPlan(plan, current);
                  tried++;
                  const had = new Set(idsOf(current));
                  const got = new Set(idsOf(undone));
                  const gone = idsOf(plan).filter((id) => had.has(id) && !got.has(id));
                  if (gone.length > 0 || loggedIds(undone).join() !== loggedIds(current).join()) {
                    lost.push(`${name}, ${order}, ${s.id} to day ${i}, ${count} done`);
                  }
                }
              }
            }
          }
        }
      }
    }
    expect(tried).toBeGreaterThan(500);
    expect(lost).toEqual([]);
  }, 30_000);

  it.each([true, false])(
    'keeps the runs of weeks an open-ended base has grown since (changed run done: %s)',
    (ranEased) => {
      const base = plans[2] as Plan;
      const day = (base.weeks[8] as Week).startDate;
      const eased = easeOff(base, { start: day, days: 7 }, day).proposed;
      const grown = extendPlan(eased).proposed;
      const until = addDays(lastDay(base), 14);
      const current = runsOf(grown)
        .filter((s) => s.date <= until && (ranEased || mondayOf(s.date) !== day))
        .reduce(run, grown);
      const undone = undoPlan(base, current);
      expect(undone.log).toEqual(current.log);
      expect(lastDay(undone)).toBe(lastDay(current));
      expect(() => checkPlan(undone)).not.toThrow();
    },
  );

  it('gives back a strength session moved onto the day of a run', () => {
    const plan = generatePlan(RUNNERS.half205Hilly as PlanRequest);
    const strength = plan.weeks.flatMap((w) => w.sessions).filter((s) => s.kind === 'strength');
    let tried = 0;
    for (const s of strength) {
      for (const r of runsOf(plan).filter((x) => mondayOf(x.date) === mondayOf(s.date))) {
        const moved = attempt(() => moveSession(plan, s.id, r.date));
        if (!moved) continue;
        tried++;
        const current = run(moved, r);
        const undone = undoPlan(plan, current);
        expect(undone.weeks).toEqual(plan.weeks);
        expect(undone.log).toEqual(current.log);
      }
    }
    expect(tried).toBeGreaterThan(0);
  });

  it('gives an unlinked run the paces for the altitude of its day', () => {
    const s = runsOf(bench).filter(countsForPaceCheck)[4] as RunSession;
    const recorded = { id: 'R1', date: s.date, location: 'outdoor' } as const;
    const { plan: linked } = linkRun(bench, s.id, recorded, s.date);
    const stay = { window: { start: s.date, days: 7 }, metres: 2000 };
    const high = atAltitude(linked, stay, s.date).proposed;
    const later = runsOf(high).find((r) => r.date > s.date) as RunSession;
    const limits = shortenLimits(high, later.id, s.date);
    if (!limits) throw new Error('expected a run to shorten');
    const target = { seconds: Math.round((limits.minS + limits.currentS) / 2) };
    const shorter = shortenSession(high, later.id, target, s.date).proposed;
    const undone = undoPlan(high, unlinkLog(shorter, 'R1'));
    expect(() => checkPlan(undone)).not.toThrow();
    expect(undone).toEqual(atAltitude(bench, stay, s.date).proposed);
  });

  it('a unit change keeps miles for the weeks that stay and km from the next Monday', () => {
    const monday = mondayOf(addDays(first.date, 7));
    const miles = changeUnit(bench, { from: monday, unit: 'mi' }, monday).proposed;
    const s = runsOf(miles).find((r) => r.date >= monday) as RunSession;
    const undone = undoPlan(bench, run(miles, s));
    expect(unitOn(undone, addDays(monday, 14))).toBe('km');
    expect(content(after(undone, addDays(monday, 13)))).toEqual(
      content(after(bench, addDays(monday, 13))),
    );
  });
});

describe('undoing around a run that crossed a week', () => {
  const today = '2026-12-01';
  const [monday, sunday] = ['2026-12-07', '2026-12-06'] as const;
  const runOn = (p: Plan, date: IsoDate) => runsOf(p).find((s) => s.date === date) as RunSession;
  const crossed = (p: Plan, from: IsoDate, to: IsoDate): Plan =>
    moveSession(p, runOn(p, from).id, to).proposed;
  const plannedIds = (p: Plan) => p.weeks.flatMap((w) => w.sessions).map(plannedId);
  const weekOf = (p: Plan, index: number) => p.weeks.find((w) => w.index === index) as Week;
  // Week 3's long run on the Sunday of week 2
  const longOnSunday = crossed(bench, monday, sunday);

  it('undo of the move gives the plan from before', () => {
    expect(undoPlan(bench, longOnSunday)).toEqual(bench);
  });

  it('undo of the move takes the done run and its log back to its planned day', () => {
    const undone = undoPlan(bench, run(longOnSunday, runOn(longOnSunday, sunday)));
    expect(undone.weeks).toEqual(bench.weeks);
    expect(undone.log).toMatchObject([{ sessionId: runOn(bench, monday).id, date: monday }]);
  });

  it('undo of a later pace change keeps a done run on the Sunday it was run', () => {
    const result = { distanceM: 10000, timeS: 2990, date: today } as const;
    const faster = crossed(recalibrate(bench, result).proposed, monday, sunday);
    const current = run(faster, runOn(faster, sunday));
    const undone = undoPlan(bench, current);
    expect(content([runOn(undone, sunday)])).toEqual(content([runOn(faster, sunday)]));
    expect(undone.log).toEqual(current.log);
    expect(plannedIds(undone).sort()).toEqual(plannedIds(bench).sort());
    expect(content(weekOf(undone, 3).sessions)).toEqual(content(weekOf(longOnSunday, 3).sessions));
    expect(content(after(undone, '2026-12-13'))).toEqual(content(after(bench, '2026-12-13')));
  });

  const shortened = (p: Plan, date: IsoDate): Plan =>
    shortenSession(p, runOn(p, date).id, { seconds: 2600 }, today).proposed;

  it.each<[string, Plan, (p: Plan) => Plan]>([
    ['before the shortening', longOnSunday, (p) => shortened(p, sunday)],
    ['after it', bench, (p) => crossed(shortened(p, monday), monday, sunday)],
  ])(
    'the week a done, shortened run was planned in stays marked, moved %s',
    (_, before, change) => {
      const current = change(before);
      const undone = undoPlan(before, run(current, runOn(current, sunday)));
      expect(marksOf(undone)).toMatchObject({ 3: 'shortened' });
      expect(content(after(undone, sunday))).toEqual(content(after(longOnSunday, sunday)));
    },
  );

  it('the week before stays marked when its run was shortened and done a week later', () => {
    const later = crossed(bench, '2026-11-30', '2026-12-09');
    const current = shortened(later, '2026-12-09');
    const undone = undoPlan(later, run(current, runOn(current, '2026-12-09')));
    expect(marksOf(undone)).toEqual({ 2: 'shortened', 3: 'shortened' });
    expect(content(after(undone, '2026-12-09'))).toEqual(content(after(later, '2026-12-09')));
  });

  it('the week of a run that a trip removed stays marked when an eased run is done', () => {
    const saturday = '2026-12-05';
    // The long run on Friday, before Saturday's easy run
    const longOnFriday = crossed(bench, monday, '2026-12-04');
    const trip = { start: '2026-11-25', end: '2026-12-04', running: 'none' } as const;
    const current = goAway(longOnFriday, trip, trip.start).proposed;
    const undone = undoPlan(longOnFriday, run(current, runOn(current, saturday)));
    expect(marksOf(undone)).toMatchObject({ 3: 'away' });
    expect(content(after(undone, saturday))).toEqual(content(after(longOnFriday, saturday)));
  });

  it('a week that lost nothing gets no mark', () => {
    const { proposed } = easeOff(longOnSunday, { start: '2026-12-04', days: 6 }, today);
    const saturday = '2026-12-05';
    const undone = undoPlan(longOnSunday, run(proposed, runOn(proposed, saturday)));
    expect(marksOf(undone)).toEqual({ 2: 'easing' });
  });

  it('an undone easing leaves no mark on the week of a run done before it', () => {
    const eased = easeOff(bench, { start: '2026-12-08', days: 4 }, today).proposed;
    const result = { distanceM: 10000, timeS: 2990, date: today } as const;
    const current = crossed(recalibrate(eased, result).proposed, monday, sunday);
    expect(marksOf(current)).toEqual({ 3: 'easing' });
    const undone = undoPlan(bench, run(current, runOn(current, sunday)));
    expect(runOn(undone, sunday)).toBeDefined();
    expect(marksOf(undone)).toEqual({});
  });
});

describe('undoing a planned activity', () => {
  const hike = { date: '2026-12-20', type: 'hike', minutes: 240 } as const;
  const records = (p: Plan) => (p.adjustments ?? []).filter((r) => r.kind === 'activity');
  const activities = (p: Plan) =>
    p.weeks.flatMap((w) => w.sessions).filter((s) => s.kind === 'activity');

  it('undoPlan after addActivity restores the run and drops the activity', () => {
    const added = addActivity(bench, hike, '2026-12-11').proposed;
    const undone = undoPlan(bench, added);
    expect(content(undone.weeks.flatMap((w) => w.sessions))).toEqual(
      content(bench.weeks.flatMap((w) => w.sessions)),
    );
    expect(records(undone)).toEqual([]);
  });

  it('keeps an activity with its record when a later change is undone around a done run', () => {
    const added = addActivity(bench, hike, '2026-12-11').proposed;
    const first = runsOf(added).find((r) => r.date >= '2026-12-14') as RunSession;
    const done = run(added, first);
    const changed = changeUnit(done, { from: '2026-12-28', unit: 'mi' }, '2026-12-17').proposed;
    const undone = undoPlan(done, changed, []);
    expect(activities(undone).map((s) => s.id)).toEqual(['2026-12-20-activity-0']);
    expect(records(undone)).toHaveLength(1);
    expect(() => checkPlan(undone)).not.toThrow();
  });

  it('keeps the records in the order they were made', () => {
    const added = addActivity(bench, hike, '2026-12-11').proposed;
    const away = goAway(
      added,
      { start: '2027-01-05', end: '2027-01-07', running: 'none' },
      '2026-12-11',
    ).proposed;
    const changed = changeUnit(away, { from: '2026-12-14', unit: 'mi' }, '2026-12-14').proposed;
    const first = runsOf(changed).find((r) => r.date >= '2026-12-14') as RunSession;
    const undone = undoPlan(away, run(changed, first), []);
    expect((undone.adjustments ?? []).map((r) => r.kind)).toEqual(['activity', 'away']);
    expect(() => checkPlan(undone)).not.toThrow();
  });

  it('keeps the activity and its record when the run shortened for it is done', () => {
    const marathon = generatePlan(RUNNERS.marathon315 as PlanRequest);
    const added = addActivity(
      marathon,
      { date: '2026-12-26', type: 'hike', minutes: 240 },
      '2026-12-25',
    ).proposed;
    const shortened = runsOf(added).find((r) => r.date === '2026-12-27') as RunSession;
    const done = run(added, shortened);
    const undone = undoPlan(marathon, done, []);
    expect(activities(undone).map((s) => s.id)).toEqual(['2026-12-26-activity-0']);
    expect(records(undone)).toHaveLength(1);
    expect(runsOf(undone).find((r) => r.id === shortened.id)).toEqual(shortened);
    expect(() => checkPlan(undone)).not.toThrow();
  });
});

describe('undo after a run that crossed a week took the planned day of another', () => {
  const sunday = '2026-12-13';
  const from = '2026-12-14';
  const moved = moveSession(bench, '2026-12-14-run-1', sunday).proposed;
  const long = onDay(moved, sunday).find((s) => s.kind === 'run') as RunSession;
  const days = runDaysOn(moved, from);
  const change = { from, days: { ...days, longRunDay: 'thu' } } as const;
  const logOf = (sessionId: string, date: IsoDate) =>
    ({ sessionId, date, status: 'done', effort: 5 }) as const;
  const isDone = (p: Plan) => logSession(p, logOf(long.id, sunday), sunday);

  it.each<[string, (p: Plan) => Plan, readonly string[]]>([
    ['is done', isDone, []],
    ['waits for its treadmill speeds', (p) => p, [long.id]],
  ])('gives the weeks back when the run %s', (_, ran, waiting) => {
    const before = ran(moved);
    const changed = changeDays(before, change, sunday, waiting).proposed;
    const now = onDay(changed, sunday).find((s) => s.kind === 'run') as Session;
    expect(plannedId(now)).not.toBe(plannedId(long));

    const undone = undoPlan(before, changed, waiting);
    expect(undone.weeks).toEqual(moved.weeks);
    expect(undone.log).toEqual(before.log);

    const further = undoPlan(bench, changed, waiting, [before]);
    expect(further.weeks).toEqual(bench.weeks);
    expect(further.log?.map((l) => l.sessionId)).toEqual(before.log && ['2026-12-14-run-1']);
  });

  it('follows the run through a move made after the change', () => {
    const changed = changeDays(moved, change, '2026-12-12').proposed;
    const again = moveSession(changed, long.id, '2026-12-12').proposed;
    const saturday = onDay(again, '2026-12-12').find((s) => s.kind === 'run') as RunSession;
    const ran = logSession(again, logOf(saturday.id, saturday.date), saturday.date);
    expect(undoPlan(moved, ran, [], [changed]).weeks).toEqual(moved.weeks);
    expect(undoPlan(bench, ran, [], [changed, moved]).weeks).toEqual(bench.weeks);
  });

  it('keeps both logs when the run now on its old day is done too', () => {
    const changed = changeDays(isDone(moved), change, sunday).proposed;
    const monday = onDay(changed, from).find((s) => s.kind === 'run') as RunSession;
    const ran = logSession(changed, logOf(monday.id, from), from);
    for (const undone of [undoPlan(moved, ran), undoPlan(bench, ran, [], [moved])]) {
      expect(() => checkPlan(undone)).not.toThrow();
      expect(undone.log).toHaveLength(2);
      expect(runsOf(undone)).toHaveLength(runsOf(bench).length);
    }
  });

  it('keeps both logs when two changes put the same workout on its old day', () => {
    const start = '2026-11-30';
    const out = moveSession(bench, '2026-12-01-run-1', '2026-11-29').proposed;
    const before = logSession(out, logOf('2026-11-29-run-1', '2026-11-29'), start);
    const usual = runDaysOn(before, start);
    const tuesday = { from: start, days: { ...usual, longRunDay: 'tue' } } as const;
    const once = changeDays(before, tuesday, start).proposed;
    const everyDay = { ...usual, availableDays: WEEKDAYS, longRunDay: 'wed' } as const;
    const twice = changeDays(once, { from: start, days: everyDay }, start).proposed;
    const ran = logSession(twice, logOf('2026-12-01-run-1', '2026-12-01'), '2026-12-01');
    for (const undone of [
      undoPlan(before, ran, [], [once]),
      undoPlan(bench, ran, [], [once, before]),
    ]) {
      expect(undone.log?.map((l) => l.sessionId)).toEqual(['2026-11-29-run-1', '2026-12-01-run-1']);
      expect(() => checkPlan(undone)).not.toThrow();
    }
  });
});

it('leaves a done run on its day when it was swapped with its twin of a repeated week', () => {
  const base = RUNNERS.runWalkFirstTimer as PlanRequest;
  const days = { availableDays: ['tue', 'thu', 'sun'], longRunDay: 'sun', runsPerWeek: 3 } as const;
  const plan = generatePlan({ ...base, runner: { ...base.runner, ...days } });
  const runOn = (p: Plan, date: IsoDate) =>
    p.weeks.flatMap((w) => w.sessions).find((s) => s.kind === 'run' && s.date === date) as Session;
  const move = (p: Plan, from: IsoDate, to: IsoDate) =>
    moveSession(p, runOn(p, from).id, to).proposed;

  const moved = move(plan, '2026-12-15', '2026-12-25');
  const repeated = repeatWeek(moved, 1).proposed;
  const swapped = move(repeated, '2026-12-22', '2027-01-01');
  const { id, date } = runOn(swapped, '2027-01-01');
  const done = logSession(swapped, { sessionId: id, date, status: 'done', effort: 3 }, date);

  for (const undone of [
    undoPlan(plan, done, [], [repeated, moved]),
    undoPlan(moved, done, [], [repeated]),
  ]) {
    expect(undone.log).toMatchObject([{ date: '2027-01-01' }]);
  }
});

describe('undoing a repeated week after a run of the next week was done in it', () => {
  const plan = generatePlan(RUNNERS.runWalkFirstTimer as PlanRequest);
  const weekOf = (index: number) => plan.weeks.find((w) => w.index === index) as Week;
  const sunday = addDays(weekOf(2).startDate, 6);
  const runs = (p: Plan) => p.weeks.flatMap((w) => w.sessions).filter((s) => s.kind === 'run');
  const next = weekOf(3).sessions.filter((s) => s.kind === 'run');

  // Any run of the next week, done on the Sunday of the week that is repeated
  const doneOn = (run: Session): Plan => {
    const moved = moveSession(plan, run.id, sunday).proposed;
    const { id, date } = runs(moved).find((s) => s.date === sunday) as Session;
    return logSession(moved, { sessionId: id, date, status: 'done', effort: 3 }, date);
  };

  it.each(next.map((s) => [s.date, s] as const))('gives the plan back: run of %s', (_, run) => {
    const before = doneOn(run);
    expect(undoPlan(before, repeatWeek(before, 2).proposed)).toEqual(before);
  });

  it('gives the plan back when the week was repeated twice', () => {
    const before = doneOn(next[0] as Session);
    const once = repeatWeek(before, 2).proposed;
    const twice = repeatWeek(once, 2).proposed;
    expect(undoPlan(once, twice)).toEqual(once);
    expect(undoPlan(before, twice, [], [once])).toEqual(before);
  });
});
