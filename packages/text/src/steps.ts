import type { Block, DistanceUnit, RunSession, Step } from '@plansays/engine';
import type { StepGroup } from './codes.js';
import type { Measures } from './format.js';

export type Mode = 'outdoor' | 'treadmill';
export type StepSection = {
  group: StepGroup;
  blocks: readonly Block[];
};

export function stepSections(s: RunSession): StepSection[] {
  const single = (step: Step): Block => ({ repeat: 1, steps: [step] });
  const sections: StepSection[] = [];
  if (s.warmup) sections.push({ group: 'warmup', blocks: [single(s.warmup)] });
  if (s.blocks.length > 0) sections.push({ group: 'main', blocks: s.blocks });
  if (s.cooldown) sections.push({ group: 'cooldown', blocks: [single(s.cooldown)] });
  return sections;
}

// s: the session the step is in. The 5 km of a time trial is named as a race
export function stepGoal<T>(
  step: Step,
  s: RunSession,
  unit: DistanceUnit,
  format: Pick<Measures<T>, 'raceDistance' | 'stepGoal'>,
): T {
  const { goal } = step;
  const trial = s.templateId === 'time-trial-5k' && s.blocks.some((b) => b.steps.includes(step));
  return trial && goal.type === 'distance'
    ? format.raceDistance(goal.metres, unit)
    : format.stepGoal(goal, unit);
}

export type PaceForms<T> = Pick<
  Measures<T>,
  'paceRange' | 'paceCeiling' | 'speedRange' | 'speedCeiling'
>;

export function stepPace<T>(
  { target: { pace, paceCeiling } }: Step,
  mode: Mode,
  unit: DistanceUnit,
  format: PaceForms<T>,
): T | undefined {
  const outdoor = mode === 'outdoor';
  if (pace) return outdoor ? format.paceRange(pace, unit) : format.speedRange(pace, unit);
  if (paceCeiling === undefined) return undefined;
  return outdoor ? format.paceCeiling(paceCeiling, unit) : format.speedCeiling(paceCeiling, unit);
}
