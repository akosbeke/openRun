import type {
  Effort,
  SessionLog,
  StrengthItem,
  StrengthSession,
  TuneUpSession,
} from '@plansays/engine';
import type { SessionState } from '../../codes.js';
import type { Format, Measure } from '../../format.js';
import type { Plural } from '../../plural.js';
import { sessionLabels } from '../../sessionLabels.js';
import type { Unbroken } from '../../sessionSize.js';
import { exercise } from '../exercises.js';
import { activityName, activityNoun, distanceNames, raceNameHasLength } from '../names.js';
import { INTENSITIES_IN_SENTENCE, SKIP_REASONS_IN_SENTENCE } from './fragments.js';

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

const WHERE: Record<NonNullable<SessionLog['where']>, string> = {
  treadmill: 'treadmill',
  outdoors: 'outdoors',
};

// Between other facts
export const strengthInLabel = ({ type, intensity }: StrengthSession): string =>
  `${STRENGTH_IN_LABEL[type]}, ${INTENSITIES_IN_SENTENCE[intensity]}`;

// A session of the plan: in rows and labels, on its panel and on its page
export function sessionText(f: Format, plural: Plural) {
  const { sessionName, unbrokenSessionName } = distanceNames(f);

  const labels = sessionLabels(f, {
    sessionName,
    unbrokenSessionName,
    raceNameHasLength,
    activityName,
    forActivity: ({ code, type }) =>
      code === 'MOVED_FOR_ACTIVITY'
        ? `Moved for your ${activityNoun(type)}`
        : `Shortened for your ${activityNoun(type)}`,
    tuneUpNote: ({ goal, targetTimeS }) =>
      goal
        ? `Tune-up · Goal ${f.raceTime(targetTimeS)}`
        : `Tune-up · Predicted ${f.raceTime(targetTimeS)}`,
    strengthNote: ({ type, intensity }) =>
      `${STRENGTH[type]}, ${INTENSITIES_IN_SENTENCE[intensity]}`,
    strengthInLabel,
    activity: {
      planned: 'Planned',
      done: 'Done',
      effort: ACTIVITY_EFFORTS,
      plannedWithEffort: PLANNED_WITH_EFFORT,
      doneWithEffort: DONE_WITH_EFFORT,
    },
    stateInLabel: STATES_IN_LABEL,
    restInLabel: 'rest',
    outsidePlanInLabel: 'outside this plan',
  });

  return {
    ...labels,
    state: STATES,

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
    // In its place today, in the voice of the app's name, which every language keeps in English. rest
    // runs into the title, Rest
    planSays: {
      effort: {
        1: 'Plan says recovery',
        2: 'Plan says easy',
        3: 'Plan says steady',
        4: 'Plan says threshold',
        5: 'Plan says hard',
      },
      race: 'Plan says race',
      tuneUp: 'Plan says tune-up',
      strength: 'Plan says strength',
      rest: 'Plan says',
    },
    strengthTitle: STRENGTH,
    strengthLength: ({ minutes, intensity }: StrengthSession): string =>
      `${f.minutes(minutes)}, ${INTENSITIES_IN_SENTENCE[intensity]}`,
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
      notInPastPlan: "This session isn't in this plan.",
      notInPlan: "This session isn't in the current plan.",
    },
    // What the log of a run says, on one line
    log: ({ status, skipReason, where, effort }: SessionLog): string =>
      (status === 'skipped'
        ? ['Skipped', ...(skipReason ? [SKIP_REASONS_IN_SENTENCE[skipReason]] : [])]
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
