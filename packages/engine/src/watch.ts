import { chainEnd } from './chain.js';
import { InvalidRequestError } from './errors.js';
import { addDays } from './dates.js';
import { logFor, plannedKph, stepPace } from './log.js';
import { isoDate } from './operations.js';
import { WATCH_DAYS } from './tables.js';
import type {
  DistanceUnit,
  IsoDate,
  Plan,
  RunSession,
  Step,
  StepCode,
  StepGoal,
  StepLabel,
  WatchMode,
  WatchStep,
  WatchWorkout,
} from './types.js';
import { MILE_M } from './units.js';

const STEP_CODES: readonly StepCode[] = ['warmup', 'run', 'walk', 'recover', 'cooldown'];

// Checks a stored or received label: a speed comes alone and with its unit
export function isStepLabel(v: unknown): v is StepLabel {
  if (typeof v !== 'object' || v === null) return false;
  const { step, kph, maxKph, unit } = v as Partial<Record<keyof StepLabel, unknown>>;
  if (!STEP_CODES.includes(step as StepCode)) return false;
  const speeds = [kph, maxKph].filter((s) => s !== undefined);
  if (speeds.length === 0) return unit === undefined;
  const [speed] = speeds;
  return (
    speeds.length === 1 &&
    typeof speed === 'number' &&
    Number.isFinite(speed) &&
    speed > 0 &&
    (unit === 'km' || unit === 'mi')
  );
}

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

function inHalfMiles(goal: StepGoal): boolean {
  if (goal.type !== 'distance') return false;
  const halfMiles = goal.metres / (MILE_M / 2);
  return Math.abs(halfMiles - Math.round(halfMiles)) < 1e-6;
}

function treadmillLabel(step: Step, code: StepCode, unit: DistanceUnit): StepLabel {
  const pace = stepPace(step);
  if (pace) return { step: code, kph: plannedKph(pace, unit), unit };
  const { paceCeiling } = step.target;
  if (paceCeiling) return { step: code, maxKph: 3600 / paceCeiling, unit };
  return { step: code };
}

function watchStep(step: Step, code: StepCode, mode: WatchMode, unit: DistanceUnit): WatchStep {
  checkedGoal(step);
  const pace = stepPace(step);
  return {
    goal: step.goal,
    ...(unit === 'mi' && inHalfMiles(step.goal) && { goalUnit: unit }),
    purpose: step.kind === 'run' ? 'work' : 'recovery',
    label: mode === 'treadmill' ? treadmillLabel(step, code, unit) : { step: code },
    ...(mode === 'outdoor' &&
      pace && { speedAlert: { minKph: 3600 / pace.slow, maxKph: 3600 / pace.fast } }),
  };
}

function blockCode(step: Step, mode: WatchMode): StepCode {
  if (step.kind !== 'recover') return step.kind;
  return mode === 'treadmill' ? 'walk' : 'recover';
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
      steps: b.steps.map((step) => watchStep(step, blockCode(step, mode), mode, unit)),
    };
  });
  return {
    sessionId: session.id,
    date: session.date,
    nameId: session.nameId,
    location: mode === 'outdoor' ? 'outdoor' : 'indoor',
    ...(session.warmup && { warmup: watchStep(session.warmup, 'warmup', mode, unit) }),
    blocks,
    ...(session.cooldown && { cooldown: watchStep(session.cooldown, 'cooldown', mode, unit) }),
  };
}

// The runs of a chain's plans from today on, in order, each with its plan; a plan's sessions after its
// chain end give way to the plan that follows it. days: how many, today included
export function runsAhead(
  plans: readonly Plan[],
  today: IsoDate,
  days: number,
): { readonly plan: Plan; readonly run: RunSession }[] {
  const last = addDays(isoDate(today, 'today'), days - 1);
  return plans
    .flatMap((plan, i) => {
      const next = plans[i + 1];
      const end = next ? chainEnd(plan, next) : last;
      return plan.weeks
        .flatMap((w) => w.sessions)
        .filter(
          (s): s is RunSession =>
            s.kind === 'run' && s.date >= today && s.date <= last && s.date <= end,
        )
        .map((run) => ({ plan, run }));
    })
    .sort((a, b) => a.run.date.localeCompare(b.run.date));
}

// The next WATCH_DAYS, without the runs that are logged
export function watchSchedule(
  plans: readonly Plan[],
  today: IsoDate,
  indoor: readonly string[],
  unit: DistanceUnit,
): WatchWorkout[] {
  return runsAhead(plans, today, WATCH_DAYS)
    .filter(({ plan, run }) => !logFor(plan, run.id))
    .map(({ run }) => watchWorkout(run, indoor.includes(run.id) ? 'treadmill' : 'outdoor', unit));
}
