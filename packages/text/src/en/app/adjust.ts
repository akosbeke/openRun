import type { DistanceUnit, IsoDate, Session, SessionLog, Trip } from '@plansays/engine';
import type { Format } from '../../format.js';
import { leastDistance } from '../../limits.js';
import type { Plural } from '../../plural.js';
import { distanceNames } from '../names.js';
import { NO_WEEK_LEFT } from '../problems.js';
import { proposalText } from './adjustProposal.js';
import { suggestionText } from './adjustSuggestion.js';
import type { OwnProblems } from './fragments.js';
import type { PlanText } from './plan.js';

type InUnit = Record<DistanceUnit, string>;
type RangeM = { readonly leastM: number; readonly mostM: number };
type RangeS = { readonly leastS: number; readonly mostS: number };

const RUNNING: Record<Trip['running'], string> = {
  none: "No, it's a break",
  easy: 'Yes, easy runs only',
};

// The sheets that change the plan or log a run, the preview of a change, and the suggestions
export function adjustText(f: Format, plural: Plural, plan: PlanText) {
  const { sessionName } = distanceNames(f);

  const least = (metres: number, unit: DistanceUnit) =>
    f.measure(f.trimmed(leastDistance(metres, unit), 1), unit);
  const distances = ({ leastM, mostM }: RangeM, unit: DistanceUnit) =>
    `${least(leastM, unit)} and ${f.distance(mostM, unit)}`;
  const times = ({ leastS, mostS }: RangeS) =>
    `${Math.ceil(leastS / 60)} and ${f.minutes(Math.round(mostS / 60))}`;

  return {
    proposal: proposalText(f, plural, plan),
    suggestion: suggestionText(f, plural),

    // What can be changed about the plan. title: of the option's own sheet, and of its row when that
    // has no shorter one
    title: 'Adjust your plan',
    note: 'You see every change before it happens.',
    group: {
      life: 'Life gets in the way',
      add: 'Add something',
      change: 'Change the plan',
    },
    option: {
      away: { title: 'Going away', sub: 'Rest or easy runs, then a gentle return' },
      altitude: { title: 'At altitude', sub: 'Eases the paces up high' },
      ease: { title: 'Not feeling 100%', sub: 'Easier sessions for 3–14 days' },
      tuneUp: {
        title: 'Add a tune-up race',
        row: 'Tune-up race',
        sub: 'Taper and recover around it',
        noRace: 'Only for plans with a goal race.',
      },
      activity: {
        title: plan.today.addActivity,
        row: 'Activity',
        sub: 'A hike, a ride, a ski day',
      },
      raceTime: { title: 'Update race time', row: 'Race time', sub: 'Your paces follow' },
      goalTime: { title: 'Goal time', sub: "For race day. Paces don't change" },
      days: {
        title: 'Change running days',
        row: 'Running days',
        sub: 'Days, long run, runs per week',
      },
      style: { title: 'Volume and difficulty', sub: 'Steady to challenging' },
    },

    // What can be changed about one session. title: also of the option's own sheet
    sessionTitle: 'Change this session',
    sessionOption: {
      move: {
        title: 'Move to another day',
        sub: 'Up to a week earlier or later',
        noFreeDay: 'No free day to move to',
      },
      shorten: {
        title: 'Shorten',
        sub: 'Same session, less time',
        timeTrial: "A time trial can't be shortened",
        shortest: 'Already as short as it goes',
      },
      heat: {
        title: 'Hot day',
        sub: 'Eases the paces for the heat',
        off: {
          logged: 'Already logged',
          past: 'In the past',
          noPaces: 'No pace targets to ease',
        },
      },
      startTime: { title: 'Start time', notSet: 'Not set' },
    },
    // A treadmill run waiting for its speeds: why it can't be moved, shortened or eased
    sessionRecorded: 'Already recorded',

    // shared.previewChange, where the button has less room
    preview: 'Preview',
    from: 'From',
    to: 'To',
    starting: 'Starting',
    date: 'Date',
    noWeekLeft: NO_WEEK_LEFT,
    // A date the runner picked
    dateProblem: {
      'date-past': 'Pick a date from today on.',
      'date-outside-plan': 'Pick a date inside your plan.',
    } satisfies OwnProblems,
    // Why time away or at altitude can't start on a date
    startProblem: {
      past: 'Pick a start date from today on.',
      beforePlan: (planStart: IsoDate) => `Your plan starts on ${f.date(planStart, 'short')}.`,
      afterPlan: 'Your plan ends before that date.',
    },
    // A Monday to start a change from; when: only for the nearest two
    startMonday: (date: IsoDate, when: 'today' | 'nextWeek' | undefined): string => {
      const day = f.date(date, 'weekdayShort');
      if (when === 'today') return `${day} (today)`;
      return when === 'nextWeek' ? `${day} (next week)` : day;
    },

    away: {
      runningQuestion: "Will you run while you're away?",
      running: RUNNING,
    },

    altitude: {
      elevation: { m: 'Elevation in m', ft: 'Elevation in ft' },
      hint: (noPacesAbove: number, unit: 'm' | 'ft') =>
        `Above ${f.elevation(noPacesAbove, unit)} the run goes by effort and heart rate.`,
    },

    ease: {
      length: 'For',
      fewerDays: 'Fewer days',
      moreDays: 'More days',
      illHint: "If you're ill, take a full break instead: use Going away.",
    },

    activity: {
      type: 'Activity',
      minutes: 'Time in minutes',
      effortHint: "Optional. Hard means you'll feel it the next day.",
      note: 'A long or hard run next to it moves to another day or gets shorter. You see the change first.',
    },

    tuneUp: {
      name: 'Name',
      distance: 'Distance',
      other: 'Other',
      otherDistance: {
        km: 'Other distance in km',
        mi: 'Other distance in miles',
      } satisfies InUnit,
      goalTime: 'Goal time',
      goalTimeHint: 'Leave empty to use your predicted time.',
    },

    raceResult: 'Your race result',

    goalTime: { time: 'Time', clear: 'Clear goal' },

    unit: {
      title: {
        km: 'Plan in kilometres too?',
        mi: 'Plan in miles too?',
      } satisfies InUnit,
      body: {
        km: 'Runs are re-planned to round kilometres, so weekly distances shift a little.',
        mi: 'Runs are re-planned to round miles, so weekly distances shift a little.',
      } satisfies InUnit,
    },

    move: {
      // What a day of the week holds
      day: (sessions: readonly Session[], unit: DistanceUnit): string =>
        sessions.length === 0
          ? plan.rest.title
          : sessions.map((s) => sessionName(s, unit)).join(', '),
    },

    shorten: {
      length: { km: 'Length in km', mi: 'Length in miles' } satisfies InUnit,
      minutes: 'Length in minutes',
      between: (range: RangeM | RangeS, unit: DistanceUnit): string =>
        `Between ${'leastM' in range ? distances(range, unit) : times(range)}`,
      enterBetween: (range: RangeM, unit: DistanceUnit) =>
        `Enter between ${distances(range, unit)}.`,
    },

    heat: {
      title: (date: IsoDate, today: IsoDate): string =>
        date === today ? 'Hot today' : `Hot on ${f.date(date, 'short')}`,
      temperature: { C: 'Temperature in °C', F: 'Temperature in °F' },
      // Paces ease from the first temperature on, and are gone from the second on
      hint: (from: number, noPacesFrom: number, unit: 'C' | 'F') =>
        `Paces ease from ${f.temperature(from, unit)}. From ${f.temperature(noPacesFrom, unit)} the run goes by effort and heart rate.`,
      clear: 'Not hot after all',
    },

    // The time of day a session starts
    startTime: { time: 'Time', remove: 'Remove the time' },

    log: {
      outcome: 'Outcome',
      where: 'Where you ran',
      ranAt: {
        treadmill: plan.session.page.where.treadmill,
        outdoors: 'Outdoors',
      } satisfies Record<NonNullable<SessionLog['where']>, string>,
      addPaces: 'Add your rep paces',
      addPacesHint: 'They count for your pace suggestions.',
      rep: (n: number) => `Rep ${n}`,
      faster: 'Faster',
      slower: 'Slower',
      // How hard the run felt, 1 to 10. A planned effort is plan.session.figure.effort
      effort: 'Effort',
      reason: 'Reason',
    },

    // A new plan in place of the current one
    replace: {
      title: 'Start a new plan?',
      body: 'Your current plan will be kept under Past plans as abandoned.',
      confirm: 'Start new plan',
    },
  };
}
