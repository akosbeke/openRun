import { describe, expect, it } from 'vitest';
import {
  activityComparison,
  activitySuggestion,
  dismissActivitySuggestion,
  shortenForActivity,
} from './activitycard.js';
import { addDays } from './dates.js';
import { InvalidRequestError } from './errors.js';
import { benchmarkRequest } from './fixtures/requests.js';
import { generatePlan } from './generate.js';
import { getTemplate } from './library.js';
import { logSession } from './log.js';
import { easeSession, shortenLimits, shortenSession } from './shorten.js';
import { ACTIVITY_CARD_MIN_S } from './tables.js';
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

  it('gives no card once dismissed for that activity', () => {
    const dismissed = dismissActivitySuggestion(plan, `a-${SUN}`);
    expect(activitySuggestion(dismissed, [hike(SUN)], HR, MON)).toBeUndefined();
  });

  it('shows again for a new activity after a dismissal', () => {
    const dismissed = dismissActivitySuggestion(plan, `a-${SUN}`);
    const another = activity({ date: SUN, id: 'another' });
    expect(activitySuggestion(dismissed, [hike(SUN), another], HR, MON)?.activityId).toBe(
      'another',
    );
  });

  it('rejects an empty activity id when dismissing', () => {
    expect(() => dismissActivitySuggestion(plan, '')).toThrow(InvalidRequestError);
  });

  it('offers no shortening when the run is already at its minimum', () => {
    const run = runOn(plan, MON, 'long');
    const limits = shortenLimits(plan, run.id, MON);
    if (!limits) throw new Error('expected limits');
    const { proposed } = shortenSession(plan, run.id, { seconds: limits.minS }, MON);
    const s = activitySuggestion(proposed, [hike(SUN)], HR, MON);
    expect(s).toBeDefined();
    expect(s?.canShorten).toBe(false);
  });
});

describe('shortenForActivity', () => {
  it('shortens to two thirds', () => {
    const s = activitySuggestion(plan, [hike(SUN)], HR, MON);
    if (!s) throw new Error('expected a suggestion');
    const before = runOn(plan, MON, 'long');
    const { proposed } = shortenForActivity(plan, s, MON);
    const after = runs(proposed).find((r) => r.id === before.id);
    expect(after?.estimatedDurationS).toBeLessThanOrEqual(
      Math.round((before.estimatedDurationS * 2) / 3),
    );
    expect(after?.estimatedDurationS).toBeGreaterThan(before.estimatedDurationS / 2);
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
