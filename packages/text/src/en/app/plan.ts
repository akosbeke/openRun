import type {
  DistanceUnit,
  IsoDate,
  PaceZones,
  PhaseName,
  PlanRequest,
  Problem,
  Week,
} from '@plansays/engine';
import type { Amount } from '../../codes.js';
import type { Format } from '../../format.js';
import type { Plural } from '../../plural.js';
import { PHASE_NAMES } from '../names.js';
import type { ProblemText } from '../problems.js';
import { sessionText } from './planSession.js';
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
export function planText(f: Format, plural: Plural, shared: Shared, problemText: ProblemText) {
  const { planName } = shared;

  return {
    session: sessionText(f, plural),

    today: {
      pickGoal: 'Pick your next goal',
      addRaceResult: 'Add your race result',
      outsidePlan: (start: IsoDate, end: IsoDate) =>
        `This day is outside this plan (${f.date(start, 'long')} – ${f.date(end, 'long')}).`,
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
      title: "What's next?",
      onToday:
        'A race, a base, or getting back into it. Plan Says Run builds the weeks around your days.',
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
    // On Plan: its two buttons are named by their options in adjust
    adjustPanel: {
      title: 'Not feeling well, or going away?',
      sub: 'Tell the plan, and it makes room for it.',
      more: 'More ways to adjust',
    },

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
      ofPlan: (index: number, last: number) => `Week ${index} of ${last}`,
      days: (index: number) => `Week ${index} days`,
      distanceDone: (doneM: number, plannedM: number, unit: DistanceUnit) =>
        `${f.distanceNumber(doneM, unit)} of ${f.distance(plannedM, unit)}`,
      timeDone: (doneS: number, plannedS: number) =>
        `${f.duration(doneS)} of ${f.duration(plannedS)}`,
      cutback: 'Cutback week',
      adjustment: ADJUSTMENTS,
      earlier: (n: number) => plural(n, { one: `${n} earlier week`, other: `${n} earlier weeks` }),
    },

    // Under the title of All weeks
    allWeeks: { sub: 'Hold a session to move it' },

    newPlan: 'New plan',

    // On Plan, under the names of the pages it opens
    rows: {
      nextRecovery: (weeks: number) =>
        plural(weeks, {
          one: `Next: Recovery, ${weeks} week`,
          other: `Next: Recovery, ${weeks} weeks`,
        }),
      nextEasyRunning: 'Next: easy running until you pick a goal',
      nextStarts: (request: PlanRequest, start: IsoDate, unit: DistanceUnit) =>
        `Next: ${planName(request, unit)}, starts ${f.date(start, 'short')}`,
      plans: 'Past and next plans',
      fitness: (distanceM: number, timeS: number, unit: DistanceUnit) =>
        `Fitness today: ${f.raceDistance(distanceM, unit)} in ${f.raceTime(timeS)}`,
      // Of a plan without a race
      paces: 'What your sessions are based on',
      lastChange: (date: IsoDate) => `Last one ${f.date(date, 'short')}, with Undo`,
    },

    // The groups of Your plans
    group: { now: 'Now', next: 'Next', past: 'Past' },

    next: {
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
          : `Your next plan couldn't be built. ${problemText(problem, unit)}`,
      notExtended: (problem: Problem, unit: DistanceUnit): string =>
        problem.code === 'general'
          ? "Your plan couldn't be extended."
          : `Your plan couldn't be extended. ${problemText(problem, unit)}`,
      notRestored: (problem: Problem, unit: DistanceUnit): string =>
        problem.code === 'general'
          ? "Your lined-up plan couldn't be restored."
          : `Your lined-up plan couldn't be restored. ${problemText(problem, unit)}`,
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
      missing: "This plan isn't in Past plans.",
      notRead: "This plan couldn't be read.",
    },

    details: {
      heading: 'Notes on your plan',
      paceZones: 'Pace zones',
      paceZone: PACE_ZONES,
      hrZones: 'Heart rate zones',
      hrZone: (zone: number) => `Zone ${zone}`,
      vdot: (vdot: number, estimated: boolean) =>
        estimated
          ? `Your paces come from a VDOT of ${f.vdot(vdot)} (estimated).`
          : `Your paces come from a VDOT of ${f.vdot(vdot)}.`,
      noPaces: 'Your sessions go by effort, not by pace.',
      warnings: 'Warnings',
    },

    changes: {
      none: 'No changes to undo.',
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
