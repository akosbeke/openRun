import { describe, expect, it } from 'vitest';
import {
  activityComparison,
  activitySuggestion,
  dismissActivitySuggestion,
  easeForActivity,
  shortenForActivity,
} from './activitycard.js';
import { easeOff, goAway } from './adjust.js';
import { addDays } from './dates.js';
import { InvalidRequestError } from './errors.js';
import { benchmarkRequest } from './fixtures/requests.js';
import { generatePlan } from './generate.js';
import { getTemplate } from './library.js';
import { carryLogByPlan, logSession, pruneLog } from './log.js';
import { moveSession, recalibrate } from './operations.js';
import { easeSession, shortenLimits, shortenSession } from './shorten.js';
import { ACTIVITY_CARD_MIN_S, ACTIVITY_SHORTEN_TO } from './tables.js';
import type { ActivityRecord, IsoDate, Plan, RunSession } from './types.js';

const plan = generatePlan(benchmarkRequest());
// Week 3: long run Mon 7 December, easy run Tue 8, quality Thu 10; week 4 easy run Sat 19
const SUN = '2026-12-06';
const MON = '2026-12-07';
const HR = { maxHr: 190 };

const runs = (p: Plan): RunSession[] =>
  p.weeks.flatMap((w) => w.sessions).filter((s): s is RunSession => s.kind === 'run');
const runOn = (p: Plan, date: IsoDate, role: string): RunSession => {
  const run = runs(p).find((s) => s.date === date && getTemplate(s.templateId).role === role);
  if (!run) throw new Error(`fixture plan has no ${role} run on ${date}`);
  return run;
};
const activity = (over: Partial<ActivityRecord> & { date: IsoDate }): ActivityRecord => ({
  id: `a-${over.date}`,
  source: { bundleId: 'com.apple.health', app: 'Health' },
  start: `${over.date}T08:00:00Z`,
  end: `${over.date}T11:00:00Z`,
  type: 'hike',
  durationS: 3 * 3600,
  ...over,
});
const hike = (date: IsoDate) => activity({ date });
const logRun = (p: Plan, run: RunSession): Plan =>
  logSession(
    p,
    { sessionId: run.id, date: run.date, status: 'done', where: 'outdoors', effort: 5 },
    run.date,
  );

describe('activitySuggestion', () => {
  it('suggests after a 3 h hike yesterday before today’s long run', () => {
    const s = activitySuggestion(plan, [hike(SUN)], HR, MON);
    expect(s).toMatchObject({
      activityId: `a-${SUN}`,
      sessionId: runOn(plan, MON, 'long').id,
      when: 'yesterday',
      runDay: 'today',
      run: 'long',
    });
    expect(s?.ratio).toBeGreaterThan(0.6);
    expect(s?.canShorten).toBe(true);
  });

  it('suggests easing for a quality run, but not for a long run that is already easy', () => {
    const wed = '2026-12-09';
    expect(activitySuggestion(plan, [hike(wed)], HR, wed)?.canEase).toBe(true);
    expect(getTemplate(runOn(plan, MON, 'long').templateId).id).toBe('long-easy');
    expect(activitySuggestion(plan, [hike(SUN)], HR, MON)?.canEase).toBe(false);
  });

  it('gives no card when the run can neither be shortened nor eased', () => {
    const run = runOn(plan, MON, 'long');
    const limits = shortenLimits(plan, run.id, MON);
    if (!limits) throw new Error('expected limits');
    const { proposed } = shortenSession(plan, run.id, { seconds: limits.minS }, MON);
    expect(activitySuggestion(proposed, [hike(SUN)], HR, MON)).toBeUndefined();
  });

  it('suggests after a hike today before tomorrow’s long run', () => {
    expect(activitySuggestion(plan, [hike(SUN)], HR, SUN)).toMatchObject({
      sessionId: runOn(plan, MON, 'long').id,
      when: 'today',
      runDay: 'tomorrow',
    });
  });

  it('suggests for a quality run too', () => {
    const wed = '2026-12-09';
    expect(activitySuggestion(plan, [hike(wed)], HR, wed)).toMatchObject({
      sessionId: runOn(plan, '2026-12-10', 'quality').id,
      run: 'quality',
    });
  });

  it('gives no card after a 40 minute walk, whatever its heart rate', () => {
    const walk = activity({
      date: SUN,
      type: 'walk',
      durationS: ACTIVITY_CARD_MIN_S - 300,
      avgHr: 175,
    });
    expect(activitySuggestion(plan, [walk], HR, MON)).toBeUndefined();
  });

  it('gives no card for an easy run after the hike', () => {
    const sat = '2026-12-19';
    expect(activitySuggestion(plan, [hike(sat)], HR, sat)).toBeUndefined();
  });

  it('gives no card when the long run is already logged', () => {
    const logged = logRun(plan, runOn(plan, MON, 'long'));
    expect(activitySuggestion(logged, [hike(SUN)], HR, MON)).toBeUndefined();
  });

  it('gives no card when the long run waits for treadmill speeds', () => {
    const long = runOn(plan, MON, 'long');
    expect(activitySuggestion(plan, [hike(SUN)], HR, MON, [long.id])).toBeUndefined();
  });

  it('gives no card for a race after the hike', () => {
    const race = plan.weeks.flatMap((w) => w.sessions).find((s) => s.kind === 'race');
    if (!race) throw new Error('benchmark has a race');
    expect(activitySuggestion(plan, [hike(race.date)], HR, race.date)).toBeUndefined();
  });

  it('gives no card for a time trial after the hike', () => {
    const trial = '2026-12-17';
    expect(runOn(plan, trial, 'quality').templateId).toBe('time-trial-5k');
    expect(activitySuggestion(plan, [hike(trial)], HR, trial)).toBeUndefined();
  });

  it('gives no card for a hike two days before the long run', () => {
    expect(activitySuggestion(plan, [hike('2026-12-05')], HR, MON)).toBeUndefined();
  });

  it('gives no card for a hike the long run no longer follows', () => {
    expect(activitySuggestion(plan, [hike(SUN)], HR, '2026-12-08')).toBeUndefined();
  });

  it('the highest ratio wins with two candidates', () => {
    const light = activity({ date: SUN, id: 'light', type: 'cycle', durationS: 50 * 60 });
    const heavy = activity({ date: SUN, id: 'heavy' });
    expect(activitySuggestion(plan, [light, heavy], HR, SUN)?.activityId).toBe('heavy');
    expect(activitySuggestion(plan, [heavy, light], HR, SUN)?.activityId).toBe('heavy');
  });

  it.each([
    [1.3, 'harder'],
    [1.2, 'harder'],
    [1.0, 'aboutAs'],
    [0.8, 'aboutAs'],
    [0.65, 'nearly'],
  ] as const)('comparison wording follows the ratio %s', (ratio, comparison) => {
    expect(activityComparison(ratio)).toBe(comparison);
  });

  it('gives no card once the run is dismissed, whatever the activity', () => {
    const long = runOn(plan, MON, 'long');
    const mon = activity({ date: MON, id: 'mon', durationS: 2 * 3600 });
    // The second activity would give a card of its own, so the dismissal is what hides it
    expect(activitySuggestion(plan, [mon], HR, MON)?.activityId).toBe('mon');
    const first = activitySuggestion(plan, [hike(SUN), mon], HR, MON);
    expect(first?.sessionId).toBe(long.id);
    const dismissed = dismissActivitySuggestion(plan, long.id);
    expect(activitySuggestion(dismissed, [hike(SUN), mon], HR, MON)).toBeUndefined();
  });

  it('shows again for another run after a dismissal', () => {
    const dismissed = dismissActivitySuggestion(plan, runOn(plan, MON, 'long').id);
    const wed = '2026-12-09';
    expect(activitySuggestion(dismissed, [hike(wed)], HR, wed)?.sessionId).toBe(
      runOn(plan, '2026-12-10', 'quality').id,
    );
  });

  it('rejects an empty run id when dismissing', () => {
    expect(() => dismissActivitySuggestion(plan, '')).toThrow(InvalidRequestError);
  });

  it('rejects dismissing a strength day or an id that is not in the plan', () => {
    const strength = plan.weeks.flatMap((w) => w.sessions).find((s) => s.kind === 'strength');
    if (!strength) throw new Error('expected a strength day');
    expect(() => dismissActivitySuggestion(plan, strength.id)).toThrow(InvalidRequestError);
    expect(() => dismissActivitySuggestion(plan, 'nope')).toThrow(InvalidRequestError);
  });

  it('gives no card for a 60 min hike, lighter than the long run', () => {
    const light = activity({ date: SUN, durationS: 3600 });
    expect(activitySuggestion(plan, [light], HR, MON)).toBeUndefined();
  });

  it('suggests after a 75 min hike, just over the threshold', () => {
    const just = activity({ date: SUN, durationS: 75 * 60 });
    const s = activitySuggestion(plan, [just], HR, MON);
    expect(s?.ratio).toBeGreaterThanOrEqual(0.6);
    expect(s?.ratio).toBeLessThan(0.65);
  });

  it('gives no card for a run that is already past', () => {
    const mon = activity({ date: MON });
    expect(activitySuggestion(plan, [mon], HR, '2026-12-08')).toBeUndefined();
  });

  it('offers no shortening when two thirds of a short run would be below the minimum', () => {
    // The sharpener of 2027-01-19 runs 1665 s against a minimum of 1331 s
    const day = '2027-01-18';
    const run = runOn(plan, '2027-01-19', 'quality');
    const limits = shortenLimits(plan, run.id, day);
    expect(limits).toBeDefined();
    expect(Math.round((limits?.currentS ?? 0) * ACTIVITY_SHORTEN_TO)).toBeLessThanOrEqual(
      limits?.minS ?? 0,
    );
    expect(activitySuggestion(plan, [hike(day)], HR, day)).toMatchObject({
      sessionId: run.id,
      canShorten: false,
      canEase: true,
    });
  });

  it('keeps no card after the run is dismissed, through plan changes', () => {
    const run = runOn(plan, '2026-12-10', 'quality');
    const dismissed = dismissActivitySuggestion(plan, run.id);
    const kept = { plannedId: run.id };
    expect(pruneLog(dismissed).activityDismissed).toEqual(kept);
    const easyRun = runs(dismissed).find((r) => r.date === '2026-12-08');
    if (!easyRun) throw new Error('fixture plan has no run on 2026-12-08');
    const moved = moveSession(dismissed, easyRun.id, '2026-12-09');
    expect(moved.proposed.activityDismissed).toEqual(kept);
    const result = { distanceM: 5000, timeS: 1410, date: '2026-12-06' };
    expect(recalibrate(dismissed, result).proposed.activityDismissed).toEqual(kept);
    expect(carryLogByPlan(plan, dismissed).activityDismissed).toEqual(kept);
    const wed = '2026-12-09';
    expect(activitySuggestion(moved.proposed, [hike(wed)], HR, wed)).toBeUndefined();
  });
});

describe('a dismissal when runs move', () => {
  const wed = '2026-12-09';
  const thu = '2026-12-10';
  const dismissedTempo = () => dismissActivitySuggestion(plan, runOn(plan, thu, 'quality').id);

  it('does not hide the run swapped into the dismissed run’s place', () => {
    const d = dismissedTempo();
    const hills = runOn(d, '2026-12-12', 'quality');
    const { proposed } = moveSession(d, hills.id, thu);
    const onThursday = runs(proposed).find((r) => r.date === thu);
    expect(onThursday?.templateId).toBe(hills.templateId);
    expect(activitySuggestion(proposed, [hike(wed)], HR, wed)).toMatchObject({
      sessionId: onThursday?.id,
    });
  });

  it('keeps the dismissed run hidden after it moves to today', () => {
    const d = dismissedTempo();
    const tempo = runOn(d, thu, 'quality');
    const { proposed } = moveSession(d, tempo.id, wed);
    const moved = runs(proposed).find((r) => r.templateId === tempo.templateId && r.date === wed);
    expect(moved).toBeDefined();
    expect(moved?.id).not.toBe(tempo.id);
    expect(activitySuggestion(proposed, [hike(wed)], HR, wed)).toBeUndefined();
  });
});

describe('shortenForActivity', () => {
  it('shortens to two thirds, and the run is not offered again', () => {
    const s = activitySuggestion(plan, [hike(SUN)], HR, MON);
    if (!s) throw new Error('expected a suggestion');
    const before = runOn(plan, MON, 'long');
    const limits = shortenLimits(plan, before.id, MON);
    if (!limits) throw new Error('expected limits');
    const seconds = Math.max(limits.minS, Math.round(limits.currentS * ACTIVITY_SHORTEN_TO));
    const expected = shortenSession(plan, before.id, { seconds }, MON);
    expect(ACTIVITY_SHORTEN_TO).toBe(2 / 3);
    const got = shortenForActivity(plan, s, MON);
    expect(got.proposed).toEqual({
      ...expected.proposed,
      activityDismissed: { plannedId: before.id },
    });
    const after = runs(got.proposed).find((r) => r.id === before.id);
    expect(after?.estimatedDurationS).toBeLessThanOrEqual(
      Math.round((before.estimatedDurationS * 2) / 3),
    );
    expect(activitySuggestion(got.proposed, [hike(SUN)], HR, MON)).toBeUndefined();
  });
});

describe('easeForActivity', () => {
  it('eases the run, and the run is not offered again', () => {
    const wed = '2026-12-09';
    const s = activitySuggestion(plan, [hike(wed)], HR, wed);
    if (!s) throw new Error('expected a suggestion');
    const { proposed } = easeForActivity(plan, s, wed);
    const expected = easeSession(plan, s.sessionId, wed).proposed;
    expect(proposed).toEqual({ ...expected, activityDismissed: { plannedId: s.sessionId } });
    expect(activitySuggestion(proposed, [hike(wed)], HR, wed)).toBeUndefined();
  });
});

describe('easeSession', () => {
  it('keeps the duration and makes every step easy', () => {
    const before = runOn(plan, MON, 'long');
    const { proposed } = easeSession(plan, before.id, MON);
    const after = runs(proposed).find((r) => r.id === before.id);
    if (!after) throw new Error('run is gone');
    expect(Math.abs(after.estimatedDurationS - before.estimatedDurationS)).toBeLessThan(180);
    const steps = [after.warmup, ...after.blocks.flatMap((b) => b.steps), after.cooldown];
    for (const step of steps) {
      if (step) expect([1, 2]).toContain(step.target.effort);
    }
    expect(after.why.map((r) => r.code)).toContain('EASED_FOR_ACTIVITY');
  });

  it('turns a quality run into an easy run of about the same length', () => {
    const wed = '2026-12-09';
    const before = runOn(plan, '2026-12-10', 'quality');
    const effort = (r: RunSession): number[] =>
      [r.warmup, ...r.blocks.flatMap((b) => b.steps), r.cooldown].flatMap((st) =>
        st ? [st.target.effort] : [],
      );
    expect(Math.max(...effort(before))).toBeGreaterThanOrEqual(3);
    const { proposed } = easeSession(plan, before.id, wed);
    const after = runs(proposed).find((r) => r.id === before.id);
    if (!after) throw new Error('run is gone');
    expect(after.templateId).not.toBe(before.templateId);
    for (const e of effort(after)) expect([1, 2]).toContain(e);
    expect(Math.abs(after.estimatedDurationS - before.estimatedDurationS)).toBeLessThan(180);
    expect(after.why.map((r) => r.code)).toContain('EASED_FOR_ACTIVITY');
  });

  it('keeps a run without pace targets without them', () => {
    const before = runOn(plan, MON, 'long');
    const window = { start: MON, days: 3 };
    const eased = easeOff(plan, window, '2026-12-01').proposed;
    const paceless = runs(eased).find((r) => r.id === before.id);
    if (!paceless) throw new Error('run is gone');
    const paced = (r: RunSession): boolean =>
      [r.warmup, ...r.blocks.flatMap((b) => b.steps), r.cooldown].some(
        (st) => st?.target.pace !== undefined || st?.target.paceCeiling !== undefined,
      );
    expect(paced(paceless)).toBe(false);
    const again = runs(easeSession(eased, before.id, MON).proposed).find((r) => r.id === before.id);
    expect(again && paced(again)).toBe(false);
  });

  it('keeps its reason through a later adjustment of the same day', () => {
    const wed = '2026-12-09';
    const thu = '2026-12-10';
    const run = runOn(plan, thu, 'quality');
    const eased = easeSession(plan, run.id, wed).proposed;
    const trip = { start: thu, end: thu, running: 'easy' } as const;
    const after = runs(goAway(eased, trip, wed).proposed).find((r) => r.id === run.id);
    const codes = after?.why.map((r) => r.code);
    expect(codes).toEqual(expect.arrayContaining(['EASED_FOR_ACTIVITY', 'AWAY_EASY']));
  });

  it('rejects a race', () => {
    const race = plan.weeks.flatMap((w) => w.sessions).find((s) => s.kind === 'race');
    if (!race) throw new Error('benchmark has a race');
    expect(() => easeSession(plan, race.id, SUN)).toThrow(InvalidRequestError);
  });

  it('rejects a logged run and a run in the past', () => {
    const run = runOn(plan, MON, 'long');
    expect(() => easeSession(logRun(plan, run), run.id, MON)).toThrow(InvalidRequestError);
    expect(() => easeSession(plan, run.id, addDays(MON, 1))).toThrow(InvalidRequestError);
  });
});
