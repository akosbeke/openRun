import type {
  DistanceUnit,
  IsoDate,
  Level,
  PlanKind,
  PlanRequest,
  Problem,
  StrengthPrefs,
} from '@plansays/engine';
import type { SetupStep, StartChoice } from '../../codes.js';
import type { Format } from '../../format.js';
import type { List } from '../../list.js';
import type { Plural } from '../../plural.js';
import type { Rich } from '../../rich.js';
import type { OwnProblems } from './fragments.js';
import { builtFromText } from './setupBuiltFrom.js';
import type { Shared } from './shared.js';

type Choice = { readonly label: string; readonly detail: string };
type InUnit = Record<DistanceUnit, string>;

type StepHead = { readonly eyebrow: string; readonly title: string };

// Above the first question of each page, with the line that says why it is asked. The preview asks
// nothing
const STEPS: Record<Exclude<SetupStep, 'preview'>, StepHead & { readonly why: string }> & {
  readonly preview: StepHead & { readonly why?: undefined };
} = {
  kind: {
    eyebrow: 'New plan',
    title: "What's next?",
    why: 'Pick what the coming weeks should be about.',
  },
  race: {
    eyebrow: 'The race',
    title: 'Which race?',
    why: 'Rolling and hilly courses get more hill sessions.',
  },
  base: {
    eyebrow: 'Build a base',
    title: 'How much, for how long?',
    why: 'Weekly distance builds up to your ceiling, then holds there.',
  },
  recovery: {
    eyebrow: 'Recover',
    title: 'Which race did you run?',
    why: 'Longer races need more easy days before hard running comes back.',
  },
  you: {
    eyebrow: 'About you',
    title: 'How do you run now?',
    why: 'Ability sets how fast the plan builds.',
  },
  week: {
    eyebrow: 'Your week',
    title: 'When can you run?',
    why: 'We fit runs to the days you have and keep hard days apart.',
  },
  fitness: {
    eyebrow: 'Current fitness',
    title: 'A recent result?',
    why: 'Your training paces come from this. A race or a hard solo effort in the last few months.',
  },
  runWalk: {
    eyebrow: 'Current fitness',
    title: 'How long can you run without stopping?',
    why: 'Your first run/walk intervals start from here. Walking breaks are part of the plan.',
  },
  start: {
    eyebrow: 'Start date',
    title: 'When do you start?',
    why: 'A short first week is fine. The plan counts the weeks from your start date.',
  },
  strength: {
    eyebrow: 'Strength',
    title: 'Lift alongside running?',
    why: 'Strength days are a simple checklist. Leg work goes where your running allows.',
  },
  style: {
    eyebrow: 'Training style',
    title: 'How should it feel?',
    why: "We recommend a style from your level and injury history. Change it if it doesn't fit.",
  },
  preview: { eyebrow: 'Your next plan', title: 'Your plan' },
};

const KINDS: Record<PlanKind, Choice> = {
  race: { label: 'Train for a race', detail: 'A date and a distance to aim for.' },
  runWalk: { label: 'Start running', detail: 'Run/walk intervals until you can run 30 minutes.' },
  base: { label: 'Build a base', detail: 'Mostly easy running, no race. Good between goals.' },
  recovery: { label: 'Recover', detail: 'Calm, easy weeks after a race.' },
};

const COURSES: Record<Extract<PlanRequest, { kind: 'race' }>['race']['elevation'], string> = {
  flat: 'Flat',
  rolling: 'Rolling',
  hilly: 'Hilly',
};

const inBoth = (text: string): InUnit => ({ km: text, mi: text });

const LEVELS: Record<Level, { label: string; detail: InUnit }> = {
  1: {
    label: 'New',
    detail: {
      km: 'Just starting, or running under 15 km a week.',
      mi: 'Just starting, or running under 10 miles a week.',
    },
  },
  2: {
    label: 'Returning',
    detail: inBoth('You have run before and are building back up.'),
  },
  3: {
    label: 'Regular',
    detail: {
      km: 'You run most weeks and can do 5 km comfortably.',
      mi: 'You run most weeks and can do 3 miles comfortably.',
    },
  },
  4: {
    label: 'Advanced',
    detail: {
      km: 'You regularly run 10 km+ and do some structured sessions.',
      mi: 'You regularly run 6 miles+ and do some structured sessions.',
    },
  },
  5: {
    label: 'Competitive',
    detail: inBoth('You train to race, with intervals and tempo most weeks.'),
  },
};

const STRENGTH_MODES: Record<'off' | 'checklist' | 'openGym', Choice> = {
  off: { label: 'Off', detail: 'Running only.' },
  checklist: { label: 'Checklist', detail: 'A short list on strength days. Tick it off and go.' },
  openGym: { label: 'openGym', detail: 'Sets and weights from your openGym.' },
};

const FOCUSES: Record<StrengthPrefs['focus'], Choice> = {
  running: {
    label: 'Strength for running',
    detail: 'Legs, core, hips and feet. No upper body.',
  },
  overall: { label: 'Overall strength', detail: 'Legs, upper body and core.' },
};

const EQUIPMENT: Record<StrengthPrefs['equipment'], Choice> = {
  gym: { label: 'Gym', detail: 'Barbells, machines and cables.' },
  dumbbells: {
    label: 'Dumbbells at home',
    detail: 'Dumbbells or kettlebells and a bench or chair.',
  },
  none: { label: 'No equipment', detail: 'Bodyweight, a wall and a step.' },
};

const LEG_DAYS: Record<StrengthPrefs['legDay'], Choice> = {
  withHardRuns: {
    label: 'With my hard runs',
    detail: 'Hard days hard, easy days easy. The next rest day covers both.',
  },
  separate: {
    label: 'On separate days',
    detail:
      'On easy or rest days. Moderate and heavy sessions stay two days or more before a hard run.',
  },
};

// Links from the preview to the answer that stops the plan
const CHANGE: Record<Exclude<SetupStep, 'kind' | 'preview'>, string> = {
  race: 'Change the race',
  base: 'Change the base plan',
  recovery: 'Change the race you ran',
  you: 'Change your level',
  week: 'Change your week',
  fitness: 'Change your fitness',
  runWalk: 'Change your fitness',
  start: 'Change the start date',
  strength: 'Change strength',
  style: 'Change the training style',
};

// The questions a new plan is made from, and its preview
export function setupText(f: Format, plural: Plural, list: List, { nearDayTitle }: Shared) {
  const optional = (label: string): Rich<'optional'> => [
    `${label} `,
    { mark: 'optional', text: '(optional)' },
  ];
  const weeks = (n: number) => plural(n, { one: `${n} week`, other: `${n} weeks` });
  const START_CHOICES: Record<StartChoice, string> = {
    today: nearDayTitle.today,
    tomorrow: nearDayTitle.tomorrow,
    nextMonday: 'Next Monday',
    earliest: 'Earliest sensible start',
  };
  const noStartFits: Rich<'link'> = [
    'No start date fits this race. ',
    { mark: 'link', text: 'Change the race date' },
  ];

  return {
    step: STEPS,
    // For a plan that follows the current one
    nextPlan: {
      eyebrow: 'Next plan',
      startTitle: 'Your next plan starts',
      startWhy: 'It starts once your current plan is over.',
    },
    progress: (step: number, steps: number) => `Step ${step} of ${steps}`,
    recommended: 'Recommended',

    kind: KINDS,

    race: {
      name: optional('Name'),
      date: 'Date',
      distance: 'Distance',
      customDistance: 'Custom',
      distanceIn: { km: 'Distance in km', mi: 'Distance in miles' } satisfies InUnit,
      course: 'Course',
      courseOption: COURSES,
      goalTime: optional('Goal time'),
    },

    base: {
      ceiling: { km: 'Weekly ceiling, km', mi: 'Weekly ceiling, miles' } satisfies InUnit,
      lowerCeiling: 'Lower ceiling',
      higherCeiling: 'Higher ceiling',
      length: 'Length',
      weeks,
      openEnded: { label: 'Open-ended', detail: 'Keeps going until you start another plan.' },
    },

    recovery: { distance: 'Distance', date: 'Race date' },

    you: {
      level: 'Ability',
      levelOption: LEVELS,
      injuryQuestion: 'Any running injuries in the last year?',
      injuryWhy: 'We ramp more gently and keep more easy days.',
      injuries: 'Injuries in the last year',
      no: 'No',
      yes: 'Yes',
      injuryNotes: optional('What happened?'),
    },

    fitness: {
      noResult: 'No result',
      noRecentTime: {
        label: 'No recent time',
        detail: 'We estimate from your ability and check it with a time trial early on.',
      },
      longerRace: optional('Longer race'),
      addLongerRace: 'Add a longer race (optional)',
      weeklyDistance: {
        km: 'Weekly km, last 4 wks',
        mi: 'Weekly miles, last 4 wks',
      } satisfies InUnit,
      longestRun: { km: 'Longest run, km', mi: 'Longest run, miles' } satisfies InUnit,
      timeHint: 'Write the time as 52:00 or 1:45:30.',
      futureDate: 'That date is in the future.',
    },

    runWalk: {
      minutes: 'Minutes, at an easy pace',
      fewerMinutes: 'Fewer minutes',
      moreMinutes: 'More minutes',
      commonAnswers: 'Common answers',
      notYet: { label: 'Not yet', detail: 'We start with short jogs between walks.' },
      canRun: (n: number) => plural(n, { one: `${n} minute`, other: `${n} minutes` }),
    },

    start: {
      date: 'Start date',
      choice: START_CHOICES,
      planLength: weeks,
      noStartFits,
    },

    strength: {
      mode: 'Strength',
      modeOption: STRENGTH_MODES,
      later: 'Later',
      focus: 'Focus',
      focusOption: FOCUSES,
      equipment: 'Equipment',
      equipmentOption: EQUIPMENT,
      sessionLength: 'Session length',
      sessionsPerWeek: 'Sessions per week',
      fewerSessions: 'Fewer sessions',
      moreSessions: 'More sessions',
      days: 'Days you can lift',
      // sessions: more than the days picked, so two or more
      tooFewDays: (sessions: number, picked: number) =>
        `${sessions} sessions need ${sessions} days, and you picked ${picked}. Add a day or lift less often.`,
      legDay: 'Leg day goes',
      legDayOption: LEG_DAYS,
    },

    preview: {
      create: 'Create plan',
      dates: (start: IsoDate, end: IsoDate) =>
        `${f.date(start, 'short')} – ${f.date(end, 'short')}`,
      planLength: weeks,
      openEnded: 'open-ended',
      warnings: 'Warnings',
      leftOut: (session: string, date: IsoDate) =>
        `${session}, ${f.date(date, 'weekdayShort')}: this session drops out, as your next plan has started by then. To keep it, move it to an earlier day first.`,
      builtFrom: 'Built from',
      change: CHANGE,
    },

    builtFrom: builtFromText(f, plural, list),

    // Setup's own sentences for a problem, by its code; text.problem has the others
    problem: {
      // No plan was changed here
      general: 'No plan can be made from these answers.',
    } satisfies OwnProblems,
    // Beside a start date
    startProblem: {
      'plan-too-short': ({ params }: Extract<Problem, { code: 'plan-too-short' }>) =>
        `This start is too close to race day. This race needs at least ${params.minWeeks} weeks of training. Pick a later race date.`,
      'race-before-start': 'The race is on or before this start date. Pick a later race date.',
    } satisfies OwnProblems,
    // The plan starts after the current one, so only another race can make it fit
    nextPlanProblem: {
      'plan-too-short': 'This race is too soon to fit after your current plan. Pick a later race.',
      'plan-too-long':
        "This race is too far off to start right after your current plan. Pick a closer race, or set it up later once you're on easy running.",
    } satisfies OwnProblems,
  };
}
