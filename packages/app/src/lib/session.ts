import { chainEnd, stepDurationS } from '@plansays/engine';
import type {
  ActivitySession,
  ActivityType,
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
} from '@plansays/engine';
import { stepGoal, stepPace } from '@plansays/text';
import type { Measure, Mode, PaceForms, Text } from '@plansays/text';
import { shapeBars } from '@plansays/training';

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

export const purposeOf = (s: Session): Reason | undefined =>
  s.why.find((r) => r.code === 'SESSION_PURPOSE');

export function otherReasons(s: Session): Reason[] {
  const purpose = purposeOf(s);
  return s.why.filter((r) => r !== purpose);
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

export const stepGoalParts = (step: Step, s: RunSession, unit: DistanceUnit, text: Text): Measure =>
  stepGoal(step, s, unit, {
    raceDistance: text.format.raceDistanceParts,
    stepGoal: text.format.stepGoalParts,
  });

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
