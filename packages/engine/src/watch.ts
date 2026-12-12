import { InvalidRequestError } from './errors.js';
import { plannedKph, stepPace } from './log.js';
import type { RunSession, Step, WatchMode, WatchStep, WatchWorkout } from './types.js';

function fail(message: string): never {
  throw new InvalidRequestError('session', message);
}

function checkedGoal(step: Step): void {
  const { goal } = step;
  const size = goal.type === 'time' ? goal.seconds : goal.type === 'distance' ? goal.metres : 1;
  if (!Number.isFinite(size) || size <= 0) fail('a step goal must be a positive number');
}

function watchStep(step: Step, name: string, mode: WatchMode): WatchStep {
  checkedGoal(step);
  const pace = stepPace(step);
  const { paceCeiling } = step.target;
  let label = name;
  if (mode === 'treadmill' && pace) label += ` ${plannedKph(pace).toFixed(1)} km/h`;
  else if (mode === 'treadmill' && paceCeiling)
    label += `, up to ${(3600 / paceCeiling).toFixed(1)} km/h`;
  return {
    goal: step.goal,
    purpose: step.kind === 'run' ? 'work' : 'recovery',
    name: label,
    ...(mode === 'outdoor' &&
      pace && { speedAlert: { minKph: 3600 / pace.slow, maxKph: 3600 / pace.fast } }),
  };
}

function blockName(step: Step, mode: WatchMode): string {
  if (step.kind === 'run') return 'Run';
  if (step.kind === 'walk') return 'Walk';
  return mode === 'treadmill' ? 'Walk' : 'Recover';
}

export function watchWorkout(session: RunSession, mode: WatchMode): WatchWorkout {
  if (!session.warmup && !session.cooldown && !session.blocks.some((b) => b.steps.length > 0)) {
    fail('a session needs at least one step');
  }
  const blocks = session.blocks.map((b) => {
    if (!Number.isInteger(b.repeat) || b.repeat < 1) fail('a block must repeat at least once');
    if (b.steps.length === 0) fail('a block needs at least one step');
    return {
      repeat: b.repeat,
      steps: b.steps.map((step) => watchStep(step, blockName(step, mode), mode)),
    };
  });
  return {
    sessionId: session.id,
    date: session.date,
    name: session.name,
    location: mode === 'outdoor' ? 'outdoor' : 'indoor',
    ...(session.warmup && { warmup: watchStep(session.warmup, 'Warm-up', mode) }),
    blocks,
    ...(session.cooldown && { cooldown: watchStep(session.cooldown, 'Cool-down', mode) }),
  };
}
