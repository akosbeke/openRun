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
  readonly id: string;
  readonly name: string;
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
type Row = readonly [
  id: string,
  name: string,
  movement: Movement,
  needs: StrengthEquipment,
  ...flags: Flag[],
];

const ROWS: readonly Row[] = [
  ['back-squat', 'Back squat', 'squat', 'gym'],
  ['leg-press', 'Leg press', 'squat', 'gym'],
  ['goblet-squat', 'Goblet squat', 'squat', 'dumbbells'],
  ['dumbbell-front-squat', 'Dumbbell front squat', 'squat', 'dumbbells'],
  ['bodyweight-squat', 'Bodyweight squat', 'squat', 'none'],
  ['tempo-squat', 'Tempo squat', 'squat', 'none'],
  ['wall-sit', 'Wall sit', 'squat', 'none', 'timed'],

  ['romanian-deadlift', 'Romanian deadlift', 'hinge', 'gym'],
  ['trap-bar-deadlift', 'Trap-bar deadlift', 'hinge', 'gym'],
  ['barbell-hip-thrust', 'Barbell hip thrust', 'hinge', 'gym'],
  ['dumbbell-romanian-deadlift', 'Dumbbell Romanian deadlift', 'hinge', 'dumbbells'],
  ['kettlebell-swing', 'Kettlebell swing', 'hinge', 'dumbbells'],
  ['dumbbell-hip-thrust', 'Dumbbell hip thrust', 'hinge', 'dumbbells'],
  ['glute-bridge', 'Glute bridge', 'hinge', 'none'],
  ['single-leg-glute-bridge', 'Single-leg glute bridge', 'hinge', 'none', 'perSide'],
  ['bodyweight-good-morning', 'Bodyweight good morning', 'hinge', 'none'],

  ['barbell-reverse-lunge', 'Barbell reverse lunge', 'singleLeg', 'gym'],
  ['bulgarian-split-squat', 'Bulgarian split squat', 'singleLeg', 'dumbbells', 'perSide'],
  ['dumbbell-step-up', 'Dumbbell step-up', 'singleLeg', 'dumbbells', 'perSide'],
  [
    'single-leg-romanian-deadlift',
    'Single-leg Romanian deadlift',
    'singleLeg',
    'dumbbells',
    'perSide',
  ],
  ['reverse-lunge', 'Reverse lunge', 'singleLeg', 'none', 'perSide'],
  ['step-up', 'Step-up', 'singleLeg', 'none', 'perSide'],
  ['step-down', 'Step-down', 'singleLeg', 'none', 'perSide'],
  ['split-squat', 'Split squat', 'singleLeg', 'none', 'perSide'],

  ['seated-calf-raise', 'Seated calf raise', 'calf', 'gym'],
  ['dumbbell-calf-raise', 'Dumbbell calf raise', 'calf', 'dumbbells'],
  ['standing-calf-raise', 'Standing calf raise', 'calf', 'none'],
  ['single-leg-calf-raise', 'Single-leg calf raise', 'calf', 'none', 'perSide'],
  ['eccentric-calf-lower', 'Eccentric calf lower', 'calf', 'none', 'perSide'],

  ['pogo-hops', 'Pogo hops', 'plyo', 'none'],
  ['box-jump', 'Box jump', 'plyo', 'gym'],
  ['skater-hops', 'Skater hops', 'plyo', 'none'],
  ['split-squat-jumps', 'Split-squat jumps', 'plyo', 'none'],

  ['hip-abduction-machine', 'Hip abduction machine', 'hipStability', 'gym'],
  ['cable-hip-abduction', 'Cable hip abduction', 'hipStability', 'gym', 'perSide'],
  ['banded-lateral-walk', 'Banded lateral walk', 'hipStability', 'dumbbells'],
  ['side-lying-leg-raise', 'Side-lying leg raise', 'hipStability', 'none', 'perSide'],
  ['clamshell', 'Clamshell', 'hipStability', 'none', 'perSide'],
  ['fire-hydrant', 'Fire hydrant', 'hipStability', 'none', 'perSide'],
  ['copenhagen-plank', 'Copenhagen plank', 'hipStability', 'dumbbells', 'timed', 'perSide'],

  ['tibialis-raise', 'Tibialis raise', 'foot', 'none'],
  ['toe-yoga', 'Toe yoga', 'foot', 'none'],
  ['short-foot', 'Short-foot exercise', 'foot', 'none', 'perSide'],
  ['heel-walk', 'Heel walk', 'foot', 'none', 'timed'],
  ['toe-walk', 'Toe walk', 'foot', 'none', 'timed'],

  ['ab-wheel-rollout', 'Ab wheel rollout', 'antiExtension', 'gym'],
  ['plank', 'Plank', 'antiExtension', 'none', 'timed'],
  ['dead-bug', 'Dead bug', 'antiExtension', 'none'],
  ['hollow-hold', 'Hollow hold', 'antiExtension', 'none', 'timed'],

  ['cable-pallof-press', 'Cable Pallof press', 'antiRotation', 'gym', 'perSide'],
  ['pallof-press', 'Pallof press', 'antiRotation', 'dumbbells', 'perSide'],
  ['bird-dog', 'Bird dog', 'antiRotation', 'none'],
  ['plank-shoulder-tap', 'Plank shoulder tap', 'antiRotation', 'none'],
  ['plank-arm-reach', 'Plank arm reach', 'antiRotation', 'none'],

  ['cable-suitcase-hold', 'Cable suitcase hold', 'lateralCore', 'gym', 'timed', 'perSide'],
  ['suitcase-carry', 'Suitcase carry', 'lateralCore', 'dumbbells', 'timed', 'perSide'],
  ['side-plank', 'Side plank', 'lateralCore', 'none', 'timed', 'perSide'],
  ['side-plank-hip-dip', 'Side plank hip dip', 'lateralCore', 'none', 'perSide'],
  ['side-plank-leg-raise', 'Side plank leg raise', 'lateralCore', 'none', 'perSide'],

  ['single-leg-balance-reach', 'Single-leg balance reach', 'balance', 'none', 'perSide'],
  [
    'single-leg-stance-eyes-closed',
    'Single-leg stance, eyes closed',
    'balance',
    'none',
    'timed',
    'perSide',
  ],
  [
    'single-leg-towel-balance',
    'Single-leg balance on a folded towel',
    'balance',
    'none',
    'timed',
    'perSide',
  ],
  ['airplane-balance', 'Airplane balance', 'balance', 'none', 'perSide'],

  ['bench-press', 'Bench press', 'push', 'gym'],
  ['cable-chest-press', 'Cable chest press', 'push', 'gym'],
  ['dumbbell-bench-press', 'Dumbbell bench press', 'push', 'dumbbells'],
  ['dumbbell-floor-press', 'Dumbbell floor press', 'push', 'dumbbells'],
  ['push-up', 'Push-up', 'push', 'none'],
  ['incline-push-up', 'Incline push-up', 'push', 'none'],
  ['feet-elevated-push-up', 'Feet-elevated push-up', 'push', 'none'],

  ['barbell-row', 'Barbell row', 'pull', 'gym'],
  ['seated-cable-row', 'Seated cable row', 'pull', 'gym'],
  ['dumbbell-row', 'Dumbbell row', 'pull', 'dumbbells', 'perSide'],
  ['band-pull-apart', 'Band pull-apart', 'pull', 'dumbbells'],
  ['inverted-row', 'Inverted row', 'pull', 'gym'],
  ['prone-t-raise', 'Prone T raise', 'pull', 'none'],
  ['towel-door-row', 'Towel door row', 'pull', 'none'],

  ['overhead-press', 'Overhead press', 'verticalPush', 'gym'],
  ['landmine-press', 'Landmine press', 'verticalPush', 'gym', 'perSide'],
  ['dumbbell-shoulder-press', 'Dumbbell shoulder press', 'verticalPush', 'dumbbells'],
  ['arnold-press', 'Arnold press', 'verticalPush', 'dumbbells'],
  ['pike-push-up', 'Pike push-up', 'verticalPush', 'none'],
  ['elevated-pike-push-up', 'Elevated pike push-up', 'verticalPush', 'none'],
  ['pike-shoulder-tap', 'Pike shoulder tap', 'verticalPush', 'none'],

  ['pull-up', 'Pull-up', 'verticalPull', 'gym'],
  ['lat-pulldown', 'Lat pulldown', 'verticalPull', 'gym'],
  ['band-pulldown', 'Band pulldown', 'verticalPull', 'dumbbells'],
  ['prone-y-raise', 'Prone Y raise', 'verticalPull', 'none'],

  ['cable-curl', 'Cable curl', 'arms', 'gym'],
  ['triceps-pushdown', 'Triceps pushdown', 'arms', 'gym'],
  ['dumbbell-curl', 'Dumbbell curl', 'arms', 'dumbbells'],
  ['hammer-curl', 'Hammer curl', 'arms', 'dumbbells'],
  ['overhead-triceps-extension', 'Overhead triceps extension', 'arms', 'dumbbells'],
];

export const EXERCISES: readonly Exercise[] = ROWS.map(([id, name, movement, needs, ...flags]) => ({
  id,
  name,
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
