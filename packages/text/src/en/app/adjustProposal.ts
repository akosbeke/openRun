import type { DistanceUnit, Session, WeekTotals } from '@plansays/engine';
import type { Format } from '../../format.js';
import type { Plural } from '../../plural.js';
import { weekSizes } from '../../weekSizes.js';
import { distanceNames } from '../names.js';
import type { PlanText } from './plan.js';

// The preview of a change to the plan
export function proposalText(f: Format, plural: Plural, { rest, session, week }: PlanText) {
  const { sessionName } = distanceNames(f);
  return {
    title: 'Proposed change',
    weeks: (first: number, last: number): string =>
      first === last ? week.title(first) : `Weeks ${first}–${last}`,
    changesInWeek: (index: number) => `Week ${index} changes`,
    moreWeeks: (n: number) =>
      plural(n, { one: `${n} more week changed`, other: `${n} more weeks changed` }),

    // A day before or after the change: what is on it, and below that the sizes in the same order
    names: (sessions: readonly Session[], unit: DistanceUnit): string =>
      sessions.length === 0 ? rest.title : sessions.map((s) => sessionName(s, unit)).join(' + '),
    sizes: (sessions: readonly Session[], unit: DistanceUnit) =>
      sessions.map((s) => session.size(s, unit)).join(' · '),
    // For screen readers, between the day before the change and after it
    becomes: 'becomes',

    // What a week adds up to before a session moved into or out of it, and after
    weekChange: (
      index: number,
      before: WeekTotals,
      after: WeekTotals,
      unit: DistanceUnit,
    ): string => {
      const sizes = weekSizes(f, before, after, unit);
      return `${week.title(index)}: ${sizes.number} → ${sizes.after}`;
    },
    // The same for screen readers
    weekChangeSpoken: (
      index: number,
      before: WeekTotals,
      after: WeekTotals,
      unit: DistanceUnit,
    ): string => {
      const sizes = weekSizes(f, before, after, unit);
      return `${week.title(index)}: from ${sizes.number} to ${sizes.after}`;
    },

    nothing: 'Nothing changes.',
    changeGoalTime: 'Change goal time',
    outdated:
      'Your runs or your plan changed while this was open. Close it and make the change again.',
    apply: 'Apply',
    historyNote: 'Applied changes go to Plan › History, where you can undo them.',

    // A change made on this device that the server's plan makes different
    recheck: {
      why: 'Your plan changed on another device since you made this. This is what it does now.',
      nothing: 'It no longer changes anything, so dropping it loses nothing.',
      drop: 'Drop it',
      // n: the changes made after it
      behind: (n: number) =>
        plural(n, {
          one: `${n} change made after it waits until you choose. Dropping it keeps that change.`,
          other: `${n} changes made after it wait until you choose. Dropping it keeps them.`,
        }),
    },
  };
}
