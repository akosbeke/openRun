import type {
  ActivityType,
  DistanceUnit,
  Effort,
  IsoDate,
  RaceSession,
  Reason,
  Session,
  StrengthSession,
  TuneUpSession,
} from '@plansays/engine';
import type { Amount, SessionState } from './codes.js';
import type { Format } from './format.js';
import { namedByDistance, sessionSize, titleHasLength } from './sessionSize.js';
import type { Unbroken } from './sessionSize.js';

// startTime: as format.timeOfDay
type DaySession = {
  readonly session: Session;
  readonly state: SessionState;
  readonly startTime?: string | undefined;
};
// An activity from Health
type Logged = { readonly type: ActivityType; readonly amount: Amount };
// Why a run was moved or shortened
export type ForActivity = {
  readonly code: Extract<Reason['code'], 'MOVED_FOR_ACTIVITY' | 'SHORTENED_FOR_ACTIVITY'>;
  readonly type: ActivityType;
};

// What a language says about a session of the plan
export interface SessionWords {
  readonly sessionName: (s: Session, unit: DistanceUnit) => string;
  readonly unbrokenSessionName: (s: Session, unit: DistanceUnit) => string;
  readonly raceNameHasLength: (race: RaceSession | TuneUpSession, unit: DistanceUnit) => boolean;
  readonly activityName: (type: ActivityType) => string;
  readonly forActivity: (changed: ForActivity) => string;
  readonly tuneUpNote: (s: TuneUpSession) => string;
  readonly strengthNote: (s: StrengthSession) => string;
  // Between the other facts of a label
  readonly strengthInLabel: (s: StrengthSession) => string;
  readonly activity: {
    readonly planned: string;
    readonly done: string;
    readonly effort: Record<Effort, string>;
    readonly plannedWithEffort: Record<Effort, string>;
    readonly doneWithEffort: Record<Effort, string>;
  };
  readonly stateInLabel: Record<Exclude<SessionState, 'past'>, string>;
  readonly restInLabel: string;
  readonly outsidePlanInLabel: string;
}

// The names, notes and screen reader labels of sessions: which facts, in which order
export function sessionLabels(f: Format, words: SessionWords) {
  const { sessionName, unbrokenSessionName, activityName, forActivity, tuneUpNote } = words;
  const size = sessionSize(f);

  // An activity's state and effort; a past one not done says only its effort
  const activityNote = (state: SessionState, effort: Effort | undefined): string | undefined => {
    const { planned, done, effort: efforts, plannedWithEffort, doneWithEffort } = words.activity;
    if (state === 'past') return effort && efforts[effort];
    if (state === 'done') return effort ? doneWithEffort[effort] : done;
    return effort ? plannedWithEffort[effort] : planned;
  };

  const loggedActivity = ({ type, amount }: Logged, unit: DistanceUnit): string =>
    'metres' in amount
      ? `${activityName(type)} ${f.runDistance(amount.metres, unit)}`
      : `${activityName(type)} ${f.activityTime(amount.seconds)}`;

  const stateInLabel = (state: SessionState): string[] =>
    state === 'past' ? [] : [words.stateInLabel[state]];

  const startInLabel = (time: string | undefined): string[] => (time === undefined ? [] : [time]);

  const noteInLabel = (
    s: Session,
    state: SessionState,
    changed: ForActivity | undefined,
  ): string | undefined => {
    switch (s.kind) {
      case 'run':
        return changed && forActivity(changed);
      case 'race':
        return undefined;
      case 'tuneUp':
        return tuneUpNote(s);
      case 'strength':
        return words.strengthInLabel(s);
      case 'activity':
        return activityNote(state, s.effort);
    }
  };

  return {
    size,
    // On one line: "Easy run, 8 km"
    nameAndSize: (s: Session, unit: DistanceUnit, options?: Unbroken): string => {
      const name = options?.unbroken ? unbrokenSessionName(s, unit) : sessionName(s, unit);
      return namedByDistance(s) ? name : `${name}, ${size(s, unit, options)}`;
    },
    // On two lines. ranM: what the runner ran, in place of what was planned
    title: (s: Session, unit: DistanceUnit, ranM?: number): string => {
      const name = sessionName(s, unit);
      if (namedByDistance(s)) return name;
      return `${name}\n${ranM === undefined ? size(s, unit) : f.runDistance(ranM, unit)}`;
    },
    titleHasLength: titleHasLength(f, words.raceNameHasLength),
    // Under the name of a strength session or a tune-up race
    note: (s: Session): string | undefined => {
      if (s.kind === 'strength') return words.strengthNote(s);
      return s.kind === 'tuneUp' ? tuneUpNote(s) : undefined;
    },
    activityNote,
    forActivity,

    // For screen readers: a day with all its sessions; logged: the activities from Health to name
    dayLabel: (
      date: IsoDate,
      day: 'rest' | 'outsidePlan' | readonly DaySession[],
      logged: readonly Logged[],
      unit: DistanceUnit,
    ): string => {
      const facts =
        day === 'rest'
          ? [words.restInLabel]
          : day === 'outsidePlan'
            ? [words.outsidePlanInLabel]
            : day.flatMap(({ session: s, state, startTime }) => [
                `${sessionName(s, unit)} ${size(s, unit)}`,
                ...startInLabel(startTime),
                ...stateInLabel(state),
              ]);
      return [f.date(date, 'full'), ...facts, ...logged.map((a) => loggedActivity(a, unit))].join(
        ', ',
      );
    },
    // For screen readers: one session with its note. changed: why its run was moved or shortened
    rowLabel: (
      { session: s, state, startTime }: DaySession,
      changed: ForActivity | undefined,
      logged: readonly Logged[],
      unit: DistanceUnit,
    ): string => {
      const note = noteInLabel(s, state, changed);
      return [
        f.date(s.date, 'full'),
        sessionName(s, unit),
        ...(note === undefined ? [] : [note]),
        size(s, unit),
        ...startInLabel(startTime),
        // An activity's note says its state already
        ...(s.kind === 'activity' ? [] : stateInLabel(state)),
        ...logged.map((a) => loggedActivity(a, unit)),
      ].join(', ');
    },
  };
}
