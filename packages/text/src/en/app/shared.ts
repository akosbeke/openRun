// How to add text: each area of the app has a file here, a function called in english() (src/text.ts).
// An entry is one whole sentence or label, named after its use. The app never joins texts: an entry
// takes minutes, metres, dates, counts, codes (a NearDay, a distance) or a PlanRequest, and has
// ": string" as its result when it picks between texts. A piece of a sentence below (ago, planName,
// ...InSentence) is for the entries of this package, which get this group, or to stand all alone.
// Counts: a whole text per form, with plural. Lists: list. A link or bold word: Rich (src/rich.ts).
import { distanceMetres } from '@openrun/engine';
import type { DistanceUnit, PlanKind, PlanRequest, SkipReason, Style } from '@openrun/engine';
import type { NearDay, Place, ResultForm, StepGroup } from '../../codes.js';
import type { Format, Measure } from '../../format.js';
import type { Plural, PluralForms } from '../../plural.js';
import { DISTANCES_IN_SENTENCE, DISTANCE_LABELS, DISTANCE_TITLES } from '../distances.js';

const PLACE_NAMES: Record<Place, string> = {
  today: 'Today',
  plan: 'Plan',
  activity: 'Activity',
  allActivities: 'All activities',
  records: 'Records',
  fitness: 'Fitness',
  settings: 'Settings',
  server: 'Your server',
  data: 'Your data',
  run: 'Run',
  workout: 'Workout',
  pastPlan: 'Past plan',
};

const BACK_TO: Record<Place, string> = {
  today: 'Back to Today',
  plan: 'Back to Plan',
  activity: 'Back to Activity',
  allActivities: 'Back to All activities',
  records: 'Back to Records',
  fitness: 'Back to Fitness',
  settings: 'Back to Settings',
  server: 'Back to Your server',
  data: 'Back to Your data',
  run: 'Back to Run',
  workout: 'Back to Workout',
  pastPlan: 'Back to Past plan',
};

const NEAR_DAY_TITLES: Record<NearDay, string> = {
  yesterday: 'Yesterday',
  today: 'Today',
  tomorrow: 'Tomorrow',
};

const NEAR_DAYS_IN_SENTENCE: Record<NearDay, string> = {
  yesterday: 'yesterday',
  today: 'today',
  tomorrow: 'tomorrow',
};

const SKIP_REASON_TITLES: Record<SkipReason, string> = {
  ill: 'Ill',
  injured: 'Injured',
  noTime: 'No time',
  tiredOrSore: 'Tired or sore',
  other: 'Other',
};

const SKIP_REASONS_IN_SENTENCE: Record<SkipReason, string> = {
  ill: 'ill',
  injured: 'injured',
  noTime: 'no time',
  tiredOrSore: 'tired or sore',
  other: 'other',
};

const STEP_GROUPS: Record<StepGroup, string> = {
  warmup: 'Warm-up',
  main: 'Main',
  cooldown: 'Cool-down',
};

const PLANS_BY_KIND: Record<Exclude<PlanKind, 'race'>, string> = {
  runWalk: 'Run/walk plan',
  base: 'Base plan',
  recovery: 'Recovery plan',
};

// The fields of a race result
const RESULT_FIELDS: Record<ResultForm, { distance: string; time: string; date: string }> = {
  result: { distance: 'Result distance', time: 'Time', date: 'Date' },
  longer: {
    distance: 'Longer race distance',
    time: 'Longer race time',
    date: 'Longer race date',
  },
};

type StyleChoice = { readonly label: string; readonly detail: string };

const VOLUMES: Record<Style['volume'], StyleChoice> = {
  steady: { label: 'Steady', detail: 'Stays close to what you run now.' },
  progressive: {
    label: 'Progressive',
    detail: 'Grows towards race day, with easier weeks between.',
  },
};

const DIFFICULTIES: Record<Style['difficulty'], StyleChoice> = {
  comfortable: { label: 'Comfortable', detail: 'Gentler sessions, more easy running.' },
  balanced: { label: 'Balanced', detail: 'About one hard session a week.' },
  challenging: { label: 'Challenging', detail: 'Two hard sessions every other week.' },
};

// Text that several areas of the app use
export function sharedText(f: Format, plural: Plural) {
  const word = (text: string): Measure => [{ text, num: false }];
  const counted = (n: number, forms: PluralForms): Measure => [
    { text: String(n), num: true },
    ...word(plural(n, forms)),
  ];
  const DAYS: PluralForms = { one: 'day', other: 'days' };

  return {
    // The app still joins ago, planName, unplannedRun and the ...InSentence entries into sentences.
    // Each join leaves with its area; in Task 10 of #114 those with no use on their own leave Text

    // Buttons
    back: 'Back',
    cancel: 'Cancel',
    close: 'Close',
    continue: 'Continue',
    done: 'Done',
    notNow: 'Not now',
    previewChange: 'Preview change',
    remove: 'Remove',
    save: 'Save',

    place: PLACE_NAMES,
    backTo: BACK_TO,

    // Title: on its own. InSentence: in the middle of a sentence
    nearDayTitle: NEAR_DAY_TITLES,
    nearDayInSentence: NEAR_DAYS_IN_SENTENCE,
    skipReasonTitle: SKIP_REASON_TITLES,
    skipReasonInSentence: SKIP_REASONS_IN_SENTENCE,
    distanceLabel: DISTANCE_LABELS,
    distanceTitle: DISTANCE_TITLES,
    distanceInSentence: DISTANCES_IN_SENTENCE,

    // The name of a run that no session was planned for
    unplannedRun: 'Run',
    stepGroup: STEP_GROUPS,
    resultField: RESULT_FIELDS,

    // The training style, in setup and when it is changed
    style: {
      volume: 'Weekly distance',
      volumeOption: VOLUMES,
      difficulty: 'Difficulty',
      difficultyOption: DIFFICULTIES,
    },

    // The days to run on, in setup and when they are changed
    runDays: {
      perWeek: 'Runs per week',
      fewer: 'Fewer runs',
      more: 'More runs',
      available: 'Days you can run',
      longRun: 'Long run day',
      // runs: more than the days picked, so two or more
      tooFew: (runs: number, picked: number) =>
        `${runs} runs need ${runs} days, and you picked ${picked}. Add a day or run less often.`,
    },

    goalTimeHint: "Your target for race day. Paces don't change.",
    distanceHint: `Write the distance as 5 or ${f.trimmed(7.5, 1)}.`,
    raceTimeHint: 'Write the time as 22:30 or 1:05:00.',
    pickMonday: 'Pick a Monday inside your plan, from today on.',

    // How long ago something was, in its largest whole unit; a time still to come is just now
    ago: (minutes: number): string => {
      if (minutes < 1) return 'just now';
      if (minutes < 60) {
        return plural(minutes, { one: `${minutes} minute ago`, other: `${minutes} minutes ago` });
      }
      const hours = Math.floor(minutes / 60);
      if (hours < 24) {
        return plural(hours, { one: `${hours} hour ago`, other: `${hours} hours ago` });
      }
      const days = Math.floor(hours / 24);
      return plural(days, { one: `${days} day ago`, other: `${days} days ago` });
    },

    // days: until the race, below zero once it was
    raceCountdown: (days: number): { label: string; value: Measure } => {
      if (days === 0) return { label: 'Race', value: word('Today') };
      if (days < 0) return { label: 'Race was', value: [...counted(-days, DAYS), ...word('ago')] };
      const weeks = Math.floor(days / 7);
      const rest = days % 7;
      const value = [
        ...(weeks > 0 ? counted(weeks, { one: 'week', other: 'weeks' }) : []),
        ...(rest > 0 ? counted(rest, DAYS) : []),
      ];
      return { label: 'Race in', value };
    },

    // The race's name, else its distance, else the kind of plan
    planName: (request: PlanRequest, unit: DistanceUnit): string => {
      if (request.kind !== 'race') return PLANS_BY_KIND[request.kind];
      const { name, distance } = request.race;
      return name || `${f.raceDistance(distanceMetres(distance), unit)} race`;
    },
  };
}

export type Shared = ReturnType<typeof sharedText>;
