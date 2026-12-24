import { describe, expect, it } from 'vitest';
import { checkPlan } from './checks.js';
import { goAway } from './adjust.js';
import { addDays, daysBetween } from './dates.js';
import { changeDays } from './days.js';
import { InvalidRequestError } from './errors.js';
import { benchmarkRequest } from './fixtures/requests.js';
import { RUNNERS } from './fixtures/runners.js';
import { marksOf } from './fixtures/weeks.js';
import { generatePlan } from './generate.js';
import { getTemplate } from './library.js';
import { logSession } from './log.js';
import { activityDone, addActivity, removeActivity } from './plannedactivity.js';
import type { PlannedActivity } from './plannedactivity.js';
import { moveSession } from './operations.js';
import { runDaysOn } from './records.js';
import { changeStyle } from './restyle.js';
import { changeUnit } from './reunit.js';
import { shortenLimits, shortenSession } from './shorten.js';
import { addTuneUp } from './tuneup.js';
import type {
  ActivitySession,
  IsoDate,
  Plan,
  PlanRecord,
  PlanRequest,
  Reason,
  RunSession,
  Session,
} from './types.js';

const bench = generatePlan(benchmarkRequest());
const marathon = generatePlan(RUNNERS.marathon315 as PlanRequest);
const TODAY = '2026-12-18';

const sessions = (p: Plan): Session[] => p.weeks.flatMap((w) => w.sessions);
const runs = (p: Plan): RunSession[] =>
  sessions(p).filter((s): s is RunSession => s.kind === 'run');
const runOn = (p: Plan, date: IsoDate, role: string): RunSession => {
  const run = runs(p).find((s) => s.date === date && getTemplate(s.templateId).role === role);
  if (!run) throw new Error(`no ${role} run on ${date}`);
  return run;
};
const codes = (r: readonly Reason[]): string[] => r.map((x) => x.code);
const hike = (date: IsoDate, minutes = 240): PlannedActivity => ({ date, type: 'hike', minutes });
const rejected = (fn: () => unknown): InvalidRequestError => {
  try {
    fn();
  } catch (e) {
    if (e instanceof InvalidRequestError) return e;
    throw e;
  }
  throw new Error('did not throw');
};

describe('addActivity', () => {
  it('adds a short yoga session and changes nothing else', () => {
    const p = addActivity(bench, { date: '2026-12-20', type: 'yoga', minutes: 30 }, TODAY);
    expect(p.diff.days.map((d) => d.date)).toEqual(['2026-12-20']);
    expect(p.warnings).toEqual([]);
    expect(p.proposed.adjustments).toEqual([
      { kind: 'activity', date: '2026-12-20', type: 'yoga', minutes: 30 },
    ]);
    const added = sessions(p.proposed).find((s) => s.kind === 'activity');
    expect(added).toEqual({
      kind: 'activity',
      id: '2026-12-20-activity-0',
      date: '2026-12-20',
      type: 'yoga',
      minutes: 30,
      why: [{ code: 'PLANNED_ACTIVITY', params: { type: 'yoga' } }],
    });
  });

  it('a 4 h hike the day before the long run moves the long run', () => {
    const before = runOn(bench, '2026-12-21', 'long');
    const p = addActivity(bench, hike('2026-12-20'), TODAY);
    const long = runs(p.proposed).find((s) => s.templateId === before.templateId && s.movedFrom);
    expect(long?.movedFrom).toBe('2026-12-21');
    const gap = daysBetween('2026-12-20', long?.date as IsoDate);
    expect(gap).toBeGreaterThanOrEqual(2);
    expect((long?.date as string) >= '2026-12-21' && (long?.date as string) <= '2026-12-27').toBe(
      true,
    );
    expect(long?.why).toContainEqual({
      code: 'MOVED_FOR_ACTIVITY',
      params: { type: 'hike', date: '2026-12-20' },
    });
    expect(p.warnings).toEqual([]);
    expect(() => checkPlan(p.proposed)).not.toThrow();
  });

  it('shortens the long run when no day can take it', () => {
    const long = runOn(marathon, '2026-12-27', 'long');
    const p = addActivity(marathon, hike('2026-12-26'), '2026-12-25');
    const after = runOn(p.proposed, '2026-12-27', 'long');
    expect(after.estimatedDurationS).toBeLessThan(long.estimatedDurationS * 0.7);
    expect(after.why).toContainEqual({
      code: 'SHORTENED_FOR_ACTIVITY',
      params: { type: 'hike', date: '2026-12-26' },
    });
    expect(p.warnings).toEqual([]);
  });

  it('marks both weeks when it shortens a run that crossed a week', () => {
    const { id } = runOn(marathon, '2027-01-03', 'long');
    const crossed = moveSession(marathon, id, '2026-12-27').proposed;
    const { proposed } = addActivity(crossed, hike('2026-12-26'), '2026-12-25');
    const run = runs(proposed).find((s) => s.movedFrom === '2027-01-03');
    expect(codes(run?.why ?? [])).toContain('SHORTENED_FOR_ACTIVITY');
    expect(marksOf(proposed)).toEqual({ 2: 'shortened', 3: 'shortened' });
  });

  it("keeps the run and warns when it can't be shortened either", () => {
    const limits = shortenLimits(marathon, runOn(marathon, '2026-12-27', 'long').id, '2026-12-25');
    const shortest = shortenSession(
      marathon,
      runOn(marathon, '2026-12-27', 'long').id,
      { seconds: limits?.minS as number },
      '2026-12-25',
    ).proposed;
    const p = addActivity(shortest, hike('2026-12-26'), '2026-12-25');
    expect(runOn(p.proposed, '2026-12-27', 'long')).toEqual(runOn(shortest, '2026-12-27', 'long'));
    expect(p.warnings).toEqual([
      { code: 'ACTIVITY_CLASH_KEPT', params: { type: 'hike', date: '2026-12-26' } },
    ]);
  });

  it('never moves a race; warns ACTIVITY_NEAR_RACE', () => {
    const p = addActivity(bench, hike('2027-01-23'), TODAY);
    const race = sessions(p.proposed).find((s) => s.kind === 'race');
    expect(race?.date).toBe('2027-01-24');
    expect(p.warnings).toEqual([
      { code: 'ACTIVITY_NEAR_RACE', params: { type: 'hike', date: '2027-01-23' } },
    ]);
  });

  it('does not warn about a race the day before the activity', () => {
    const tuned = addTuneUp(
      bench,
      { date: '2026-12-27', distanceM: 5000, name: 'Tune-up 5K' },
      TODAY,
    ).proposed;
    const after = addActivity(tuned, hike('2026-12-28'), TODAY);
    expect(codes(after.warnings)).not.toContain('ACTIVITY_NEAR_RACE');
    const before = addActivity(tuned, hike('2026-12-26'), TODAY);
    expect(codes(before.warnings)).toContain('ACTIVITY_NEAR_RACE');
  });

  it('leaves a clashing run alone when it is already logged', () => {
    const long = runOn(bench, '2026-12-21', 'long');
    const logged = logSession(
      bench,
      { sessionId: long.id, date: long.date, status: 'done', where: 'outdoors', effort: 4 },
      '2026-12-21',
    );
    const p = addActivity(logged, hike('2026-12-20'), TODAY);
    expect(runOn(p.proposed, '2026-12-21', 'long')).toEqual(runOn(logged, '2026-12-21', 'long'));
    expect(p.warnings).toEqual([]);
  });

  it('leaves a clashing run alone when it is done and waiting for import', () => {
    const quality = runOn(bench, '2026-12-24', 'quality');
    const p = addActivity(bench, hike('2026-12-25'), '2026-12-24', [quality.id]);
    expect(runOn(p.proposed, '2026-12-24', 'quality')).toEqual(quality);
    const moved = addActivity(bench, hike('2026-12-25'), '2026-12-24');
    expect(runs(moved.proposed).find((s) => s.movedFrom === '2026-12-24')).toBeDefined();
  });

  it('prefers an available day away from other hard runs', () => {
    const p = addActivity(bench, hike('2026-12-29'), '2026-12-28');
    const long = runs(p.proposed).find((s) => s.movedFrom === '2026-12-28');
    expect(long?.date).toBe('2027-01-02');
    const why = codes(long?.why ?? []);
    expect(why).toContain('MOVED_FOR_ACTIVITY');
    expect(why).not.toContain('MOVED_RUN_UNAVAILABLE');
    expect(why).not.toContain('MOVED_HARD_ADJACENT');
    expect(codes(p.warnings)).toEqual([]);
  });

  it('moves two clashing runs, the day before and the day after', () => {
    const p = addActivity(bench, hike('2027-01-08'), TODAY);
    const moved = runs(p.proposed).filter((s) => s.movedFrom !== undefined);
    expect(moved.map((s) => s.movedFrom)).toEqual(['2027-01-07', '2027-01-09']);
    for (const run of moved) expect(codes(run.why)).toContain('MOVED_FOR_ACTIVITY');
  });

  it('never moves a run onto or next to another planned activity that clashes with it', () => {
    const first = addActivity(bench, hike('2026-12-30'), TODAY).proposed;
    const p = addActivity(first, hike('2026-12-27'), TODAY);
    const long = runs(p.proposed).find((s) => s.movedFrom === '2026-12-28');
    expect(long).toBeDefined();
    for (const date of ['2026-12-27', '2026-12-30']) {
      expect(Math.abs(daysBetween(date, long?.date as IsoDate))).toBeGreaterThanOrEqual(2);
    }
  });

  it('a week of skiing leaves no hard run beside a ski day unless shortened or warned', () => {
    const skiDays = ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25'];
    let p = bench;
    const warnings: Reason[] = [];
    for (const date of skiDays) {
      const proposal = addActivity(p, { date, type: 'downhillSki', minutes: 300 }, TODAY);
      p = proposal.proposed;
      warnings.push(...proposal.warnings);
    }
    const hard = runs(p).filter((s) =>
      ['long', 'quality'].includes(getTemplate(s.templateId).role),
    );
    for (const run of hard) {
      const beside = skiDays.filter((d) => Math.abs(daysBetween(d, run.date)) <= 1);
      if (beside.length === 0) continue;
      const shortened = codes(run.why).includes('SHORTENED_FOR_ACTIVITY');
      const warned = warnings.some(
        (w) => w.code === 'ACTIVITY_CLASH_KEPT' && beside.includes(w.params?.date as string),
      );
      expect({ run: run.id, ok: shortened || warned }).toEqual({ run: run.id, ok: true });
    }
    expect(() => checkPlan(p)).not.toThrow();
  });

  it('a light activity does not touch the long run', () => {
    const p = addActivity(bench, { date: '2026-12-20', type: 'walk', minutes: 20 }, TODAY);
    expect(p.diff.days.map((d) => d.date)).toEqual(['2026-12-20']);
  });

  it('rejects a date before today', () => {
    expect(rejected(() => addActivity(bench, hike('2026-12-17'), TODAY)).field).toBe(
      'activity.date',
    );
  });

  it('rejects a date after the plan', () => {
    expect(rejected(() => addActivity(bench, hike('2027-02-01'), TODAY)).field).toBe(
      'activity.date',
    );
  });

  it('rejects a race day', () => {
    expect(rejected(() => addActivity(bench, hike('2027-01-24'), TODAY)).field).toBe(
      'activity.date',
    );
  });

  it('rejects a third activity on one day', () => {
    let p = bench;
    for (const type of ['yoga', 'walk'] as const) {
      p = addActivity(p, { date: '2026-12-20', type, minutes: 30 }, TODAY).proposed;
    }
    expect(
      sessions(p)
        .filter((s) => s.kind === 'activity')
        .map((s) => s.id),
    ).toEqual(['2026-12-20-activity-0', '2026-12-20-activity-1']);
    expect(
      rejected(() => addActivity(p, { date: '2026-12-20', type: 'swim', minutes: 30 }, TODAY))
        .field,
    ).toBe('activity.date');
  });

  it('rejects an unknown type, a bad length and a bad effort', () => {
    const bad = (a: object): string =>
      rejected(() => addActivity(bench, { ...hike('2026-12-20'), ...a } as PlannedActivity, TODAY))
        .field;
    expect(bad({ type: 'golf' })).toBe('activity.type');
    expect(bad({ minutes: 5 })).toBe('activity.minutes');
    expect(bad({ minutes: 30.5 })).toBe('activity.minutes');
    expect(bad({ effort: 6 })).toBe('activity.effort');
  });
});

describe('changing the weeks of a plan with several activities', () => {
  const today = '2026-11-23';
  const monday = '2026-11-30';
  const days = { ...runDaysOn(bench, monday), longRunDay: 'sat' } as const;
  const newStyle = { volume: 'steady', difficulty: 'comfortable' } as const;
  const activitiesOf = (p: Plan) => sessions(p).filter((s) => s.kind === 'activity');
  const withAll = (p: Plan, activities: readonly PlannedActivity[]): Plan =>
    activities.reduce((plan, a) => addActivity(plan, a, today).proposed, p);
  const changes: [string, (p: Plan) => Plan][] = [
    ['days', (p) => changeDays(p, { from: monday, days }, today).proposed],
    ['style', (p) => changeStyle(p, { from: monday, style: newStyle }, today).proposed],
    ['unit', (p) => changeUnit(p, { from: monday, unit: 'mi' }, today).proposed],
  ];
  const trip = { start: today, end: '2026-12-02', running: 'easy' } as const;

  describe.each([
    ['without a trip', bench],
    ['with a trip', goAway(bench, trip, today).proposed],
  ])('%s', (_, plan) => {
    it.each(changes)('keeps them all when the %s change', (_name, change) => {
      const busy = withAll(plan, [
        { date: '2026-12-05', type: 'downhillSki', minutes: 60 },
        { date: '2026-12-01', type: 'downhillSki', minutes: 120 },
        hike('2026-12-12'),
        // In the week that stays, and added last
        { date: '2026-11-29', type: 'yoga', minutes: 30 },
      ]);
      const changed = change(busy);
      expect(() => checkPlan(changed)).not.toThrow();
      expect(activitiesOf(changed)).toEqual(activitiesOf(busy));
      expect(changed.adjustments?.filter((r) => r.kind === 'activity')).toEqual(
        busy.adjustments?.filter((r) => r.kind === 'activity'),
      );
    });
  });

  it('still moves a run away from the first activity when a second one follows', () => {
    const yoga = { date: '2026-12-23', type: 'yoga', minutes: 30 } as const;
    const moved = (p: Plan) =>
      runs(changeUnit(p, { from: monday, unit: 'mi' }, today).proposed).filter((s) =>
        codes(s.why).includes('MOVED_FOR_ACTIVITY'),
      );
    const one = moved(withAll(bench, [hike('2026-12-20')]));
    expect(one).not.toEqual([]);
    expect(moved(withAll(bench, [hike('2026-12-20'), yoga]))).toEqual(one);
  });
});

describe('removeActivity', () => {
  it('drops the session and the record and leaves the moved run', () => {
    const added = addActivity(bench, hike('2026-12-20'), TODAY).proposed;
    const movedRun = runs(added).find((s) => s.movedFrom === '2026-12-21');
    expect(movedRun).toBeDefined();
    const activity = sessions(added).find((s): s is ActivitySession => s.kind === 'activity');
    const p = removeActivity(added, (activity as ActivitySession).id, TODAY);
    expect(sessions(p.proposed).some((s) => s.kind === 'activity')).toBe(false);
    expect((p.proposed.adjustments ?? []).filter((r: PlanRecord) => r.kind === 'activity')).toEqual(
      [],
    );
    expect(runs(p.proposed).find((s) => s.movedFrom === '2026-12-21')?.date).toBe(movedRun?.date);
  });

  it('rejects a past session, a run and an unknown id', () => {
    const added = addActivity(bench, hike('2026-12-20'), TODAY).proposed;
    expect(rejected(() => removeActivity(added, '2026-12-20-activity-0', '2026-12-21')).field).toBe(
      'sessionId',
    );
    expect(
      rejected(() => removeActivity(added, runOn(bench, '2026-12-22', 'easy').id, TODAY)).field,
    ).toBe('sessionId');
    expect(rejected(() => removeActivity(added, 'nope', TODAY)).field).toBe('sessionId');
  });
});

describe('activityDone', () => {
  const session: ActivitySession = {
    kind: 'activity',
    id: '2026-12-20-activity-0',
    date: '2026-12-20',
    type: 'hike',
    minutes: 240,
    why: [],
  };
  it('is true for the same date and type, false for another type or day', () => {
    expect(activityDone(session, [{ date: '2026-12-20', type: 'hike' }])).toBe(true);
    expect(activityDone(session, [{ date: '2026-12-20', type: 'walk' }])).toBe(false);
    expect(activityDone(session, [{ date: addDays('2026-12-20', 1), type: 'hike' }])).toBe(false);
  });
});
