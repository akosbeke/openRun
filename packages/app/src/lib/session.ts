import { distanceMetres, explain } from '@openrun/engine';
import type {
  Block,
  Effort,
  PhaseName,
  PlanKind,
  Plan,
  PlanRequest,
  Profile,
  Reason,
  RunSession,
  Session,
  Step,
  StrengthItem,
  TuneUpSession,
} from '@openrun/engine';
import {
  formatDuration,
  formatKm,
  formatPaceCeiling,
  formatPaceRange,
  formatRaceTime,
  formatSpeed,
  formatSpeedRange,
} from './format';

export type Mode = 'outdoor' | 'treadmill';
export type ShapeBar = { weight: number; effort: Effort; rest: boolean };
export type StepSection = {
  title: 'Warm-up' | 'Main' | 'Cool-down';
  blocks: readonly Block[];
};

export const EFFORT_NAMES: Record<Effort, string> = {
  1: 'Recovery',
  2: 'Easy',
  3: 'Steady',
  4: 'Threshold',
  5: 'Hard',
};

export const KIND_NAMES: Record<Exclude<PlanKind, 'race'>, string> = {
  runWalk: 'Run/walk plan',
  base: 'Base plan',
  recovery: 'Recovery plan',
};

export const PHASE_NAMES: Record<PhaseName, string> = {
  leadIn: 'Lead-in',
  runWalk: 'Run/walk',
  base: 'Base',
  build: 'Build',
  peak: 'Peak',
  taper: 'Taper',
  recovery: 'Recovery',
};

const STRENGTH_WORDS = {
  lower: 'lower body',
  upper: 'upper body',
  full: 'full body',
  core: 'core',
} as const;

const FALLBACK_PACE = 420;
const OPEN_STEP_S = 300;

export function sessionSize(s: RunSession): string {
  return s.estimatedDistanceM !== undefined
    ? formatKm(s.estimatedDistanceM)
    : formatDuration(s.estimatedDurationS);
}

export const tuneUpTarget = (s: TuneUpSession): string =>
  `${s.goal ? 'Goal' : 'Predicted'} ${formatRaceTime(s.targetTimeS)}`;

export function sessionRowText(s: Session): { name: string; size: string; note?: string } {
  switch (s.kind) {
    case 'run':
      return { name: s.name, size: sessionSize(s) };
    case 'race':
      return { name: s.name, size: formatKm(s.distanceM) };
    case 'tuneUp':
      return { name: s.name, size: formatKm(s.distanceM), note: `Tune-up · ${tuneUpTarget(s)}` };
    case 'strength':
      return {
        name: 'Strength',
        size: `${s.minutes} min`,
        note: `${STRENGTH_WORDS[s.type]}, ${s.intensity}`,
      };
  }
}

export function strengthItemText(item: StrengthItem): string {
  const amount = 'reps' in item ? `${item.reps}` : `${item.seconds} s`;
  return `${item.name} ${item.sets} × ${amount}${item.perSide ? ' each side' : ''}`;
}

export function headline(s: Session): string {
  switch (s.kind) {
    case 'run':
      return `${s.name}, ${sessionSize(s)}.`;
    case 'race':
    case 'tuneUp':
      return `${s.name}, ${formatKm(s.distanceM)}.`;
    case 'strength':
      return `Strength, ${STRENGTH_WORDS[s.type]}.`;
  }
}

// An empty race name counts as no name.
export function raceTitle(plan: Plan, fallback: string): string {
  return (plan.request.kind === 'race' && plan.request.race.name) || fallback;
}

// As the plan header names it: the race's name, else its distance, else the kind of plan
export function planName(request: PlanRequest): string {
  if (request.kind !== 'race') return KIND_NAMES[request.kind];
  return request.race.name || `${formatKm(distanceMetres(request.race.distance))} race`;
}

export function mainPaceText(s: RunSession, mode: Mode = 'outdoor'): string | undefined {
  let main: Step | undefined;
  for (const step of s.blocks.flatMap((b) => b.steps)) {
    if (!main || step.target.effort > main.target.effort) main = step;
  }
  if (main?.target.pace || main?.target.paceCeiling !== undefined) return stepTarget(main, mode);
  return undefined;
}

const isPurpose = (r: Reason) => r.code === 'SESSION_PURPOSE';

export function purposeText(s: Session): string | undefined {
  const purpose = s.why.find(isPurpose);
  return purpose && explain(purpose);
}

export function whyTexts(s: Session): string[] {
  const purpose = s.why.find(isPurpose);
  return s.why.filter((r) => r !== purpose).map(explain);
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

export function shapeBars(s: RunSession, profile: Profile): readonly ShapeBar[] {
  const bar = (step: Step): ShapeBar => ({
    weight: stepDurationS(step, profile),
    effort: step.target.effort,
    rest: step.kind === 'recover' || step.kind === 'walk',
  });
  const main = s.blocks.flatMap((b) =>
    Array.from({ length: b.repeat }, () => b.steps.map(bar)).flat(),
  );
  return [...(s.warmup ? [bar(s.warmup)] : []), ...main, ...(s.cooldown ? [bar(s.cooldown)] : [])];
}

const RACE_BARS: readonly ShapeBar[] = [{ weight: 1, effort: 5, rest: false }];

export function sessionBars(s: Session, profile: Profile): readonly ShapeBar[] | 'strength' {
  switch (s.kind) {
    case 'run':
      return shapeBars(s, profile);
    case 'race':
    case 'tuneUp':
      return RACE_BARS;
    case 'strength':
      return 'strength';
  }
}

export function stepSections(s: RunSession): StepSection[] {
  const single = (step: Step): Block => ({ repeat: 1, steps: [step] });
  const sections: StepSection[] = [];
  if (s.warmup) sections.push({ title: 'Warm-up', blocks: [single(s.warmup)] });
  if (s.blocks.length > 0) sections.push({ title: 'Main', blocks: s.blocks });
  if (s.cooldown) sections.push({ title: 'Cool-down', blocks: [single(s.cooldown)] });
  return sections;
}

export function stepTarget(step: Step, mode: Mode): string {
  const { pace, paceCeiling, hrZone, effort } = step.target;
  if (pace) return mode === 'outdoor' ? formatPaceRange(pace) : formatSpeedRange(pace);
  if (paceCeiling !== undefined) {
    return mode === 'outdoor'
      ? formatPaceCeiling(paceCeiling)
      : `up to ${formatSpeed(paceCeiling)}`;
  }
  if (hrZone !== undefined) return `HR zone ${hrZone}`;
  return EFFORT_NAMES[effort];
}

export function stepName(step: Step, mode: Mode): string {
  if (step.kind === 'run') return 'Run';
  if (step.kind === 'walk') return 'Walk';
  return mode === 'treadmill' ? 'Walk' : 'Recover';
}
