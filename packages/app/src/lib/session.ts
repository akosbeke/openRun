import { chainEnd, distanceMetres, explain, stepDurationS } from '@openrun/engine';
import type {
  ActivitySession,
  Block,
  DistanceUnit,
  Effort,
  IsoDate,
  PhaseName,
  Plan,
  PlanKind,
  PlanRequest,
  Profile,
  Reason,
  RunSession,
  Session,
  ShapeBar,
  Step,
  StrengthItem,
  StrengthSession,
  TuneUpSession,
} from '@openrun/engine';
import type { ArchivedPlan } from '@openrun/training';
import type { SessionState } from './dayState';
import {
  activityName,
  activityNoun,
  capitalized,
  formatDateRange,
  formatDistance,
  formatDuration,
  formatHoursMinutes,
  formatPaceCeiling,
  formatPaceRange,
  formatRaceDistance,
  formatRaceTime,
  formatSpeed,
  formatSpeedRange,
  formatStepGoal,
} from './format';

export type Mode = 'outdoor' | 'treadmill';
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

export const OUTCOME_NAMES: Record<ArchivedPlan['outcome'], string> = {
  completed: 'Completed',
  abandoned: 'Abandoned',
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

export const STRENGTH_WORDS = {
  lower: 'lower body',
  upper: 'upper body',
  full: 'full body',
  core: 'core',
} as const;

const EFFORTS: readonly Effort[] = [1, 2, 3, 4, 5];

// How hard a planned activity is, in the three words the runner picks from
export const ACTIVITY_EFFORT_WORDS: Record<Effort, string> = {
  1: 'easy',
  2: 'easy',
  3: 'moderate',
  4: 'hard',
  5: 'hard',
};

// Such as "Planned · hard", or "Done" without an effort. A past one not done says only its effort,
// as a past session says no state
export function activityNote(s: ActivitySession, state: SessionState): string | undefined {
  const effort = s.effort === undefined ? undefined : ACTIVITY_EFFORT_WORDS[s.effort];
  if (state === 'past') return effort === undefined ? undefined : capitalized(effort);
  return [state === 'done' ? 'Done' : 'Planned', ...(effort === undefined ? [] : [effort])].join(
    ' · ',
  );
}

type ForActivity = Extract<Reason, { code: 'MOVED_FOR_ACTIVITY' | 'SHORTENED_FOR_ACTIVITY' }>;

// A run moved or shortened out of a planned activity's way says so, after its latest such change,
// while that activity is still in the plan
export function forActivityNote(s: RunSession, plan: Plan): string | undefined {
  const reason = s.why
    .filter(
      (r): r is ForActivity =>
        r.code === 'MOVED_FOR_ACTIVITY' || r.code === 'SHORTENED_FOR_ACTIVITY',
    )
    .at(-1);
  if (!reason) return undefined;
  const { type, date } = reason.params;
  const planned = plan.weeks.some((w) =>
    w.sessions.some((a) => a.kind === 'activity' && a.type === type && a.date === date),
  );
  if (!planned) return undefined;
  const how = reason.code === 'MOVED_FOR_ACTIVITY' ? 'Moved' : 'Shortened';
  return `${how} for your ${activityNoun(type)}`;
}

export function sessionSize(s: RunSession, unit: DistanceUnit): string {
  return s.estimatedDistanceM !== undefined
    ? formatDistance(s.estimatedDistanceM, unit)
    : formatDuration(s.estimatedDurationS);
}

export const tuneUpTarget = (s: TuneUpSession): string =>
  `${s.goal ? 'Goal' : 'Predicted'} ${formatRaceTime(s.targetTimeS)}`;

// As the plan header names it: the race's name, else its distance, else the kind of plan
export function planName(request: PlanRequest, unit: DistanceUnit): string {
  if (request.kind !== 'race') return KIND_NAMES[request.kind];
  return (
    request.race.name || `${formatRaceDistance(distanceMetres(request.race.distance), unit)} race`
  );
}

// From the first session on. end: the day an open-ended base stopped as its follower took over
export function planDates(plan: Plan, end: IsoDate = chainEnd(plan)): string {
  const first = plan.weeks.flatMap((w) => w.sessions)[0]?.date ?? plan.request.startDate;
  return formatDateRange(first, end);
}

// request: of the session's plan. The engine names an unnamed race of another length in the
// plan's unit, so it is named as the plan header names it
export function sessionName(s: Session, request: PlanRequest, unit: DistanceUnit): string {
  if (s.kind === 'strength') return 'Strength';
  if (s.kind === 'activity') return activityName(s.type);
  if (s.kind === 'race' && request.kind === 'race' && !request.race.name) {
    const standard = typeof request.race.distance === 'string';
    return (standard && s.name) || planName(request, unit);
  }
  return s.name;
}

export function sessionRowText(
  s: Session,
  request: PlanRequest,
  unit: DistanceUnit,
): { name: string; size: string; note?: string } {
  const name = sessionName(s, request, unit);
  switch (s.kind) {
    case 'run':
      return { name, size: sessionSize(s, unit) };
    case 'race':
      return { name, size: formatRaceDistance(s.distanceM, unit) };
    case 'tuneUp':
      return {
        name,
        size: formatRaceDistance(s.distanceM, unit),
        note: `Tune-up · ${tuneUpTarget(s)}`,
      };
    case 'strength':
      return {
        name,
        size: `${s.minutes} min`,
        note: `${STRENGTH_WORDS[s.type]}, ${s.intensity}`,
      };
    case 'activity':
      return { name, size: formatHoursMinutes(s.minutes * 60) };
  }
}

export function strengthItemText(item: StrengthItem): string {
  const amount = 'reps' in item ? `${item.reps}` : `${item.seconds} s`;
  return `${item.name} ${item.sets} × ${amount}${item.perSide ? ' each side' : ''}`;
}

const isPurpose = (r: Reason) => r.code === 'SESSION_PURPOSE';

export function purposeText(s: Session, unit: DistanceUnit): string | undefined {
  const purpose = s.why.find(isPurpose);
  return purpose && explain(purpose, unit);
}

export function whyTexts(s: Session, unit: DistanceUnit): string[] {
  const purpose = s.why.find(isPurpose);
  return s.why.filter((r) => r !== purpose).map((r) => explain(r, unit));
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

// How hard a day is as a whole: a quality run counts as its hardest part, any other run as the effort
// it spends the most time at, so a few strides don't make an easy run hard. Walks and jogs between
// easy running don't make it a recovery run, however long they are
export function dayEffort(
  s: Exclude<Session, StrengthSession | ActivitySession>,
  profile: Profile,
): Effort {
  if (s.kind !== 'run' || s.quality) return s.effort;
  const bars = shapeBars(s, profile);
  const share = (effort: Effort) =>
    bars.reduce((sum, b) => (b.effort === effort ? sum + b.weight : sum), 0);
  const most = EFFORTS.reduce((top, effort) => (share(effort) > share(top) ? effort : top));
  return most === 1 && share(2) > 0 ? 2 : most;
}

// The pace of the part that gives the day its effort; of several such steps, the longest
export function mainPaceText(
  s: RunSession,
  profile: Profile,
  mode: Mode,
  unit: DistanceUnit,
): string | undefined {
  const effort = dayEffort(s, profile);
  let main: Step | undefined;
  for (const step of [s.warmup, ...s.blocks.flatMap((b) => b.steps), s.cooldown]) {
    if (step?.target.effort !== effort) continue;
    if (!main || stepDurationS(step, profile) > stepDurationS(main, profile)) main = step;
  }
  if (main?.target.pace || main?.target.paceCeiling !== undefined)
    return stepTarget(main, mode, unit);
  return undefined;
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
    case 'activity':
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

// s: the session the step is in. The 5 km of a time trial is named as a race
export function stepGoal(step: Step, s: RunSession, unit: DistanceUnit): string {
  const { goal } = step;
  const trial = s.templateId === 'time-trial-5k' && s.blocks.some((b) => b.steps.includes(step));
  return trial && goal.type === 'distance'
    ? formatRaceDistance(goal.metres, unit)
    : formatStepGoal(goal, unit);
}

export function stepTarget(step: Step, mode: Mode, unit: DistanceUnit): string {
  const { pace, paceCeiling, hrZone, effort } = step.target;
  if (pace) return mode === 'outdoor' ? formatPaceRange(pace, unit) : formatSpeedRange(pace, unit);
  if (paceCeiling !== undefined) {
    return mode === 'outdoor'
      ? formatPaceCeiling(paceCeiling, unit)
      : `up to ${formatSpeed(paceCeiling, unit)}`;
  }
  if (hrZone !== undefined) return `HR zone ${hrZone}`;
  return EFFORT_NAMES[effort];
}

export function stepName(step: Step, mode: Mode): string {
  if (step.kind === 'run') return 'Run';
  if (step.kind === 'walk') return 'Walk';
  return mode === 'treadmill' ? 'Walk' : 'Recover';
}
