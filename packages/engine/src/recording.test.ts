import { describe, expect, it } from 'vitest';
import { InvalidRequestError } from './errors.js';
import { benchmarkRequest } from './fixtures/requests.js';
import { generatePlan } from './generate.js';
import { countsForPaceCheck, pacedReps, plannedSteps, stepPace } from './log.js';
import { matchRecording } from './recording.js';
import type { RecordedRun, RecordedStep, RunSession, Step } from './types.js';

const plan = generatePlan(benchmarkRequest());
const runs = plan.weeks.flatMap((w) => w.sessions).filter((s): s is RunSession => s.kind === 'run');
const counted = runs.filter((s) => countsForPaceCheck(s));
const goalType = (s: RunSession, type: 'time' | 'distance'): boolean =>
  pacedReps(s, 'km').some((r) => r.goal.type === type);
const timed = counted.find((s) => goalType(s, 'time')) as RunSession;
const measured = counted.find((s) => goalType(s, 'distance')) as RunSession;
const round1 = (x: number): number => Math.round(x * 10) / 10;

function recordedStep(step: Step, kph: number): RecordedStep {
  const mps = kph / 3.6;
  if (step.goal.type === 'time') {
    return { durationS: step.goal.seconds, distanceM: mps * step.goal.seconds };
  }
  if (step.goal.type === 'distance') {
    return { durationS: step.goal.metres / mps, distanceM: step.goal.metres };
  }
  return { durationS: 600, distanceM: mps * 600 };
}

function recordingOf(session: RunSession, kphOf: (step: Step, i: number) => number): RecordedRun {
  return { steps: plannedSteps(session).map((step, i) => recordedStep(step, kphOf(step, i))) };
}

const onGoal = (session: RunSession, offset = 0): RecordedRun => {
  const reps = pacedReps(session, 'km');
  let rep = 0;
  return recordingOf(session, (step) => {
    const planned = stepPace(step) ? (reps[rep++]?.plannedKph ?? 0) : 8;
    return planned + offset;
  });
};

// Scales the duration or distance of the first paced step by `factor`
function withFirstRepScaled(
  session: RunSession,
  field: keyof RecordedStep,
  factor: number,
): RecordedRun {
  const recording = onGoal(session);
  const i = plannedSteps(session).findIndex((step) => stepPace(step));
  const steps = recording.steps.map((s, j) => (j === i ? { ...s, [field]: s[field] * factor } : s));
  return { steps };
}

const errorOf = (fn: () => unknown): unknown => {
  try {
    fn();
  } catch (e) {
    return e;
  }
  throw new Error('expected a throw');
};

const expectField = (fn: () => unknown, field: string): void => {
  const e = errorOf(fn);
  expect(e).toBeInstanceOf(InvalidRequestError);
  expect((e as InvalidRequestError).field).toBe(field);
};

describe('matchRecording', () => {
  it('returns one speed per paced rep, rounded to 0.1 km/h', () => {
    for (const s of [timed, measured]) {
      const match = matchRecording(s, onGoal(s, 0.04));
      expect(match).toEqual({ repKph: pacedReps(s, 'km').map((r) => round1(r.plannedKph + 0.04)) });
    }
  });

  it('a missing warm-up step is a stepCount mismatch', () => {
    const recording = onGoal(timed);
    expect(matchRecording(timed, { steps: recording.steps.slice(1) })).toEqual({
      mismatch: 'stepCount',
    });
  });

  it('an extra step is a stepCount mismatch', () => {
    const recording = onGoal(timed);
    const steps = [...recording.steps, { durationS: 60, distanceM: 150 }];
    expect(matchRecording(timed, { steps })).toEqual({ mismatch: 'stepCount' });
  });

  it('a paced rep 15% short of its time goal is a stepGoal mismatch', () => {
    expect(matchRecording(timed, withFirstRepScaled(timed, 'durationS', 0.85))).toEqual({
      mismatch: 'stepGoal',
    });
  });

  it('a paced rep 8% short of its time goal still matches', () => {
    expect(matchRecording(timed, withFirstRepScaled(timed, 'durationS', 0.92))).toHaveProperty(
      'repKph',
    );
  });

  it('a paced rep 15% short of its distance goal is a stepGoal mismatch', () => {
    expect(matchRecording(measured, withFirstRepScaled(measured, 'distanceM', 0.85))).toEqual({
      mismatch: 'stepGoal',
    });
  });

  it('a paced rep 8% over its distance goal still matches', () => {
    expect(
      matchRecording(measured, withFirstRepScaled(measured, 'distanceM', 1.08)),
    ).toHaveProperty('repKph');
  });

  it('unpaced steps and open goals are not checked against their goal', () => {
    for (const s of [timed, measured]) {
      const steps = onGoal(s).steps.map((step, i) =>
        stepPace(plannedSteps(s)[i] as Step)
          ? step
          : { durationS: step.durationS / 2, distanceM: step.distanceM / 2 },
      );
      expect(matchRecording(s, { steps })).toHaveProperty('repKph');
    }
  });

  it('a rep speed outside 3-25 km/h is a speed mismatch', () => {
    const first = plannedSteps(timed).findIndex((step) => stepPace(step));
    const recording = recordingOf(timed, (step, i) => (i === first ? 30 : 8));
    expect(matchRecording(timed, recording)).toEqual({ mismatch: 'speed' });
  });

  it('a rep speed of 2.9 km/h is a speed mismatch', () => {
    const first = plannedSteps(timed).findIndex((step) => stepPace(step));
    const recording = recordingOf(timed, (step, i) => (i === first ? 2.9 : 8));
    expect(matchRecording(timed, recording)).toEqual({ mismatch: 'speed' });
  });

  it('a recording of more than 200 steps is rejected', () => {
    const step = { durationS: 60, distanceM: 200 };
    const steps = Array.from({ length: 201 }, () => step);
    expectField(() => matchRecording(timed, { steps }), 'recording.steps');
  });

  it('a session without paced reps is a noPacedReps mismatch', () => {
    const easy = runs.find((s) => s.templateId === 'easy') as RunSession;
    const trial = runs.find((s) => s.templateId === 'time-trial-5k') as RunSession;
    expect(matchRecording(easy, onGoal(easy))).toEqual({ mismatch: 'noPacedReps' });
    expect(matchRecording(trial, onGoal(trial))).toEqual({ mismatch: 'noPacedReps' });
  });

  it('invalid recordings throw InvalidRequestError with the field', () => {
    const step = { durationS: 60, distanceM: 200 };
    const bad = (steps: unknown): RecordedRun => ({ steps }) as RecordedRun;
    expectField(() => matchRecording(timed, bad('x')), 'recording.steps');
    expectField(
      () => matchRecording(timed, bad([{ ...step, durationS: 0 }])),
      'recording.steps[0].durationS',
    );
    expectField(
      () => matchRecording(timed, bad([{ ...step, distanceM: -1 }])),
      'recording.steps[0].distanceM',
    );
    expectField(
      () => matchRecording(timed, bad([{ ...step, distanceM: NaN }])),
      'recording.steps[0].distanceM',
    );
    expectField(
      () => matchRecording(timed, bad([step, { ...step, pace: 5 }])),
      'recording.steps[1].pace',
    );
  });
});
