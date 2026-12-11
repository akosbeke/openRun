import { strengthChecklist } from './checklist.js';
import { weekdayOf } from './dates.js';
import { benchmarkRequest } from './fixtures/requests.js';
import { generatePlan } from './generate.js';
import { getTemplate } from './library.js';
import { EXERCISES } from './strengthLibrary.js';
import type { RaceSession, RunSession, Session, Step, Week } from './types.js';

const plan = generatePlan(benchmarkRequest());

const isRun = (s: Session): s is RunSession => s.kind === 'run';
const runs = (w: Week): RunSession[] => w.sessions.filter(isRun);
const km = (w: Week): number => (w.plannedDistanceM ?? NaN) / 1000;
const longRun = (w: Week): RunSession | undefined =>
  runs(w).find((s) => getTemplate(s.templateId).role === 'long');
const quality = (w: Week): RunSession[] => runs(w).filter((s) => s.quality);

function week(index: number): Week {
  const w = plan.weeks.find((x) => x.index === index);
  if (!w) throw new Error(`no week ${index}`);
  return w;
}

function steps(s: RunSession): Step[] {
  return [s.warmup, ...s.blocks.flatMap((b) => b.steps), s.cooldown].filter(
    (x): x is Step => x !== undefined,
  );
}

describe('benchmark 10K plan', () => {
  it('has 9 weeks and no lead-in', () => {
    expect(plan.weeks.map((w) => w.index)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(plan.weeks.some((w) => w.phase === 'leadIn')).toBe(false);
  });

  it('raises weekly distance inside the first block by at most 11% a week', () => {
    for (const i of [2, 3]) {
      const growth = km(week(i)) / km(week(i - 1));
      expect(growth).toBeGreaterThan(1);
      expect(growth).toBeLessThanOrEqual(1.11);
    }
  });

  it('cuts week 4 back to 70-75% of week 3 and tests 5K fitness there', () => {
    const ratio = km(week(4)) / km(week(3));
    expect(ratio).toBeGreaterThanOrEqual(0.7);
    expect(ratio).toBeLessThanOrEqual(0.75);
    expect(week(4).isCutback).toBe(true);
    expect(runs(week(4)).map((s) => s.templateId)).toContain('time-trial-5k');
  });

  it('alternates two and one quality sessions a week', () => {
    expect(plan.weeks.map((w) => quality(w).length)).toEqual([2, 1, 2, 1, 2, 1, 2, 1, 1]);
  });

  it('peaks at 1.2-1.5 times the first week', () => {
    const peak = Math.max(...plan.weeks.map(km));
    expect(peak / km(week(1))).toBeGreaterThanOrEqual(1.2);
    expect(peak / km(week(1))).toBeLessThanOrEqual(1.5);
  });

  it('peaks the long run at 15-18 km', () => {
    const longest = Math.max(
      ...plan.weeks.map((w) => (longRun(w)?.estimatedDistanceM ?? 0) / 1000),
    );
    expect(longest).toBeGreaterThanOrEqual(15);
    expect(longest).toBeLessThanOrEqual(18);
  });

  it('tapers race week to 45-60% of the biggest week, with no long run and the race', () => {
    const max = Math.max(...plan.weeks.map(km));
    const ratio = km(week(9)) / max;
    expect(ratio).toBeGreaterThanOrEqual(0.45);
    expect(ratio).toBeLessThanOrEqual(0.6);
    expect(longRun(week(9))).toBeUndefined();
    const race = week(9).sessions.find((s) => s.kind === 'race');
    expect(race?.date).toBe('2027-01-24');
  });

  it('puts lower-body strength on Thursday quality days', () => {
    const all = plan.weeks.flatMap((w) => w.sessions);
    const lower = all.filter((s) => s.kind === 'strength' && s.type === 'lower');
    expect(lower.length).toBeGreaterThan(0);
    for (const s of lower) {
      expect(weekdayOf(s.date)).toBe('thu');
      expect(all.some((r) => isRun(r) && r.date === s.date && r.quality)).toBe(true);
    }
  });

  it('puts upper-body strength on Wednesday', () => {
    const upper = plan.weeks.flatMap((w) =>
      w.sessions.filter((s) => s.kind === 'strength' && s.type === 'upper'),
    );
    expect(upper.length).toBe(9);
    for (const s of upper) expect(weekdayOf(s.date)).toBe('wed');
  });

  it('has no lower-body strength in race week', () => {
    expect(week(9).sessions.some((s) => s.kind === 'strength' && s.type === 'lower')).toBe(false);
  });

  it('uses at least 10 distinct quality sessions', () => {
    const ids = new Set(plan.weeks.flatMap((w) => quality(w).map((s) => s.templateId)));
    expect(ids.size).toBeGreaterThanOrEqual(10);
  });

  it('targets threshold steps within 5 s/km of 5:17', () => {
    const threshold = plan.weeks
      .flatMap(runs)
      .flatMap(steps)
      .filter((st) => st.target.effort === 4 && st.target.pace);
    expect(threshold.length).toBeGreaterThan(0);
    for (const st of threshold) {
      const { fast, slow } = st.target.pace ?? { fast: NaN, slow: NaN };
      expect(Math.abs((fast + slow) / 2 - 317)).toBeLessThanOrEqual(5);
    }
  });

  it('gives the benchmark runner ten-exercise gym strength sessions outside downgrades', () => {
    const full = plan.weeks
      .flatMap((w) => w.sessions)
      .filter((s) => s.kind === 'strength' && s.minutes === 75);
    expect(full.length).toBeGreaterThan(0);
    for (const s of full) {
      const items = strengthChecklist(plan, s.id);
      expect(items).toHaveLength(10);
      for (const item of items) {
        expect(EXERCISES.find((e) => e.id === item.exerciseId)?.equipment).toContain('gym');
      }
    }
  });

  it("forecast range has Runna's shape for the benchmark", () => {
    const race = plan.weeks
      .flatMap((w) => w.sessions)
      .find((s): s is RaceSession => s.kind === 'race');
    expect(Math.abs((race?.forecast?.fastS ?? NaN) - 2900)).toBeLessThanOrEqual(60);
    expect(Math.abs((race?.forecast?.slowS ?? NaN) - 3050)).toBeLessThanOrEqual(60);
  });
});
