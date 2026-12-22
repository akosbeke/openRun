import type {
  DistanceUnit,
  IsoDate,
  PaceZones,
  PhaseName,
  PlanRequest,
  Problem,
  Week,
} from '@openrun/engine';
import type { Amount } from '../../codes.js';
import type { Format } from '../../format.js';
import type { Plural } from '../../plural.js';
import { PHASE_NAMES } from '../names.js';
import type { ProblemText } from '../problems.js';
import { sessionText } from './planSession.js';
import type { Setup } from './setup.js';
import type { Shared } from './shared.js';

// In the chart, for a phase too short for its name
const PHASE_LETTERS: Record<PhaseName, string> = {
  leadIn: 'L',
  runWalk: 'R',
  base: 'B',
  build: 'B',
  peak: 'P',
  taper: 'T',
  recovery: 'R',
};

const ADJUSTMENTS: Record<NonNullable<Week['adjustment']>, string> = {
  shortened: 'Shortened',
  away: 'Away',
  easing: 'Easing off',
  tuneUp: 'Tune-up race',
  return: 'Building back',
};

// How a past plan ended
const OUTCOMES: Record<'completed' | 'abandoned', string> = {
  completed: 'Completed',
  abandoned: 'Abandoned',
};

const PACE_ZONES: Record<keyof PaceZones, string> = {
  easyCeiling: 'Easy',
  marathon: 'Marathon',
  threshold: 'Threshold',
  interval: 'Interval',
  repetition: 'Repetition',
};

// Today, the plan and the pages of its workouts
export function planText(
  f: Format,
  plural: Plural,
  shared: Shared,
  problemText: ProblemText,
  { startProblem }: Setup,
) {
  const { planName } = shared;

  // Why a plan could not be built
  const reason = (problem: Problem, unit: DistanceUnit): string => {
    switch (problem.code) {
      case 'plan-too-short': {
        const { minWeeks, availableWeeks } = problem.params;
        return plural(minWeeks, {
          one: `Plan needs at least ${minWeeks} weeks, only ${availableWeeks} available`,
          other: `Plan needs at least ${minWeeks} weeks, only ${availableWeeks} available`,
        });
      }
      case 'plan-too-long':
        return startProblem['plan-too-long'](problem);
      default:
        return problemText(problem, unit);
    }
  };

  return {
    session: sessionText(f, plural, shared),

    today: {
      pickGoal: 'Pick your next goal',
      addRaceResult: 'Add your race result',
      outsidePlan: (start: IsoDate, end: IsoDate) =>
        `Outside this plan (${f.date(start, 'long')} – ${f.date(end, 'long')}).`,
      goToStart: 'Go to plan start',
      addActivity: 'Add an activity',
      activities: 'Activities',
      doneToday: 'Done today',
      week: 'Week',
      previousWeek: 'Previous week',
      nextWeek: 'Next week',
    },

    // A day without a session
    rest: {
      title: 'Rest',
      afterHardDay: 'Yesterday was hard. Today is when it pays off.',
      today: 'Nothing planned today.',
      otherDay: 'Nothing planned.',
    },

    // Before the first plan, and after the last
    none: {
      status: 'No plan right now',
      kicker: 'No plan yet',
      title: 'What’s next?',
      onToday:
        'A race, a base, or getting back into it. openRun builds the weeks around your days.',
      onPlan: 'Your weeks, sessions and paces show here once you start one.',
      start: 'Start a plan',
    },

    // Under the title of the plan's page
    header: {
      // The date has its year when that is not today's
      race: (request: PlanRequest, date: IsoDate, today: IsoDate, unit: DistanceUnit) =>
        `${planName(request, unit)}, ${f.date(date, date.slice(0, 4) === today.slice(0, 4) ? 'dayMonth' : 'dayMonthYear')}`,
      weeks: (request: PlanRequest, n: number, unit: DistanceUnit) =>
        plural(n, {
          one: `${planName(request, unit)}, ${n} week`,
          other: `${planName(request, unit)}, ${n} weeks`,
        }),
      openEnded: (request: PlanRequest, unit: DistanceUnit) =>
        `${planName(request, unit)}, open-ended`,
    },
    adjust: 'Adjust plan',

    overview: {
      weeks: 'Weeks',
      week: (index: number, planned: Amount, unit: DistanceUnit) =>
        `Week ${index}, ${'metres' in planned ? f.distance(planned.metres, unit) : f.duration(planned.seconds)}`,
      phaseLetter: PHASE_LETTERS,
      phase: (phase: PhaseName, first: number, last: number) =>
        first === last
          ? `${PHASE_NAMES[phase]}, week ${first}`
          : `${PHASE_NAMES[phase]}, weeks ${first} to ${last}`,
      race: 'Race',
      yourGoal: 'Your goal',
    },

    week: {
      title: (index: number) => `Week ${index}`,
      days: (index: number) => `Week ${index} days`,
      distanceDone: (doneM: number, plannedM: number, unit: DistanceUnit) =>
        `${f.distanceNumber(doneM, unit)} of ${f.distance(plannedM, unit)}`,
      timeDone: (doneS: number, plannedS: number) =>
        `${f.duration(doneS)} of ${f.duration(plannedS)}`,
      cutback: 'Cutback week',
      adjustment: ADJUSTMENTS,
      earlier: (n: number) => plural(n, { one: `${n} earlier week`, other: `${n} earlier weeks` }),
    },

    yourPlans: 'Your plans',
    newPlan: 'New plan',
    plans: 'Plans',

    next: {
      heading: 'Next plan',
      setUp: 'Set up next plan',
      change: 'Change',
      recovery: (weeks: number) =>
        plural(weeks, { one: `Recovery, ${weeks} week`, other: `Recovery, ${weeks} weeks` }),
      easyRunning: 'Easy running until you pick a goal',
      // start: may differ from the request's, as the plan waits for the one before it
      starts: (request: PlanRequest, start: IsoDate, unit: DistanceUnit) =>
        `${planName(request, unit)}, starts ${f.date(start, 'short')}`,
      notBuilt: (problem: Problem, unit: DistanceUnit): string =>
        problem.code === 'general'
          ? "Your next plan couldn't be built."
          : `Your next plan couldn't be built: ${reason(problem, unit)}`,
      notExtended: (problem: Problem, unit: DistanceUnit): string =>
        problem.code === 'general'
          ? "Your plan couldn't be extended."
          : `Your plan couldn't be extended: ${reason(problem, unit)}`,
      notRestored: (problem: Problem, unit: DistanceUnit): string =>
        problem.code === 'general'
          ? "Your lined-up plan couldn't be restored."
          : `Your lined-up plan couldn't be restored: ${problemText(problem, unit)}`,
      missing: 'No plan follows this one yet.',
    },

    past: {
      heading: 'Past plans',
      outcome: OUTCOMES,
      distanceDone: (doneM: number, plannedM: number, unit: DistanceUnit) =>
        `${f.distance(doneM, unit)} of ${f.distance(plannedM, unit)}`,
      raceTime: (timeS: number) => `Race ${f.raceTime(timeS)}`,
      noneRead: "Past plans couldn't be read.",
      someNotRead: "Some past plans couldn't be read.",
      missing: 'This plan is not in Past plans.',
      notRead: "This plan couldn't be read.",
    },

    details: {
      heading: 'Plan details',
      paceZones: 'Pace zones',
      paceZone: PACE_ZONES,
      hrZones: 'Heart rate zones',
      hrZone: (zone: number) => `Zone ${zone}`,
      vdot: (vdot: number, estimated: boolean) =>
        estimated ? `VDOT ${f.vdot(vdot)} (estimated)` : `VDOT ${f.vdot(vdot)}`,
      noPaces: 'Paces by effort',
      warnings: 'Warnings',
    },

    history: {
      heading: 'History',
      undo: 'Undo',
      undoesLater: (n: number) =>
        plural(n, {
          one: `This also undoes ${n} later change.`,
          other: `This also undoes ${n} later changes.`,
        }),
      undoAll: 'Undo all',
      keep: 'Keep',
    },

    // Beside a run's or an activity's date
    climb: (metres: number, unit: DistanceUnit) => `${f.climb(metres, unit)} climb`,
  };
}

export type PlanText = ReturnType<typeof planText>;
