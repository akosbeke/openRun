import { InvalidRequestError } from './errors.js';
import { HR_ZONE_FOR_EFFORT } from './hr.js';
import { inUnit, runNameId } from './library.js';
import type { Template } from './library.js';
import {
  EDGE_FLOOR,
  EFFORT_BY_ZONE,
  FALLBACK_PACE,
  GOAL_ROUNDING,
  GRADIENT_TEMPLATES,
  MAIN_SET_ROUNDING_S,
  OPEN_STEP_S,
  PACE_WINDOW_S,
  TIME_TRIAL_DISTANCE_M,
  WARMUP,
} from './tables.js';
import type {
  Block,
  DistanceUnit,
  Effort,
  IsoDate,
  Profile,
  Reason,
  RunSession,
  Session,
  Step,
  StepGoal,
  StepTarget,
} from './types.js';
import { predictRaceTimeS } from './vdot.js';

type Zone = keyof typeof EFFORT_BY_ZONE;
type HardZone = 'M' | 'T' | 'I' | 'R';

export interface SessionInput {
  template: Template;
  date: IsoDate;
  slot: number;
  targetS: number;
  progress: number; // 0..1 through build and peak
  isCutback: boolean;
  profile: Profile;
  why: Reason[];
  unit: DistanceUnit;
  // Rounding steps cut from the warm-up, then from the cool-down, down to EDGE_FLOOR
  edgeCutSteps?: number;
}

// A step plus the pace used only to estimate its length
interface Piece {
  step: Step;
  estPace?: number;
}
interface Draft {
  repeat: number;
  pieces: Piece[];
}

// Within a day: runs and races first, then strength, then activities
export const SESSION_ORDER: Record<Session['kind'], number> = {
  run: 0,
  race: 0,
  tuneUp: 0,
  strength: 1,
  activity: 2,
};

export function sessionId(
  date: IsoDate,
  kind: 'run' | 'race' | 'tuneUp' | 'strength' | 'activity',
  slot: number,
): string {
  return `${date}-${kind}-${slot}`;
}

export function stepDurationS(step: Step, profile: Profile): number {
  const { goal, target } = step;
  if (goal.type === 'time') return goal.seconds;
  if (goal.type === 'open') return OPEN_STEP_S;
  const pace = target.pace
    ? (target.pace.fast + target.pace.slow) / 2
    : (target.paceCeiling ?? profile.conversionPace ?? profile.paces?.easyCeiling ?? FALLBACK_PACE);
  return (goal.metres / 1000) * pace;
}

function isHard(zone: Zone): zone is HardZone {
  return zone === 'M' || zone === 'T' || zone === 'I' || zone === 'R';
}

function roundTo(value: number, unit: number): number {
  return Math.max(unit, Math.round(value / unit) * unit);
}

function lerpRound(range: readonly [number, number], input: SessionInput, unit = 1): number {
  const [lo, hi] = range;
  if (input.isCutback) return lo;
  return Math.round((lo + (hi - lo) * input.progress) / unit) * unit;
}

function zonePace(profile: Profile, zone: Zone): number | undefined {
  const p = profile.paces;
  if (!p) return undefined;
  switch (zone) {
    case 'E':
    case 'rest':
      return profile.conversionPace ?? p.easyCeiling;
    case 'M':
    case 'effort':
      return p.marathon;
    case 'T':
      return p.threshold;
    case 'I':
      return p.interval;
    case 'R':
      return p.repetition;
  }
}

function requirePace(profile: Profile, zone: Zone): number {
  const pace = zonePace(profile, zone);
  if (pace === undefined) {
    throw new InvalidRequestError('profile', 'Distance steps need paces, but the profile has none');
  }
  return pace;
}

function piece(
  input: SessionInput,
  kind: Step['kind'],
  zone: Zone,
  goal: StepGoal,
  estPace = zonePace(input.profile, zone),
): Piece {
  const { profile, template } = input;
  const effort: Effort = EFFORT_BY_ZONE[zone];
  const paces = profile.paces;
  const hardPace =
    paces && isHard(zone) && !GRADIENT_TEMPLATES.includes(template.id)
      ? zonePace(profile, zone)
      : undefined;
  const target: StepTarget = {
    effort,
    ...(hardPace === undefined
      ? {}
      : { pace: { fast: hardPace - PACE_WINDOW_S, slow: hardPace + PACE_WINDOW_S } }),
    ...(paces && zone === 'E' ? { paceCeiling: paces.easyCeiling } : {}),
    ...(profile.hrZones ? { hrZone: HR_ZONE_FOR_EFFORT[effort] } : {}),
  };
  return { step: { kind, goal, target }, ...(estPace === undefined ? {} : { estPace }) };
}

const timeGoal = (seconds: number): StepGoal => ({ type: 'time', seconds });
const distanceGoal = (metres: number): StepGoal => ({ type: 'distance', metres });

// A session-level amount of time in the plan's unit: metres at the zone pace, or 5-minute steps
function sizedGoal(input: SessionInput, zone: Zone, seconds: number): StepGoal {
  if (input.profile.planBy === 'time') return timeGoal(roundTo(seconds, GOAL_ROUNDING.timeS));
  const metres = (seconds / requirePace(input.profile, zone)) * 1000;
  return distanceGoal(roundTo(metres, GOAL_ROUNDING.distanceM[input.unit]));
}

// The easy remainder of a session with reps, not rounded to a goal step, so the session fills its
// target exactly
function exactGoal(input: SessionInput, seconds: number): StepGoal {
  if (input.profile.planBy === 'time') return timeGoal(Math.round(seconds));
  const metres = (seconds / requirePace(input.profile, 'E')) * 1000;
  return distanceGoal(
    input.unit === 'mi' ? roundTo(metres, GOAL_ROUNDING.distanceM.mi) : Math.round(metres),
  );
}

export const easyPaceS = (profile: Profile): number => requirePace(profile, 'E');

export function easyStepS(profile: Profile, unit: DistanceUnit): number {
  return profile.planBy === 'time'
    ? GOAL_ROUNDING.timeS
    : (GOAL_ROUNDING.distanceM[unit] / 1000) * easyPaceS(profile);
}

function rest(input: SessionInput, seconds: number, walk: boolean): Piece {
  return piece(input, walk ? 'walk' : 'recover', 'rest', timeGoal(seconds));
}

function repBlock(count: number, rep: Piece, recovery: Piece): Draft {
  return { repeat: count, pieces: [rep, recovery] };
}

function unsupported(template: Template, why: string): InvalidRequestError {
  return new InvalidRequestError('template', `Template "${template.id}" ${why}`);
}

function mainBlocks(input: SessionInput): Draft[] {
  const { template, profile } = input;
  const p = template.params;
  const zone: Zone = template.zone === 'effort' ? 'effort' : (template.zone as HardZone | 'E');
  switch (p.kind) {
    case 'reps': {
      if (p.repM !== undefined && profile.planBy === 'time') {
        throw unsupported(template, 'is defined by distance and cannot be planned by time');
      }
      const goal =
        p.repM !== undefined
          ? distanceGoal(p.repM)
          : p.repS !== undefined
            ? timeGoal(p.repS)
            : undefined;
      if (!goal) throw unsupported(template, 'defines neither a rep distance nor a rep time');
      return [
        repBlock(
          lerpRound(p.count, input),
          piece(input, 'run', zone, goal),
          rest(input, p.recoverS, p.recoverWalk),
        ),
      ];
    }
    case 'ladder': {
      if (profile.planBy === 'time') {
        throw unsupported(template, 'is defined by distance and cannot be planned by time');
      }
      const pieces = p.repsM.flatMap((m, i) => [
        ...(i > 0 ? [rest(input, p.recoverS, p.recoverWalk)] : []),
        piece(input, 'run', zone, distanceGoal(m)),
      ]);
      return [{ repeat: 1, pieces }];
    }
    case 'blockThenReps':
      return [
        {
          repeat: 1,
          pieces: [
            piece(input, 'run', 'T', timeGoal(lerpRound(p.blockS, input, MAIN_SET_ROUNDING_S))),
          ],
        },
        repBlock(
          lerpRound(p.count, input),
          piece(input, 'run', 'I', timeGoal(p.repS)),
          rest(input, p.recoverS, false),
        ),
      ];
    case 'continuous':
      return [
        {
          repeat: 1,
          pieces: [
            piece(input, 'run', zone, timeGoal(lerpRound(p.mainS, input, MAIN_SET_ROUNDING_S))),
          ],
        },
      ];
    case 'mixed':
      return [
        {
          repeat: 1,
          pieces: p.segments.map((seg) =>
            piece(input, 'run', seg.zone, sizedGoal(input, seg.zone, seg.share * input.targetS)),
          ),
        },
      ];
    case 'easyWithReps': {
      const count = lerpRound(p.count, input);
      const easyS = input.targetS - count * (p.repS + p.recoverS);
      if (easyS < GOAL_ROUNDING.timeS / 2) {
        throw unsupported(template, 'does not fit the session time');
      }
      return [
        { repeat: 1, pieces: [piece(input, 'run', 'E', exactGoal(input, easyS))] },
        repBlock(
          count,
          piece(input, 'run', p.zone, timeGoal(p.repS)),
          rest(input, p.recoverS, false),
        ),
      ];
    }
    case 'none':
      return [
        {
          repeat: 1,
          pieces: [piece(input, 'run', 'E', sizedGoal(input, 'E', input.targetS))],
        },
      ];
  }
}

function timeTrialBlocks(input: SessionInput): Draft[] {
  const { vdot } = input.profile;
  const goal = distanceGoal(TIME_TRIAL_DISTANCE_M);
  if (vdot === undefined || input.profile.paces === undefined) {
    throw new InvalidRequestError('profile', 'time trial needs a VDOT');
  }
  const pace = predictRaceTimeS(vdot, TIME_TRIAL_DISTANCE_M) / (TIME_TRIAL_DISTANCE_M / 1000);
  const { step } = piece(input, 'run', 'R', goal);
  const target: StepTarget = {
    ...step.target,
    pace: { fast: pace - PACE_WINDOW_S, slow: pace + PACE_WINDOW_S },
  };
  return [{ repeat: 1, pieces: [{ step: { ...step, target }, estPace: pace }] }];
}

function pieceSeconds(p: Piece): number {
  const { goal } = p.step;
  if (goal.type === 'time') return goal.seconds;
  if (goal.type === 'open') return 0;
  if (p.estPace === undefined) {
    throw new InvalidRequestError('profile', 'Distance steps need a pace to estimate their length');
  }
  return (goal.metres / 1000) * p.estPace;
}

function pieceMetres(p: Piece): number {
  const { goal } = p.step;
  if (goal.type === 'distance') return goal.metres;
  if (goal.type === 'open' || p.estPace === undefined) return 0;
  return (goal.seconds / p.estPace) * 1000;
}

const sumOver = (drafts: Draft[], measure: (p: Piece) => number): number =>
  drafts.reduce((sum, d) => sum + d.repeat * d.pieces.reduce((s, p) => s + measure(p), 0), 0);

// The warm-up and cool-down less `steps` rounding steps, warm-up first, never below the floors
function cutEdges(
  edges: readonly [number, number],
  floors: readonly [number, number],
  step: number,
  steps = 0,
): [number, number] {
  const [warm, cool] = edges;
  const room = (value: number, floor: number) => Math.max(0, Math.round((value - floor) / step));
  const warmCut = Math.min(steps, room(warm, floors[0]));
  const coolCut = Math.min(steps - warmCut, room(cool, floors[1]));
  return [warm - warmCut * step, cool - coolCut * step];
}

function warmupAndCooldown(input: SessionInput, mainS: number): { warmup: Piece; cooldown: Piece } {
  const chunks = (chunkS: number) => mainS / chunkS;
  if (input.profile.planBy === 'time') {
    const w = WARMUP.time;
    const f = EDGE_FLOOR.time;
    const warmS = Math.min(w.maxS, w.baseS + w.perChunkS * chunks(w.chunkS));
    const [warm, cool] = cutEdges(
      [roundTo(warmS, w.roundS), w.cooldownS],
      [f.warmupS, f.cooldownS],
      w.roundS,
      input.edgeCutSteps,
    );
    return {
      warmup: piece(input, 'run', 'E', timeGoal(warm)),
      cooldown: piece(input, 'run', 'E', timeGoal(cool)),
    };
  }
  const w = WARMUP.distance[input.unit];
  const f = EDGE_FLOOR.distance[input.unit];
  const warmM = Math.min(w.maxM, w.baseM + w.perChunkM * chunks(w.chunkS));
  const [warm, cool] = cutEdges(
    [roundTo(warmM, w.roundM), mainS >= w.longMainS ? w.longCooldownM : w.cooldownM],
    [f.warmupM, f.cooldownM],
    w.roundM,
    input.edgeCutSteps,
  );
  return {
    warmup: piece(input, 'run', 'E', distanceGoal(warm)),
    cooldown: piece(input, 'run', 'E', distanceGoal(cool)),
  };
}

// Templates whose length follows targetS; the others follow progress alone
export const sizedByTarget = (template: Template): boolean =>
  ['none', 'mixed', 'easyWithReps'].includes(template.params.kind);

// Seconds of a run without its warm-up and cool-down
export function mainSetS(run: RunSession, profile: Profile): number {
  const estPace = zonePace(profile, 'E');
  const edgeS = (step: Step | undefined) =>
    step ? pieceSeconds({ step, ...(estPace === undefined ? {} : { estPace }) }) : 0;
  return run.estimatedDurationS - edgeS(run.warmup) - edgeS(run.cooldown);
}

export function buildRunSession(rawInput: SessionInput): RunSession {
  const input = { ...rawInput, template: inUnit(rawInput.template, rawInput.unit) };
  const { template, profile } = input;
  if (!(input.progress >= 0 && input.progress <= 1)) {
    throw new InvalidRequestError(
      'progress',
      `progress must be within 0..1, got ${input.progress}`,
    );
  }
  if (sizedByTarget(template) && !(Number.isFinite(input.targetS) && input.targetS > 0)) {
    throw new InvalidRequestError('targetS', `targetS must be positive, got ${input.targetS}`);
  }
  const main = template.zone === 'test' ? timeTrialBlocks(input) : mainBlocks(input);
  const edges = template.quality
    ? warmupAndCooldown(input, sumOver(main, pieceSeconds))
    : undefined;
  const drafts: Draft[] = [
    ...(edges ? [{ repeat: 1, pieces: [edges.warmup] }] : []),
    ...main,
    ...(edges ? [{ repeat: 1, pieces: [edges.cooldown] }] : []),
  ];
  const blocks: Block[] = main.map((d) => ({
    repeat: d.repeat,
    steps: d.pieces.map((p) => p.step),
  }));
  const efforts = drafts.flatMap((d) => d.pieces.map((p) => p.step.target.effort));
  return {
    kind: 'run',
    id: sessionId(input.date, 'run', input.slot),
    date: input.date,
    templateId: template.id,
    nameId: runNameId(template.id, input.unit),
    purpose: template.purpose,
    quality: template.quality,
    effort: Math.max(...efforts) as Effort,
    why: input.why,
    estimatedDurationS: Math.round(sumOver(drafts, pieceSeconds)),
    ...(profile.paces ? { estimatedDistanceM: Math.round(sumOver(drafts, pieceMetres)) } : {}),
    ...(edges ? { warmup: edges.warmup.step, cooldown: edges.cooldown.step } : {}),
    blocks,
  };
}
