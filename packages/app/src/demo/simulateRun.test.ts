import { generatePlan, pacedReps, weekdayOf } from '@openrun/engine';
import type { PlanRequest, RunSession, Step } from '@openrun/engine';
import { localToday } from '../lib/dates';
import { simulateRun } from './simulateRun';

const request: PlanRequest = {
  kind: 'race',
  startDate: '2026-11-16',
  race: { date: '2027-01-23', distance: '10k', elevation: 'flat' },
  runner: {
    level: 3,
    runsPerWeek: 4,
    availableDays: ['mon', 'wed', 'fri', 'sat'],
    longRunDay: 'sat',
    injuryHistory: false,
    age: 34,
  },
  fitness: {
    results: [{ distanceM: 5000, timeS: 1500, date: '2026-11-13' }],
    weeklyVolumeKm: 32,
    longestRunKm: 11,
  },
  style: { volume: 'progressive', difficulty: 'balanced' },
  strength: {
    enabled: false,
    sessionsPerWeek: 0,
    availableDays: [],
    legDay: 'withHardRuns',
    focus: 'overall',
    minutes: 45,
    equipment: 'gym',
  },
};
const sessions = generatePlan(request)
  .weeks.flatMap((w) => w.sessions)
  .filter((s): s is RunSession => s.kind === 'run');

function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error('Missing in the test data');
  return value;
}

const sessionWith = (test: (s: RunSession) => boolean): RunSession => must(sessions.find(test));
const easy = sessionWith((s) => s.templateId === 'easy');
const intervals = sessionWith((s) => s.templateId === 'cruise-1k');
const longest = sessions.reduce((a, b) => (b.estimatedDurationS > a.estimatedDurationS ? b : a));

const stepsOf = (s: RunSession): Step[] =>
  [s.warmup, ...s.blocks.flatMap((b) => Array(b.repeat).fill(b.steps).flat()), s.cooldown].filter(
    (step): step is Step => step !== undefined,
  );
const simulate = (s: RunSession, speedFactor?: number) =>
  simulateRun(s, {
    id: 'run-1',
    unit: 'km',
    seed: 1,
    ...(speedFactor !== undefined && { speedFactor }),
  });
const kph = (step: { distanceM: number; durationS: number }) =>
  (step.distanceM / step.durationS) * 3.6;
const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;

it('gives the same run for the same input', () => {
  expect(simulate(intervals)).toEqual(simulate(intervals));
});

it('varies the run with the seed', () => {
  const other = simulateRun(easy, { id: 'run-1', unit: 'km', seed: 2 });
  expect(other.run.movingS).not.toBe(simulate(easy).run.movingS);
});

it('follows the steps of the session', () => {
  const { run, workout } = simulate(intervals);
  const planned = stepsOf(intervals);
  expect(run.steps).toHaveLength(planned.length);
  planned.forEach(({ goal }, i) => {
    const step = must(run.steps[i]);
    if (goal.type === 'distance') expect(step.distanceM).toBe(goal.metres);
    if (goal.type === 'time') expect(step.durationS).toBe(goal.seconds);
  });
  expect(workout.sessionId).toBe(intervals.id);
  expect(run).toMatchObject({ workoutId: 'run-1', planId: 'run-1', indoor: false });
});

it('keeps the steps, the track and the totals consistent', () => {
  const { run } = simulate(intervals);
  expect(run.steps.reduce((a, s) => a + s.distanceM, 0)).toBeCloseTo(run.distanceM, 0);
  expect(run.steps.reduce((a, s) => a + s.durationS, 0)).toBeCloseTo(run.movingS, 0);
  const last = must(run.track.at(-1));
  expect(last.t).toBeCloseTo(run.movingS, 0);
  expect(last.d).toBeCloseTo(run.distanceM, 0);
  run.track.slice(1).forEach((point, i) => {
    const before = must(run.track[i]);
    expect(point.t - before.t).toBeGreaterThan(0);
    expect(point.t - before.t).toBeLessThanOrEqual(5);
    expect(point.d).toBeGreaterThanOrEqual(before.d);
  });
  expect(run.elapsedS).toBeGreaterThanOrEqual(run.movingS);
  expect(Date.parse(run.end) - Date.parse(run.start)).toBe(run.elapsedS * 1000);
  expect(run.ascentM).toBeGreaterThan(0);
});

it('runs paced steps inside their band, and above it when sped up', () => {
  const bands = pacedReps(intervals, 'km').map((rep) => rep.band);
  const paced = (speedFactor?: number) => {
    const { run } = simulate(intervals, speedFactor);
    return stepsOf(intervals).flatMap((s, i) => (s.target.pace ? [kph(must(run.steps[i]))] : []));
  };
  const planned = paced();
  planned.forEach((speed, i) => {
    expect(speed).toBeGreaterThanOrEqual(must(bands[i]).minKph);
    expect(speed).toBeLessThanOrEqual(must(bands[i]).maxKph);
  });
  const faster = paced(1.04);
  faster.forEach((speed, i) => expect(speed / must(planned[i])).toBeCloseTo(1.04, 2));
  expect(mean(faster)).toBeGreaterThan(mean(bands.map((b) => b.maxKph)));
});

it('runs easy steps at an easy pace and recoveries slower', () => {
  const easySpeed = kph(must(simulate(easy).run.steps[0]));
  expect(easySpeed).toBeGreaterThan(8.8);
  expect(easySpeed).toBeLessThan(10);
  const recovery = stepsOf(intervals).findIndex((s) => s.kind !== 'run');
  expect(kph(must(simulate(intervals).run.steps[recovery]))).toBeLessThan(easySpeed - 2);
});

it('raises the heart rate with a lag and lets it drift up on a long run', () => {
  const { track } = simulate(longest).run;
  const hr = track.map((p) => must(p.hr));
  const between = (from: number, to: number) =>
    mean(track.filter((p) => p.t >= from && p.t < to).map((p) => must(p.hr)));
  expect(hr[0]).toBeLessThan(between(300, 600) - 20);
  const end = must(track.at(-1)).t;
  expect(between(end - 600, end)).toBeGreaterThan(between(600, 1200) + 4);
  expect(Math.max(...hr)).toBeLessThan(186);
});

it('rates the effort to fit the session', () => {
  expect(simulate(easy).run.effort).toBe(3);
  expect(simulate(intervals).run.effort).toBe(6);
});

it('starts in the local morning of the session day, later at the weekend', () => {
  const hourOf = (s: RunSession) => {
    const start = new Date(simulate(s).run.start);
    expect(localToday(start)).toBe(s.date);
    return start.getHours();
  };
  expect(['sat', 'sun']).not.toContain(weekdayOf(easy.date));
  expect(weekdayOf(longest.date)).toBe('sat');
  expect(hourOf(easy)).toBeLessThan(8);
  expect(hourOf(longest)).toBeGreaterThanOrEqual(9);
});
