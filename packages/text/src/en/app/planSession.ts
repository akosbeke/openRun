import type {
  ActivityType,
  DistanceUnit,
  Effort,
  IsoDate,
  RaceSession,
  Reason,
  Session,
  SessionLog,
  StrengthItem,
  StrengthSession,
  TuneUpSession,
} from '@openrun/engine';
import type { Amount, SessionState } from '../../codes.js';
import type { Format, Measure } from '../../format.js';
import type { Plural } from '../../plural.js';
import { exercise } from '../exercises.js';
import { activityName, activityNoun, distanceNames, raceNameHasLength } from '../names.js';
import type { Shared } from './shared.js';

type Unbroken = { readonly unbroken?: boolean };
type DaySession = { readonly session: Session; readonly state: SessionState };
// An activity from Health
type Logged = { readonly type: ActivityType; readonly amount: Amount };
// Why a run was moved or shortened
type ForActivity = {
  readonly code: Extract<Reason['code'], 'MOVED_FOR_ACTIVITY' | 'SHORTENED_FOR_ACTIVITY'>;
  readonly type: ActivityType;
};

const EFFORTS_IN_SENTENCE: Record<Effort, string> = {
  1: 'recovery',
  2: 'easy',
  3: 'steady',
  4: 'threshold',
  5: 'hard',
};

// The effort of a planned activity, in the three words the runner picks from
const ACTIVITY_EFFORTS: Record<Effort, string> = {
  1: 'Easy',
  2: 'Easy',
  3: 'Moderate',
  4: 'Hard',
  5: 'Hard',
};

const PLANNED_WITH_EFFORT: Record<Effort, string> = {
  1: 'Planned · easy',
  2: 'Planned · easy',
  3: 'Planned · moderate',
  4: 'Planned · hard',
  5: 'Planned · hard',
};

const DONE_WITH_EFFORT: Record<Effort, string> = {
  1: 'Done · easy',
  2: 'Done · easy',
  3: 'Done · moderate',
  4: 'Done · hard',
  5: 'Done · hard',
};

const STATES: Record<'done' | 'skipped' | 'waiting' | 'missed', string> = {
  done: 'Done',
  skipped: 'Skipped',
  waiting: 'Recorded',
  missed: 'Missed',
};

const STATES_IN_LABEL: Record<Exclude<SessionState, 'past'>, string> = {
  done: 'done',
  skipped: 'skipped',
  waiting: 'recorded',
  missed: 'missed',
  today: 'planned',
  upcoming: 'planned',
};

const STRENGTH: Record<StrengthSession['type'], string> = {
  lower: 'Lower body',
  upper: 'Upper body',
  full: 'Full body',
  core: 'Core',
};

const STRENGTH_IN_LABEL: Record<StrengthSession['type'], string> = {
  lower: 'lower body',
  upper: 'upper body',
  full: 'full body',
  core: 'core',
};

const INTENSITIES: Record<StrengthSession['intensity'], string> = {
  light: 'light',
  moderate: 'moderate',
  heavy: 'heavy',
};

const WHERE: Record<NonNullable<SessionLog['where']>, string> = {
  treadmill: 'treadmill',
  outdoors: 'outdoors',
};

// An activity's state and effort; a past one not done says only its effort
function activityNote(state: SessionState, effort: Effort | undefined): string | undefined {
  if (state === 'past') return effort && ACTIVITY_EFFORTS[effort];
  if (state === 'done') return effort ? DONE_WITH_EFFORT[effort] : 'Done';
  return effort ? PLANNED_WITH_EFFORT[effort] : 'Planned';
}

// A session of the plan: in rows and labels, on its panel and on its page
export function sessionText(f: Format, plural: Plural, { skipReasonInSentence }: Shared) {
  const { sessionName, unbrokenSessionName } = distanceNames(f);

  const size = (s: Session, unit: DistanceUnit, { unbroken = false }: Unbroken = {}): string => {
    const format = unbroken ? f.unbroken : f;
    switch (s.kind) {
      case 'run':
        return s.estimatedDistanceM !== undefined
          ? format.distance(s.estimatedDistanceM, unit)
          : format.duration(s.estimatedDurationS);
      case 'race':
      case 'tuneUp':
        return format.raceDistance(s.distanceM, unit);
      case 'strength':
        return format.minutes(s.minutes);
      case 'activity':
        return format.hoursMinutes(s.minutes * 60);
    }
  };

  // A race the runner gave no name is named after its distance, so the distance is not repeated
  const namedByDistance = (s: Session) => s.kind === 'race' && s.name === undefined;

  const tuneUpNote = ({ goal, targetTimeS }: TuneUpSession): string =>
    goal
      ? `Tune-up · Goal ${f.raceTime(targetTimeS)}`
      : `Tune-up · Predicted ${f.raceTime(targetTimeS)}`;

  const forActivity = ({ code, type }: ForActivity): string =>
    code === 'MOVED_FOR_ACTIVITY'
      ? `Moved for your ${activityNoun(type)}`
      : `Shortened for your ${activityNoun(type)}`;

  const loggedActivity = ({ type, amount }: Logged, unit: DistanceUnit): string =>
    'metres' in amount
      ? `${activityName(type)} ${f.runDistance(amount.metres, unit)}`
      : `${activityName(type)} ${f.activityTime(amount.seconds)}`;

  const stateInLabel = (state: SessionState): string[] =>
    state === 'past' ? [] : [STATES_IN_LABEL[state]];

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
        return `${STRENGTH_IN_LABEL[s.type]}, ${INTENSITIES[s.intensity]}`;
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
    // Whether title says how long the race is. In miles a standard race is only named: "10K"
    titleHasLength: (race: RaceSession | TuneUpSession, unit: DistanceUnit): boolean =>
      namedByDistance(race)
        ? raceNameHasLength(race)
        : f.raceDistance(race.distanceM, unit) === f.distance(race.distanceM, unit),
    // Under the name of a strength session or a tune-up race
    note: (s: Session): string | undefined => {
      if (s.kind === 'strength') return `${STRENGTH[s.type]}, ${INTENSITIES[s.intensity]}`;
      return s.kind === 'tuneUp' ? tuneUpNote(s) : undefined;
    },
    activityNote,
    forActivity,
    state: STATES,

    // For screen readers: a day with all its sessions; logged: the activities from Health to name
    dayLabel: (
      date: IsoDate,
      day: 'rest' | 'outsidePlan' | readonly DaySession[],
      logged: readonly Logged[],
      unit: DistanceUnit,
    ): string => {
      const facts =
        day === 'rest'
          ? ['rest']
          : day === 'outsidePlan'
            ? ['outside this plan']
            : day.flatMap(({ session: s, state }) => [
                `${sessionName(s, unit)} ${size(s, unit)}`,
                ...stateInLabel(state),
              ]);
      return [f.date(date, 'full'), ...facts, ...logged.map((a) => loggedActivity(a, unit))].join(
        ', ',
      );
    },
    // For screen readers: one session with its note. changed: why its run was moved or shortened
    rowLabel: (
      { session: s, state }: DaySession,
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
        // An activity's note says its state already
        ...(s.kind === 'activity' ? [] : stateInLabel(state)),
        ...logged.map((a) => loggedActivity(a, unit)),
      ].join(', ');
    },

    // For screen readers: the drawing of a session. efforts: each once, in the order they come
    effortShape: (efforts: readonly Effort[]): string =>
      `Effort shape: ${efforts.map((e) => EFFORTS_IN_SENTENCE[e]).join(', ')}`,
    strengthShape: 'Strength session',

    // Above the title of its panel
    kicker: {
      race: 'Race',
      raceDay: 'Race day',
      tuneUp: 'Tune-up',
      strength: 'Strength',
      activity: 'Planned activity',
      activityDone: 'Planned activity · done',
    },
    strengthTitle: STRENGTH,
    strengthLength: ({ minutes, intensity }: StrengthSession): string =>
      `${f.minutes(minutes)}, ${INTENSITIES[intensity]}`,
    figure: {
      time: 'Time',
      pace: 'Pace',
      heartRate: 'Heart rate',
      distance: 'Distance',
      effort: 'Effort',
      goal: 'Goal',
      fitnessToday: 'Fitness today',
      estimatedFinish: 'Estimated finish',
    },
    activityEffort: ACTIVITY_EFFORTS,
    tuneUpTarget: ({ goal, targetTimeS }: TuneUpSession): Measure => [
      { text: goal ? 'Goal' : 'Predicted', num: false },
      ...f.raceTimeParts(targetTimeS),
    ],

    page: {
      more: 'More',
      whereYouRun: 'Where you run',
      where: { outdoor: 'Outdoor', treadmill: 'Treadmill' },
      steps: 'Steps',
      why: 'Why this session',
      editLog: 'Edit',
      viewRun: 'View run',
      addResult: 'Add your result',
      result: (timeS: number) => `Your result: ${f.raceTime(timeS)}`,
      editResult: 'Edit result',
      removeActivityNote: 'Runs moved for it stay where they are',
      notInPastPlan: 'This session is not in this plan.',
      notInPlan: 'This session is not in the current plan.',
    },
    // What the log of a run says, on one line
    log: ({ status, skipReason, where, effort }: SessionLog): string =>
      (status === 'skipped'
        ? ['Skipped', ...(skipReason ? [skipReasonInSentence[skipReason]] : [])]
        : [
            'Done',
            ...(where ? [WHERE[where]] : []),
            ...(effort === undefined ? [] : [`effort ${effort}`]),
          ]
      ).join(' · '),
    logRun: 'Log run',
    addSpeeds: 'Add your treadmill speeds',
    howDidItFeel: 'How did it feel?',
    linkRun: 'Link a run',
    // Several runs to pick from
    runsOnDay: (n: number) =>
      plural(n, { one: `${n} run on this day`, other: `${n} runs on this day` }),

    hrZone: (zone: number) => `HR zone ${zone}`,
    // How often a block of steps is run: twice or more
    times: (n: number) => plural(n, { one: `${n} time`, other: `${n} times` }),
    strengthWarmUp: 'Warm up: 5 min easy cardio and leg swings.',
    strengthItem: (item: StrengthItem, { unbroken = false }: Unbroken = {}): string => {
      const work = `${exercise(item.exerciseId)} ${(unbroken ? f.unbroken : f).sets(item.sets, item)}`;
      return item.perSide ? `${work} each side` : work;
    },
  };
}
