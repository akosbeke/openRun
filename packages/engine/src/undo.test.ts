import { easeOff, goAway } from './adjust.js';
import { checkPlan } from './checks.js';
import { atAltitude } from './conditions.js';
import { addDays, mondayOf } from './dates.js';
import { changeDays } from './days.js';
import { InvalidRequestError } from './errors.js';
import { benchmarkRequest } from './fixtures/requests.js';
import { RUNNERS } from './fixtures/runners.js';
import { generatePlan } from './generate.js';
import { linkRun, unlinkLog } from './linkrun.js';
import { countsForPaceCheck, logSession, pacedReps } from './log.js';
import { addActivity } from './plannedactivity.js';
import { extendPlan, lastDay, moveSession, plannedId } from './operations.js';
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
