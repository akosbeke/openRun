import { InvalidRequestError, PlanInvariantError } from './errors.js';
import { exercisesFor, RECIPES, type Exercise, type Movement } from './strengthLibrary.js';
import type { StrengthIntensity } from './tables.js';
import type { Plan, StrengthItem, StrengthMinutes, StrengthSession, Week } from './types.js';

const ITEM_COUNT: Record<StrengthMinutes, number> = { 20: 3, 30: 4, 45: 6, 60: 8, 75: 10 };

const MAIN: readonly Movement[] = [
  'squat',
  'hinge',
  'push',
  'pull',
  'verticalPush',
  'verticalPull',
];
const ACCESSORY: readonly Movement[] = ['singleLeg', 'calf', 'arms'];

interface RepsScheme {
  readonly sets: number;
  readonly reps: number;
}
interface Scheme extends RepsScheme {
  readonly seconds: number;
}

const MAIN_SCHEME: Record<StrengthIntensity, Scheme> = {
  light: { sets: 2, reps: 12, seconds: 30 },
  moderate: { sets: 3, reps: 8, seconds: 40 },
  heavy: { sets: 4, reps: 5, seconds: 45 },
};
const ACCESSORY_SCHEME: Record<StrengthIntensity, Scheme> = {
  light: { sets: 2, reps: 12, seconds: 30 },
  moderate: { sets: 3, reps: 10, seconds: 40 },
  heavy: { sets: 3, reps: 8, seconds: 45 },
};
const CORE_SCHEME: Record<StrengthIntensity, Scheme> = {
  light: { sets: 2, reps: 10, seconds: 30 },
  moderate: { sets: 3, reps: 12, seconds: 40 },
  heavy: { sets: 3, reps: 12, seconds: 45 },
};
const PLYO_SCHEME: RepsScheme = { sets: 3, reps: 5 };

// A new block starts at a phase change and after a cutback week, so exercises hold steady within one.
export function strengthBlocks(weeks: readonly Week[]): number[] {
  let block = 0;
  return weeks.map((week, i) => {
    const prev = weeks[i - 1];
    if (prev && (week.phase !== prev.phase || prev.isCutback)) block += 1;
    return block;
  });
}

function schemeFor(
  movement: Movement,
  intensity: StrengthIntensity,
  equipment: Plan['request']['strength']['equipment'],
): RepsScheme | Scheme {
  if (movement === 'plyo') return PLYO_SCHEME;
  if (MAIN.includes(movement)) {
    return equipment === 'none' ? ACCESSORY_SCHEME[intensity] : MAIN_SCHEME[intensity];
  }
  return (ACCESSORY.includes(movement) ? ACCESSORY_SCHEME : CORE_SCHEME)[intensity];
}

function itemFor(exercise: Exercise, scheme: RepsScheme | Scheme, weekIndex: number): StrengthItem {
  const base = {
    exerciseId: exercise.id,
    name: exercise.name,
    sets: scheme.sets,
    ...(exercise.perSide ? { perSide: true as const } : {}),
  };
  if (!exercise.timed) return { ...base, reps: scheme.reps };
  if (!('seconds' in scheme)) {
    throw new PlanInvariantError(
      'strengthExercise',
      weekIndex,
      `${exercise.id} is timed but its scheme has no seconds`,
    );
  }
  return { ...base, seconds: scheme.seconds };
}

export function strengthChecklist(plan: Plan, sessionId: string): readonly StrengthItem[] {
  const weekIndex = plan.weeks.findIndex((w) => w.sessions.some((s) => s.id === sessionId));
  const session = plan.weeks[weekIndex]?.sessions.find((s) => s.id === sessionId);
  if (session?.kind !== 'strength') {
    throw new InvalidRequestError('sessionId', 'is not a strength session of the plan');
  }
  const block = strengthBlocks(plan.weeks)[weekIndex];
  if (block === undefined) {
    throw new PlanInvariantError('strengthBlock', weekIndex, 'week has no strength block');
  }
  return checklistFor(plan, session, weekIndex, block);
}

function checklistFor(
  plan: Plan,
  session: StrengthSession,
  weekIndex: number,
  block: number,
): StrengthItem[] {
  const { equipment, focus } = plan.request.strength;
  const offset = block + (session.slot === 'B' ? 1 : 0);
  const recipe = RECIPES[focus][session.type].filter(
    (m) =>
      !(m === 'plyo' && session.intensity === 'light') && exercisesFor(m, equipment).length > 0,
  );
  const seen = new Map<Movement, number>();
  const items = recipe.slice(0, ITEM_COUNT[session.minutes]).map((movement) => {
    const occurrence = seen.get(movement) ?? 0;
    seen.set(movement, occurrence + 1);
    const options = exercisesFor(movement, equipment);
    const exercise = options[(offset + occurrence) % options.length];
    if (!exercise)
      throw new PlanInvariantError('strengthExercise', weekIndex, `no ${movement} exercise`);
    return itemFor(exercise, schemeFor(movement, session.intensity, equipment), weekIndex);
  });
  if (items.length < ITEM_COUNT[session.minutes]) {
    throw new PlanInvariantError(
      'strengthChecklist',
      weekIndex,
      `${session.id} has ${items.length} exercises, ${ITEM_COUNT[session.minutes]} needed`,
    );
  }
  return items;
}
