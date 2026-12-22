import type { StrengthEquipment, StrengthFocus } from './types.js';
import type { StrengthType } from './tables.js';

export type Movement =
  | 'squat'
  | 'hinge'
  | 'singleLeg'
  | 'calf'
  | 'plyo'
  | 'hipStability'
  | 'foot'
  | 'antiExtension'
  | 'antiRotation'
  | 'lateralCore'
  | 'balance'
  | 'push'
  | 'pull'
  | 'verticalPush'
  | 'verticalPull'
  | 'arms';

export interface Exercise {
  readonly id: ExerciseId;
  readonly movement: Movement;
  readonly equipment: readonly StrengthEquipment[];
  readonly timed?: true;
  readonly perSide?: true;
}

// The simplest setup an exercise needs; richer setups can do it too.
const LEVELS: Record<StrengthEquipment, readonly StrengthEquipment[]> = {
  none: ['gym', 'dumbbells', 'none'],
  dumbbells: ['gym', 'dumbbells'],
  gym: ['gym'],
};

type Flag = 'timed' | 'perSide';
type Row<Id extends string = string> = readonly [
  id: Id,
  movement: Movement,
  needs: StrengthEquipment,
  ...flags: Flag[],
];

const ROWS = [
  ['back-squat', 'squat', 'gym'],
  ['leg-press', 'squat', 'gym'],
  ['goblet-squat', 'squat', 'dumbbells'],
  ['dumbbell-front-squat', 'squat', 'dumbbells'],
  ['bodyweight-squat', 'squat', 'none'],
  ['tempo-squat', 'squat', 'none'],
  ['wall-sit', 'squat', 'none', 'timed'],

  ['romanian-deadlift', 'hinge', 'gym'],
  ['trap-bar-deadlift', 'hinge', 'gym'],
  ['barbell-hip-thrust', 'hinge', 'gym'],
  ['dumbbell-romanian-deadlift', 'hinge', 'dumbbells'],
  ['kettlebell-swing', 'hinge', 'dumbbells'],
  ['dumbbell-hip-thrust', 'hinge', 'dumbbells'],
  ['glute-bridge', 'hinge', 'none'],
  ['single-leg-glute-bridge', 'hinge', 'none', 'perSide'],
  ['bodyweight-good-morning', 'hinge', 'none'],

  ['barbell-reverse-lunge', 'singleLeg', 'gym'],
  ['bulgarian-split-squat', 'singleLeg', 'dumbbells', 'perSide'],
  ['dumbbell-step-up', 'singleLeg', 'dumbbells', 'perSide'],
  ['single-leg-romanian-deadlift', 'singleLeg', 'dumbbells', 'perSide'],
  ['reverse-lunge', 'singleLeg', 'none', 'perSide'],
  ['step-up', 'singleLeg', 'none', 'perSide'],
  ['step-down', 'singleLeg', 'none', 'perSide'],
  ['split-squat', 'singleLeg', 'none', 'perSide'],

  ['seated-calf-raise', 'calf', 'gym'],
  ['dumbbell-calf-raise', 'calf', 'dumbbells'],
  ['standing-calf-raise', 'calf', 'none'],
  ['single-leg-calf-raise', 'calf', 'none', 'perSide'],
  ['eccentric-calf-lower', 'calf', 'none', 'perSide'],

  ['pogo-hops', 'plyo', 'none'],
  ['box-jump', 'plyo', 'gym'],
  ['skater-hops', 'plyo', 'none'],
  ['split-squat-jumps', 'plyo', 'none'],

  ['hip-abduction-machine', 'hipStability', 'gym'],
  ['cable-hip-abduction', 'hipStability', 'gym', 'perSide'],
  ['banded-lateral-walk', 'hipStability', 'dumbbells'],
  ['side-lying-leg-raise', 'hipStability', 'none', 'perSide'],
  ['clamshell', 'hipStability', 'none', 'perSide'],
  ['fire-hydrant', 'hipStability', 'none', 'perSide'],
  ['copenhagen-plank', 'hipStability', 'dumbbells', 'timed', 'perSide'],

  ['tibialis-raise', 'foot', 'none'],
  ['toe-yoga', 'foot', 'none'],
  ['short-foot', 'foot', 'none', 'perSide'],
  ['heel-walk', 'foot', 'none', 'timed'],
  ['toe-walk', 'foot', 'none', 'timed'],

  ['ab-wheel-rollout', 'antiExtension', 'gym'],
  ['plank', 'antiExtension', 'none', 'timed'],
  ['dead-bug', 'antiExtension', 'none'],
  ['hollow-hold', 'antiExtension', 'none', 'timed'],

  ['cable-pallof-press', 'antiRotation', 'gym', 'perSide'],
  ['pallof-press', 'antiRotation', 'dumbbells', 'perSide'],
  ['bird-dog', 'antiRotation', 'none'],
  ['plank-shoulder-tap', 'antiRotation', 'none'],
  ['plank-arm-reach', 'antiRotation', 'none'],

  ['cable-suitcase-hold', 'lateralCore', 'gym', 'timed', 'perSide'],
  ['suitcase-carry', 'lateralCore', 'dumbbells', 'timed', 'perSide'],
  ['side-plank', 'lateralCore', 'none', 'timed', 'perSide'],
  ['side-plank-hip-dip', 'lateralCore', 'none', 'perSide'],
  ['side-plank-leg-raise', 'lateralCore', 'none', 'perSide'],

  ['single-leg-balance-reach', 'balance', 'none', 'perSide'],
  ['single-leg-stance-eyes-closed', 'balance', 'none', 'timed', 'perSide'],
  ['single-leg-towel-balance', 'balance', 'none', 'timed', 'perSide'],
  ['airplane-balance', 'balance', 'none', 'perSide'],

  ['bench-press', 'push', 'gym'],
  ['cable-chest-press', 'push', 'gym'],
  ['dumbbell-bench-press', 'push', 'dumbbells'],
  ['dumbbell-floor-press', 'push', 'dumbbells'],
  ['push-up', 'push', 'none'],
  ['incline-push-up', 'push', 'none'],
  ['feet-elevated-push-up', 'push', 'none'],

  ['barbell-row', 'pull', 'gym'],
  ['seated-cable-row', 'pull', 'gym'],
  ['dumbbell-row', 'pull', 'dumbbells', 'perSide'],
  ['band-pull-apart', 'pull', 'dumbbells'],
  ['inverted-row', 'pull', 'gym'],
  ['prone-t-raise', 'pull', 'none'],
  ['towel-door-row', 'pull', 'none'],

  ['overhead-press', 'verticalPush', 'gym'],
  ['landmine-press', 'verticalPush', 'gym', 'perSide'],
  ['dumbbell-shoulder-press', 'verticalPush', 'dumbbells'],
  ['arnold-press', 'verticalPush', 'dumbbells'],
  ['pike-push-up', 'verticalPush', 'none'],
  ['elevated-pike-push-up', 'verticalPush', 'none'],
  ['pike-shoulder-tap', 'verticalPush', 'none'],

  ['pull-up', 'verticalPull', 'gym'],
  ['lat-pulldown', 'verticalPull', 'gym'],
  ['band-pulldown', 'verticalPull', 'dumbbells'],
  ['prone-y-raise', 'verticalPull', 'none'],

  ['cable-curl', 'arms', 'gym'],
  ['triceps-pushdown', 'arms', 'gym'],
  ['dumbbell-curl', 'arms', 'dumbbells'],
  ['hammer-curl', 'arms', 'dumbbells'],
  ['overhead-triceps-extension', 'arms', 'dumbbells'],
] as const satisfies readonly Row[];

export type ExerciseId = (typeof ROWS)[number][0];

const TYPED_ROWS: readonly Row<ExerciseId>[] = ROWS;

export const EXERCISES: readonly Exercise[] = TYPED_ROWS.map(([id, movement, needs, ...flags]) => ({
  id,
  movement,
  equipment: LEVELS[needs],
  ...(flags.includes('timed') && { timed: true as const }),
  ...(flags.includes('perSide') && { perSide: true as const }),
}));

// Heads follow the spec; tails are extended so every recipe still fills ten
// exercises when plyo (light intensity) and arms (no equipment) are skipped.
const LOWER: readonly Movement[] = [
  'squat',
  'hinge',
  'singleLeg',
  'calf',
  'antiRotation',
  'plyo',
  'hipStability',
  'foot',
  'lateralCore',
  'antiExtension',
  'singleLeg',
  'calf',
];
const UPPER: readonly Movement[] = [
  'push',
  'pull',
  'verticalPush',
  'verticalPull',
  'antiExtension',
  'arms',
  'lateralCore',
  'arms',
  'push',
  'pull',
  'antiRotation',
  'hipStability',
];
const FULL: readonly Movement[] = [
  'squat',
  'push',
  'hinge',
  'pull',
  'singleLeg',
  'antiRotation',
  'calf',
  'verticalPush',
  'lateralCore',
  'verticalPull',
  'hipStability',
  'antiExtension',
];

export const RECIPES: Record<StrengthFocus, Record<StrengthType, readonly Movement[]>> = {
  overall: {
    lower: LOWER,
    upper: UPPER,
    full: FULL,
    core: [
      'antiExtension',
      'antiRotation',
      'lateralCore',
      'hipStability',
      'antiExtension',
      'antiRotation',
      'hipStability',
      'lateralCore',
      'foot',
      'balance',
      'calf',
      'singleLeg',
    ],
  },
  running: {
    lower: LOWER,
    upper: UPPER,
    full: FULL,
    core: [
      'antiRotation',
      'hipStability',
      'lateralCore',
      'foot',
      'antiExtension',
      'calf',
      'balance',
      'hipStability',
      'antiRotation',
      'foot',
      'lateralCore',
      'antiExtension',
    ],
  },
};

export function exercisesFor(
  movement: Movement,
  equipment: StrengthEquipment,
): readonly Exercise[] {
  return EXERCISES.filter((e) => e.movement === movement && e.equipment.includes(equipment));
}
