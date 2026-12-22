import { chainEnd, distanceMetres, stepDurationS } from '@openrun/engine';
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
import type { Measure, Measures, Text } from '@openrun/text';
import { shapeBars } from '@openrun/training';
import type { ArchivedPlan } from '@openrun/training';
import type { SessionState } from './dayState';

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

export const STRENGTH_TITLES: Record<StrengthSession['type'], string> = {
  lower: 'Lower body',
  upper: 'Upper body',
  full: 'Full body',
  core: 'Core',
};

const EFFORTS: readonly Effort[] = [1, 2, 3, 4, 5];

// How hard a planned activity is, in the three words the runner picks from
export const ACTIVITY_EFFORT_WORDS: Record<Effort, string> = {
  1: 'easy',
  2: 'easy',
  3: 'moderate',
  4: 'hard',
  5: 'hard',
};

export const ACTIVITY_EFFORT_TITLES: Record<Effort, string> = {
  1: 'Easy',
  2: 'Easy',
  3: 'Moderate',
  4: 'Hard',
  5: 'Hard',
};

// Such as "Planned · hard", or "Done" without an effort. A past one not done says only its effort,
// as a past session says no state
export function activityNote(s: ActivitySession, state: SessionState): string | undefined {
  const { effort } = s;
  if (state === 'past') return effort === undefined ? undefined : ACTIVITY_EFFORT_TITLES[effort];
  const said = state === 'done' ? 'Done' : 'Planned';
  return effort === undefined ? said : `${said} · ${ACTIVITY_EFFORT_WORDS[effort]}`;
}

type ForActivity = Extract<Reason, { code: 'MOVED_FOR_ACTIVITY' | 'SHORTENED_FOR_ACTIVITY' }>;

// A run moved or shortened out of a planned activity's way says so, after its latest such change,
// while that activity is still in the plan
export function forActivityNote(s: RunSession, plan: Plan, text: Text): string | undefined {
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
  return `${how} for your ${text.activityNoun(type)}`;
}

// format: text.format, or its unbroken forms
export function sessionSize(s: RunSession, unit: DistanceUnit, format: Measures<string>): string {
  return s.estimatedDistanceM !== undefined
    ? format.distance(s.estimatedDistanceM, unit)
    : format.duration(s.estimatedDurationS);
}

const targetWord = (s: TuneUpSession): string => (s.goal ? 'Goal' : 'Predicted');

export const tuneUpTarget = (s: TuneUpSession, text: Text): string =>
  `${targetWord(s)} ${text.format.raceTime(s.targetTimeS)}`;

export const tuneUpTargetParts = (s: TuneUpSession, text: Text): Measure => [
  { text: targetWord(s), num: false },
  ...text.format.raceTimeParts(s.targetTimeS),
];

// As the plan header names it: the race's name, else its distance, else the kind of plan
export function planName(request: PlanRequest, unit: DistanceUnit, text: Text): string {
  if (request.kind !== 'race') return KIND_NAMES[request.kind];
  return (
    request.race.name ||
    `${text.format.raceDistance(distanceMetres(request.race.distance), unit)} race`
  );
}

// From the first session on. end: the day an open-ended base stopped as its follower took over
export function planDates(plan: Plan, text: Text, end: IsoDate = chainEnd(plan)): string {
  const first = plan.weeks.flatMap((w) => w.sessions)[0]?.date ?? plan.request.startDate;
  return text.format.dateRange(first, end);
}

// unbroken: the name and the size keep each number on one line with its unit
export function sessionRowText(
  s: Session,
  unit: DistanceUnit,
  text: Text,
  { unbroken = false }: { unbroken?: boolean } = {},
): { name: string; size: string; note?: string } {
  const name = unbroken ? text.unbrokenSessionName(s, unit) : text.sessionName(s, unit);
  const format = unbroken ? text.format.unbroken : text.format;
  switch (s.kind) {
    case 'run':
      return { name, size: sessionSize(s, unit, format) };
    case 'race':
      return { name, size: format.raceDistance(s.distanceM, unit) };
    case 'tuneUp':
      return {
        name,
        size: format.raceDistance(s.distanceM, unit),
        note: `Tune-up · ${tuneUpTarget(s, text)}`,
      };
    case 'strength':
      return {
        name,
        size: format.minutes(s.minutes),
        note: `${STRENGTH_WORDS[s.type]}, ${s.intensity}`,
      };
    case 'activity':
      return { name, size: format.hoursMinutes(s.minutes * 60) };
  }
}

// The note of sessionRowText as a line of its own
export const noteTitle = (s: Session, note: string | undefined): string | undefined =>
  s.kind === 'strength' ? `${STRENGTH_TITLES[s.type]}, ${s.intensity}` : note;

export function strengthItemText(
  item: StrengthItem,
  text: Text,
  format: Measures<string> = text.format,
): string {
  return `${text.exercise(item.exerciseId)} ${format.sets(item.sets, item)}${item.perSide ? ' each side' : ''}`;
}

const isPurpose = (r: Reason) => r.code === 'SESSION_PURPOSE';

export function purposeText(s: Session, unit: DistanceUnit, text: Text): string | undefined {
  const purpose = s.why.find(isPurpose);
  return purpose && text.reason(purpose, unit);
}

export function whyTexts(s: Session, unit: DistanceUnit, text: Text): string[] {
  const purpose = s.why.find(isPurpose);
  return s.why.filter((r) => r !== purpose).map((r) => text.reason(r, unit));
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
export function mainPaceParts(
  s: RunSession,
  profile: Profile,
  mode: Mode,
  unit: DistanceUnit,
  text: Text,
): Measure | undefined {
  const effort = dayEffort(s, profile);
  let main: Step | undefined;
  for (const step of [s.warmup, ...s.blocks.flatMap((b) => b.steps), s.cooldown]) {
    if (step?.target.effort !== effort) continue;
    if (!main || stepDurationS(step, profile) > stepDurationS(main, profile)) main = step;
  }
  const { paceRangeParts, paceCeilingParts, speedRangeParts, speedCeilingParts } = text.format;
  return (
    main &&
    stepPace(main, mode, unit, {
      paceRange: paceRangeParts,
      paceCeiling: paceCeilingParts,
      speedRange: speedRangeParts,
      speedCeiling: speedCeilingParts,
    })
  );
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
export function stepGoalParts(step: Step, s: RunSession, unit: DistanceUnit, text: Text): Measure {
  const { goal } = step;
  const trial = s.templateId === 'time-trial-5k' && s.blocks.some((b) => b.steps.includes(step));
  return trial && goal.type === 'distance'
    ? text.format.raceDistanceParts(goal.metres, unit)
    : text.format.stepGoalParts(goal, unit);
}

type PaceForms<T> = Pick<Measures<T>, 'paceRange' | 'paceCeiling' | 'speedRange' | 'speedCeiling'>;

function stepPace<T>(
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

// format: text.format, or its unbroken forms
export function stepTarget(
  step: Step,
  mode: Mode,
  unit: DistanceUnit,
  format: PaceForms<string>,
): string {
  const pace = stepPace(step, mode, unit, format);
  if (pace !== undefined) return pace;
  const { hrZone, effort } = step.target;
  if (hrZone !== undefined) return `HR zone ${hrZone}`;
  return EFFORT_NAMES[effort];
}

export function stepName(step: Step, mode: Mode): string {
  if (step.kind === 'run') return 'Run';
  if (step.kind === 'walk') return 'Walk';
  return mode === 'treadmill' ? 'Walk' : 'Recover';
}
