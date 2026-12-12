import { countsForPaceCheck, plannedSteps, stepPace } from './log.js';
import { MAX_RECORDED_STEPS, RECORDED_GOAL_TOLERANCE, REP_KPH_RANGE } from './tables.js';
import type { RecordedRun, RecordedStep, RecordingMatch, RunSession, Step } from './types.js';
import { array, num, object } from './validate.js';

function checkedRecording(v: unknown): readonly RecordedStep[] {
  const recording = object(v, 'recording', ['steps']);
  return array(recording.steps, 'recording.steps', MAX_RECORDED_STEPS).map((x, i) => {
    const p = `recording.steps[${i}]`;
    const step = object(x, p, ['durationS', 'distanceM']);
    return {
      durationS: num(step.durationS, `${p}.durationS`, 0, Infinity, true),
      distanceM: num(step.distanceM, `${p}.distanceM`, 0, Infinity),
    };
  });
}

function missesGoal(planned: Step, recorded: RecordedStep): boolean {
  const { goal } = planned;
  if (goal.type === 'open') return false;
  const [target, actual] =
    goal.type === 'time' ? [goal.seconds, recorded.durationS] : [goal.metres, recorded.distanceM];
  return Math.abs(actual - target) > target * RECORDED_GOAL_TOLERANCE;
}

export function matchRecording(session: RunSession, recording: RecordedRun): RecordingMatch {
  const recorded = checkedRecording(recording);
  if (!countsForPaceCheck(session)) return { mismatch: 'noPacedReps' };
  const planned = plannedSteps(session);
  if (planned.length !== recorded.length) return { mismatch: 'stepCount' };
  const paced = planned.flatMap((step, i) => {
    const actual = recorded[i] as RecordedStep;
    return stepPace(step) ? [{ step, actual }] : [];
  });
  if (paced.some(({ step, actual }) => missesGoal(step, actual))) return { mismatch: 'stepGoal' };
  const repKph = paced.map(
    ({ actual }) => Math.round((actual.distanceM / actual.durationS) * 36) / 10,
  );
  if (repKph.some((x) => x < REP_KPH_RANGE.min || x > REP_KPH_RANGE.max)) {
    return { mismatch: 'speed' };
  }
  return { repKph };
}
