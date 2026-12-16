import { chainEnd } from './chain.js';
import { InvalidRequestError } from './errors.js';
import { addDays } from './dates.js';
import { logFor, plannedKph, stepPace } from './log.js';
import { isoDate } from './operations.js';
import { GOAL_ROUNDING, WATCH_DAYS } from './tables.js';
import type {
  DistanceUnit,
  IsoDate,
  Plan,
  RunSession,
  Step,
  StepGoal,
  WatchMode,
  WatchStep,
  WatchWorkout,
} from './types.js';
import { kphPer } from './units.js';

function fail(message: string): never {
  throw new InvalidRequestError('session', message);
}

function goalSize(goal: StepGoal): number {
  switch (goal.type) {
    case 'time':
      return goal.seconds;
    case 'distance':
      return goal.metres;
    case 'open':
      return 1;
  }
}

function checkedGoal(step: Step): void {
  const size = goalSize(step.goal);
  if (!Number.isFinite(size) || size <= 0) fail('a step goal must be a positive number');
}

function speedText(kph: number, unit: DistanceUnit): string {
  return `${(kph / kphPer(unit)).toFixed(1)} ${unit === 'mi' ? 'mph' : 'km/h'}`;
}

function inHalfMiles(goal: StepGoal): boolean {
  if (goal.type !== 'distance') return false;
  const halfMiles = goal.metres / GOAL_ROUNDING.distanceM.mi;
  return Math.abs(halfMiles - Math.round(halfMiles)) < 1e-6;
}

function watchStep(step: Step, name: string, mode: WatchMode, unit: DistanceUnit): WatchStep {
  checkedGoal(step);
  const pace = stepPace(step);
  const { paceCeiling } = step.target;
  let label = name;
  if (mode === 'treadmill') {
    if (pace) label += ` ${speedText(plannedKph(pace, unit), unit)}`;
    else if (paceCeiling) label += `, up to ${speedText(3600 / paceCeiling, unit)}`;
  }
  return {
    goal: step.goal,
    ...(unit === 'mi' && inHalfMiles(step.goal) && { goalUnit: unit }),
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

export function watchWorkout(
  session: RunSession,
  mode: WatchMode,
  unit: DistanceUnit,
): WatchWorkout {
  if (!session.warmup && !session.cooldown && !session.blocks.some((b) => b.steps.length > 0)) {
    fail('a session needs at least one step');
  }
  const blocks = session.blocks.map((b) => {
    if (!Number.isInteger(b.repeat) || b.repeat < 1) fail('a block must repeat at least once');
    if (b.steps.length === 0) fail('a block needs at least one step');
    return {
      repeat: b.repeat,
      steps: b.steps.map((step) => watchStep(step, blockName(step, mode), mode, unit)),
    };
  });
  return {
    sessionId: session.id,
    date: session.date,
    name: session.name,
    location: mode === 'outdoor' ? 'outdoor' : 'indoor',
    ...(session.warmup && { warmup: watchStep(session.warmup, 'Warm-up', mode, unit) }),
    blocks,
    ...(session.cooldown && { cooldown: watchStep(session.cooldown, 'Cool-down', mode, unit) }),
  };
}

// The next WATCH_DAYS of every plan in a chain, in order; a plan's sessions after its chain end
// give way to the plan that follows it
export function watchSchedule(
  plans: readonly Plan[],
  today: IsoDate,
  indoor: readonly string[],
  unit: DistanceUnit,
): WatchWorkout[] {
  const last = addDays(isoDate(today, 'today'), WATCH_DAYS - 1);
  return plans
    .flatMap((plan, i) => {
      const next = plans[i + 1];
      const end = next ? chainEnd(plan, next) : last;
      return plan.weeks
        .flatMap((w) => w.sessions)
        .filter(
          (s): s is RunSession =>
            s.kind === 'run' &&
            s.date >= today &&
            s.date <= last &&
            s.date <= end &&
            !logFor(plan, s.id),
        );
    })
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((s) => watchWorkout(s, indoor.includes(s.id) ? 'treadmill' : 'outdoor', unit));
}
