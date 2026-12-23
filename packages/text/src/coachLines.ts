import { plannedKph } from '@plansays/engine';
import type {
  DistanceUnit,
  Effort,
  HrZone,
  IsoDate,
  RunNameId,
  Session,
  Step,
  StrengthSession,
  TuneUpSession,
  ZoneLimits,
} from '@plansays/engine';
import type { Format } from './format.js';
import { namedByDistance, sessionSize } from './sessionSize.js';

type Target = Step['target'];

// What a language says about sessions, steps and targets
export interface CoachWords {
  readonly sessionName: (s: Session, unit: DistanceUnit) => string;
  readonly runName: (id: RunNameId) => string;
  readonly tuneUpTime: (s: TuneUpSession) => string;
  readonly strength: (s: StrengthSession) => string;
  readonly rest: string;
  readonly effort: Record<Effort, string>;
  readonly hrZone: (zone: HrZone) => string;
  readonly upTo: (heartRate: string) => string;
  readonly above: (heartRate: string) => string;
  // length: "800 m"
  readonly stepOf: (kind: Step['kind'], length: string) => string;
  // speed: "15 km/h"
  readonly onTreadmill: (speed: string) => string;
}

// The lines an assistant shows the runner: which facts, in which order
export function coachLines(f: Format, words: CoachWords) {
  const size = sessionSize(f);

  const note = (s: Session): string[] => {
    if (s.kind === 'strength') return [words.strength(s)];
    return s.kind === 'tuneUp' ? [words.tuneUpTime(s)] : [];
  };
  const withoutDay = (s: Session, unit: DistanceUnit): string =>
    [words.sessionName(s, unit), ...(namedByDistance(s) ? [] : [size(s, unit)]), ...note(s)].join(
      ' · ',
    );
  const wholeDay = (sessions: readonly Session[], unit: DistanceUnit): string =>
    sessions.length === 0 ? words.rest : sessions.map((s) => withoutDay(s, unit)).join(' + ');
  const onDay = (date: IsoDate, what: string): string => `${f.date(date, 'weekdayShort')}: ${what}`;

  const heartRates = (zone: HrZone, limits: ZoneLimits): string => {
    if (zone === 1) return words.upTo(f.heartRate(limits[0]));
    if (zone === 5) return words.above(f.heartRate(limits[3]));
    return f.heartRateRange((limits[zone - 2] as number) + 1, limits[zone - 1] as number);
  };

  const target = (
    { pace, paceCeiling, hrZone, effort }: Target,
    unit: DistanceUnit,
    limits?: ZoneLimits,
  ): string => {
    if (pace) return f.paceRange(pace, unit);
    if (paceCeiling !== undefined) return f.paceCeiling(paceCeiling, unit);
    if (hrZone === undefined) return words.effort[effort];
    const zone = words.hrZone(hrZone);
    return limits ? `${zone}: ${heartRates(hrZone, limits)}` : zone;
  };

  const treadmill = ({ pace }: Target, unit: DistanceUnit): string[] => {
    if (!pace) return [];
    const speed = f.measure(f.speedNumber(plannedKph(pace, unit), unit), f.speedUnit(unit));
    return [words.onTreadmill(speed)];
  };

  return {
    // "Tue 15 Dec: Easy run · 5.5 km"
    session: (s: Session, unit: DistanceUnit): string => onDay(s.date, withoutDay(s, unit)),
    // A day before a change and after it, once when both read the same
    day: (
      date: IsoDate,
      before: readonly Session[],
      after: readonly Session[],
      unit: DistanceUnit,
    ): string => {
      const was = wholeDay(before, unit);
      const is = wholeDay(after, unit);
      return onDay(date, was === is ? is : `${was} → ${is}`);
    },
    // limits: to show the heart rates of a zone
    target,
    // With the speed for a treadmill, when the step has a pace
    step: (step: Step, unit: DistanceUnit, limits?: ZoneLimits): string =>
      [
        words.stepOf(step.kind, f.stepGoal(step.goal, unit)),
        target(step.target, unit, limits),
        ...treadmill(step.target, unit),
      ].join(', '),
    runTargetChange: (id: RunNameId, before: Target, after: Target, unit: DistanceUnit): string =>
      `${words.runName(id)}: ${target(before, unit)} → ${target(after, unit)}`,
  };
}
