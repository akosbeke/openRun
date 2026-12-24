import {
  WEEKDAYS,
  checkActivityRecord,
  moveDays,
  pacedReps,
  paceCheck,
  plannedId,
  weekdayOf,
} from '@plansays/engine';
import type { DistanceUnit, IsoDate, Plan, RunSession, Session } from '@plansays/engine';
import { addDays, localToday, sessionsOn, weekOn } from '../lib/dates';
import { BASE_PLAN_ID, RACE_PLAN_ID, buildExample } from './example';

const built = new Map<string, ReturnType<typeof buildExample>>();
function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error('Missing in the example');
  return value;
}

function example(today: IsoDate, unit: DistanceUnit = 'km') {
  const key = `${process.env.TZ} ${today} ${unit}`;
  const found = built.get(key) ?? buildExample({ today, unit });
  built.set(key, found);
  return found;
}

const planOf = (today: IsoDate, unit?: DistanceUnit): Plan =>
  must(example(today, unit).doc.chain).current.plan;
const sessionsOf = (plan: Plan): Session[] => plan.weeks.flatMap((w) => w.sessions);
const pastRuns = (plan: Plan, today: IsoDate): RunSession[] =>
  sessionsOf(plan).filter((s): s is RunSession => s.kind === 'run' && s.date < today);
const logOf = (plan: Plan, id: string) => plan.log?.find((l) => l.sessionId === id);

// Every weekday twice
const DAYS = Array.from({ length: 14 }, (_, i) => addDays('2026-12-21', i));

describe.each<DistanceUnit>(['km', 'mi'])('the example in %s', (unit) => {
  describe.each(DAYS)('made on %s', (today) => {
    it('is halfway through the race plan, with a run today that is not done', () => {
      const { doc } = example(today, unit);
      const plan = planOf(today, unit);
      const monday = must(weekOn(plan, today)).startDate;
      expect(must(doc.chain).currentId).toBe(RACE_PLAN_ID);
      expect(doc.unit).toBe(unit);
      expect(plan.request.startDate).toBe(addDays(monday, -35));
      expect(plan.request.kind === 'race' && plan.request.race.date).toBe(
        addDays(plan.request.startDate, 69),
      );
      const runs = sessionsOn(plan, today).filter((s) => s.kind === 'run');
      expect(runs).toHaveLength(1);
      expect(logOf(plan, must(runs[0]).id)).toBeUndefined();
    });

    it('has the base plan finished with every run done, and misses one easy run two weeks ago', () => {
      const { doc } = example(today, unit);
      const plan = planOf(today, unit);
      expect(doc.pastPlans.map((p) => [p.id, p.outcome])).toEqual([[BASE_PLAN_ID, 'completed']]);
      const base = must(doc.pastPlans[0]).plan;
      expect(base.weeks).toHaveLength(6);
      const missedOf = (p: Plan) =>
        pastRuns(p, today).filter((s) => {
          const log = logOf(p, s.id);
          return log?.status !== 'done' || log.runId === undefined;
        });
      expect(missedOf(base)).toEqual([]);
      const missed = missedOf(plan);
      expect(missed.map((s) => s.templateId)).toEqual(['easy']);
      const monday = must(weekOn(plan, today)).startDate;
      expect(must(weekOn(plan, must(missed[0]).date)).startDate).toBe(addDays(monday, -14));
    });

    it('ran the latest quality session faster than planned, without a slow-down hint', () => {
      const plan = planOf(today, unit);
      const longRunDay = plan.request.runner.longRunDay;
      const quality = must(
        pastRuns(plan, today)
          .filter((s) => weekdayOf(s.date) !== longRunDay && logOf(plan, s.id)?.repKph)
          .at(-1),
      );
      const average = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;
      expect(average([...must(logOf(plan, quality.id)?.repKph)])).toBeGreaterThan(
        average(pacedReps(quality, unit).map((r) => r.band.maxKph)),
      );
      expect(paceCheck(plan, today)?.suggestion?.direction).not.toBe('down');
    });

    it('has a track for every run, strength activities, and nothing from today on', () => {
      const { doc, tracks } = example(today, unit);
      const plan = planOf(today, unit);
      expect(doc.runs.length).toBeGreaterThan(30);
      expect([...tracks.keys()].sort()).toEqual(doc.runs.map((r) => r.id).sort());
      expect(doc.runs.every((r) => r.hasTrack && r.planned && r.id.includes(today))).toBe(true);
      const pastStrength = [must(doc.pastPlans[0]).plan, plan]
        .flatMap(sessionsOf)
        .filter((s) => s.kind === 'strength' && s.date < today);
      expect(doc.activities.map((a) => a.date).sort()).toEqual(
        [...new Set(pastStrength.map((s) => s.date))].sort(),
      );
      for (const activity of doc.activities) {
        expect(checkActivityRecord(activity)).toEqual(activity);
        expect(activity.type).toBe('strength');
      }
      for (const record of [...doc.runs, ...doc.activities]) {
        expect(record.date < today).toBe(true);
        expect(localToday(new Date(record.start))).toBe(record.date);
      }
      const logs = [must(doc.pastPlans[0]).plan, plan].flatMap((p) => p.log ?? []);
      expect(logs.every((l) => l.date < today)).toBe(true);
      expect(doc.hr).toEqual({ maxHr: 186, restHr: 52 });
    });

    it('has a start time on the next two sessions after today only', () => {
      const { doc } = example(today, unit);
      const [first, second] = sessionsOf(planOf(today, unit)).filter((s) => s.date > today);
      const run = must(first);
      const strength = must(second);
      expect([run.kind, strength.kind]).toEqual(['run', 'strength']);
      const weekend = ['sat', 'sun'].includes(weekdayOf(run.date));
      expect(doc.startTimes).toEqual({
        [plannedId(run)]: weekend ? '09:00' : '06:30',
        [plannedId(strength)]: '18:00',
      });
    });

    it('has a session ahead that can move to another week', () => {
      const plan = planOf(today, unit);
      const { index } = must(weekOn(plan, today));
      const moves = sessionsOf(plan)
        .filter((s) => (s.kind === 'run' || s.kind === 'strength') && s.date >= today)
        .flatMap((s) => {
          const from = must(weekOn(plan, s.date));
          return from.index > index + 1
            ? []
            : moveDays(plan, s.id).filter((day) => day >= today && weekOn(plan, day) !== from);
        });
      expect(moves.length).toBeGreaterThan(0);
    });

    it('fits in browser storage', () => {
      const { doc, tracks } = example(today, unit);
      const size = JSON.stringify(doc).length + [...tracks.values()].join('').length;
      expect(size).toBeLessThan(1_500_000);
    });
  });
});

it('gives the same example for the same input', () => {
  const again = buildExample({ today: '2026-12-23', unit: 'km' });
  expect(again).toEqual(example('2026-12-23'));
});

it('runs on the weekday of today and 2, 4 and 5 days after it', () => {
  const today = '2026-12-23';
  const from = WEEKDAYS.indexOf(weekdayOf(today));
  const day = (offset: number) => WEEKDAYS[(from + offset) % 7];
  const { runner, strength } = planOf(today).request;
  expect(runner.availableDays).toEqual([0, 2, 4, 5].map(day));
  expect(runner.longRunDay).toBe(day(5));
  expect(strength?.availableDays).toEqual([day(2)]);
});

// New Year and the days the clocks change
describe.each([
  ['Europe/Budapest', -60, ['2027-01-01', '2026-03-29', '2026-10-25', '2027-03-28']],
  ['America/New_York', 300, ['2027-01-01', '2026-03-08', '2026-11-01', '2027-03-14']],
])('in %s', (zone, januaryOffset, days) => {
  let before: string | undefined;
  beforeAll(() => {
    before = process.env.TZ;
    process.env.TZ = zone;
  });
  afterAll(() => {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  });

  it.each(days)('dates everything before %s by the local day', (today) => {
    expect(new Date('2027-01-01T12:00').getTimezoneOffset()).toBe(januaryOffset);
    for (const day of [today, addDays(today, 3)]) {
      const { doc } = example(day);
      expect(doc.runs.length).toBeGreaterThan(30);
      for (const record of [...doc.runs, ...doc.activities]) {
        expect(record.date < day).toBe(true);
        expect(localToday(new Date(record.start))).toBe(record.date);
      }
    }
  });
});
