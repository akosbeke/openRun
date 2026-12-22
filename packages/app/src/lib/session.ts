import { chainEnd, stepDurationS } from '@openrun/engine';
import type {
  ActivitySession,
  ActivityType,
  Block,
  DistanceUnit,
  Effort,
  IsoDate,
  Plan,
  Profile,
  Reason,
  RunSession,
  Session,
  ShapeBar,
  Step,
  StrengthSession,
} from '@openrun/engine';
import type { Measure, Measures, StepGroup, Text } from '@openrun/text';
import { shapeBars } from '@openrun/training';

export type Mode = 'outdoor' | 'treadmill';
export type StepSection = {
  group: StepGroup;
  blocks: readonly Block[];
};

const EFFORTS: readonly Effort[] = [1, 2, 3, 4, 5];

type ForActivity = Extract<Reason, { code: 'MOVED_FOR_ACTIVITY' | 'SHORTENED_FOR_ACTIVITY' }>;

// The planned activity a run was moved or shortened for, after its latest such change, while that
// activity is still in the plan
export function changedForActivity(
  s: RunSession,
  plan: Plan,
): { code: ForActivity['code']; type: ActivityType } | undefined {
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
  return planned ? { code: reason.code, type } : undefined;
}

// From the first session on. end: the day an open-ended base stopped as its follower took over
export function planDates(plan: Plan, text: Text, end: IsoDate = chainEnd(plan)): string {
  const first = plan.weeks.flatMap((w) => w.sessions)[0]?.date ?? plan.request.startDate;
  return text.format.dateRange(first, end);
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
  if (s.warmup) sections.push({ group: 'warmup', blocks: [single(s.warmup)] });
  if (s.blocks.length > 0) sections.push({ group: 'main', blocks: s.blocks });
  if (s.cooldown) sections.push({ group: 'cooldown', blocks: [single(s.cooldown)] });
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
  text: Text,
  format: PaceForms<string> = text.format,
): string {
  const pace = stepPace(step, mode, unit, format);
  if (pace !== undefined) return pace;
  const { hrZone, effort } = step.target;
  return hrZone === undefined ? text.effortName[effort] : text.plan.session.hrZone(hrZone);
}

// Whether stepTarget has only the effort to name
export const goesByEffort = ({ target: { pace, paceCeiling, hrZone } }: Step): boolean =>
  pace === undefined && paceCeiling === undefined && hrZone === undefined;

export const stepName = ({ kind }: Step, mode: Mode, text: Text): string =>
  text.stepName[kind === 'recover' && mode === 'treadmill' ? 'walk' : kind];
