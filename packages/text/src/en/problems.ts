import { ceilingF, ceilingFt, floorF, floorFt, metresPer } from '@openrun/engine';
import type { DistanceUnit, Problem, ProblemDate } from '@openrun/engine';
import type { Format } from '../format.js';

const DATES: Record<ProblemDate, string> = {
  date: 'Date',
  start: 'The start date',
  planStart: 'Start date',
  race: 'The race date',
  result: 'The result date',
  run: 'The run date',
};

const DONE = { shorten: 'shortened', ease: 'eased' } as const;

// "a week", "two weeks", "10 days"
function timeSpan(days: number): string {
  if (days === 7) return 'a week';
  if (days === 14) return 'two weeks';
  return days % 7 === 0 ? `${days / 7} weeks` : `${days} days`;
}

// What a runner can do about a refused change, or why it was refused
export function problemText(f: Format) {
  // A least or a most in the unit, rounded to stay inside what the engine takes
  const atMost = (metres: number, unit: DistanceUnit): string =>
    f.measure(f.trimmed(Math.floor(metres / metresPer(unit)), 0), unit);
  const atLeast = (metres: number, unit: DistanceUnit): string =>
    f.measure(f.trimmed(Math.ceil((metres * 10) / metresPer(unit)) / 10, 1), unit);

  return (problem: Problem, unit: DistanceUnit): string => {
    switch (problem.code) {
      case 'general':
        return "This change can't be applied. Your plan is unchanged.";

      case 'bad-date': {
        const { date, why } = problem.params;
        const kind = { format: 'YYYY-MM-DD', calendar: 'real calendar' }[why];
        return `${DATES[date]} not a ${kind} date.`;
      }
      case 'date-year':
        return `${DATES[problem.params.date]} must be in ${problem.params.maxYear} or earlier.`;
      case 'date-past':
        return `${DATES[problem.params.date]} must be today or later.`;
      case 'date-outside-plan':
        return `${DATES[problem.params.date]} must fall within the plan.`;

      case 'plan-too-short': {
        const { minWeeks, availableWeeks } = problem.params;
        return `This race needs at least ${minWeeks} weeks of training, and only ${availableWeeks} fit before it.`;
      }
      case 'plan-too-long':
        return `The race is too far away: the earliest sensible start is ${f.date(problem.params.start, 'long')}.`;
      case 'race-before-start':
        return 'The race date must be after the start date.';
      case 'recovery-before-race':
        return 'The race date must not be after the start date.';
      case 'race-distance-range':
        return `Race distance must be more than 0 and at most ${atMost(problem.params.maxM, unit)}.`;
      // The least distance depends on fitness, so it is not named
      case 'race-time-unknown':
        return 'Race distance is too short to predict a time for.';
      case 'goal-pace': {
        const perUnit = metresPer(unit) / 1000;
        const fast = f.raceTime(Math.ceil(problem.params.fastSPerKm * perUnit));
        const slow = f.raceTime(Math.floor(problem.params.slowSPerKm * perUnit));
        return `Goal time must give a pace from ${fast} to ${slow} per ${unit === 'mi' ? 'mile' : 'km'}.`;
      }
      case 'name-too-long':
        return `Name must be at most ${problem.params.maxChars} characters.`;
      case 'notes-too-long':
        return `Injury notes must be at most ${problem.params.maxChars} characters.`;
      case 'weekly-volume-max':
        return `Weekly volume must be at most ${atMost(problem.params.maxKm * 1000, unit)}.`;
      case 'longest-run-max':
        return `Longest run must be at most ${atMost(problem.params.maxKm * 1000, unit)}.`;
      case 'runs-exceed-days':
        return 'Runs per week cannot exceed the number of available days.';
      case 'race-min-runs':
        return `Runs per week must be at least ${problem.params.min} for a race plan.`;
      case 'long-run-day':
        return 'The long run day must be one of the available days.';
      case 'strength-exceeds-days':
        return 'Strength sessions per week cannot exceed the number of strength days.';
      case 'no-layout':
        return `Available days No legal arrangement of ${problem.params.runs} runs on the available days.`;

      case 'result-distance':
        return `Result distance must be more than 0 and at most ${atMost(problem.params.maxM, unit)}.`;
      case 'result-time':
        return `Time s must be greater than 0 and at most ${problem.params.maxS}.`;
      case 'result-unrealistic':
        return 'Result is not a realistic running result.';
      case 'result-after-race':
        return 'The result date must not be after the race date.';
      case 'result-is-goal-race':
        return 'Result is the goal race; enter it in the app, where it starts your recovery.';
      case 'no-paces':
        return 'Kind a run/walk plan has no paces to recalibrate.';
      case 'no-week-left':
        return problem.params.after === 'today'
          ? 'Your plan has no full week left to update.'
          : 'Date leaves no week of the plan to recalibrate.';

      case 'session-not-in-plan':
        return 'This session is not a session of the plan.';
      case 'session-past':
        return 'This session is in the past.';
      case 'move-after-plan':
        return `To date must be on or before ${problem.params.until}.`;
      case 'move-race':
        return 'This session a race cannot move.';
      case 'move-tune-up':
        return 'This session a tune-up race cannot move.';
      case 'move-activity':
        return 'This session a planned activity cannot move; remove it and add it again.';
      case 'move-logged':
        return 'This session a logged session cannot move.';
      case 'move-same-day':
        return 'To date is where the session already is.';
      case 'move-other-week':
        return 'To date must be in the same week as the session.';
      case 'move-past-race':
        return 'To date must be before the race.';
      case 'move-on-tune-up':
        return 'To date is a tune-up race day.';
      case 'move-on-logged':
        return 'To date holds a logged session.';

      case 'only-run':
        return `This session only a run can be ${DONE[problem.params.action]}.`;
      case 'time-trial':
        return `This session a time trial cannot be ${DONE[problem.params.action]}.`;
      case 'session-logged':
        return `This session a logged session cannot be ${DONE[problem.params.action]}.`;
      case 'cannot-shorten':
        return 'This session cannot be shortened.';
      case 'shorten-not-positive':
        return 'Target must be a positive number.';
      case 'shorten-no-distance':
        return 'Target this session has no distance.';
      case 'shorten-not-shorter':
        return 'Target must be shorter than the session.';
      case 'shorten-min-time':
        return `Target must be at least ${problem.params.minutes} minutes.`;
      case 'shorten-min-distance':
        return `Target must be at least ${atLeast(problem.params.metres, unit)}.`;
      case 'shorten-min-run-walk':
        return 'Target is shorter than the shortest version of this run/walk.';

      case 'trip-end-before-start':
        return 'A trip must end on or after its start.';
      case 'trip-too-long':
        return `A trip can be up to ${problem.params.days} days. For longer, start a new plan.`;
      case 'trip-on-race':
      case 'trip-on-tune-up':
        return "Your trip can't include race day.";
      case 'ease-days':
        return `Days must be a whole number from ${problem.params.min} to ${problem.params.max}.`;
      case 'ease-back-kind':
        return 'Only a race or base plan can ease back in.';
      case 'ease-back-too-soon':
        return `Easing back in needs at least ${problem.params.days} days off.`;
      case 'no-suggestion':
        return 'There is no such suggestion any more.';

      case 'heat-range': {
        const { minC, maxC } = problem.params;
        return unit === 'mi'
          ? `Enter from ${f.temperature(floorF(minC), 'F')} to ${f.temperature(ceilingF(maxC), 'F')}.`
          : `Enter from ${f.temperature(minC, 'C')} to ${f.temperature(maxC, 'C')}.`;
      }
      case 'no-hot-day':
        return 'Date has no hot day.';
      case 'second-hot-day':
        return `The plan already has a hot day on ${f.date(problem.params.date, 'short')}.`;
      case 'stay-too-long':
        return `A stay can be up to ${problem.params.days} days.`;
      case 'altitude-range': {
        const { minM, maxM } = problem.params;
        return unit === 'mi'
          ? `From ${f.whole(floorFt(minM))} to ${f.elevation(ceilingFt(maxM), 'ft')}.`
          : `From ${f.whole(minM)} to ${f.elevation(maxM, 'm')}.`;
      }
      case 'altitude-overlap':
        return 'This stay overlaps another altitude stay.';

      case 'not-monday':
      case 'start-before-log':
        return 'Pick a Monday inside your plan, from today on.';
      case 'changes-nothing':
        return 'Change at least one thing.';
      case 'no-effect':
        return 'This change does not affect the weeks left in your plan.';
      case 'repeated-week': {
        const what = { days: 'days', style: 'style', unit: 'units' }[problem.params.what];
        return `A repeated week in your plan cannot change its ${what}.`;
      }

      case 'no-goal-race': {
        const what = problem.params.for === 'goalTime' ? 'goal time' : 'tune-up';
        return `Plan only a plan with a goal race can hold a ${what}.`;
      }
      case 'no-goal-time':
        return 'Your plan has no goal time to clear.';
      case 'tune-up-near-race':
        return `Pick a date at least ${timeSpan(problem.params.days)} before your race.`;
      case 'tune-up-on-activity':
        return 'You planned an activity that day. Pick another date.';
      case 'tune-up-in-taper':
        return 'Pick a date before your taper starts.';
      case 'tune-up-near-another':
        return `Pick a date at least ${timeSpan(problem.params.days)} from your other tune-up.`;
      case 'tune-up-on-log':
        return 'You already ran that day. Pick another date.';
      case 'tune-up-after-hard-day':
        return 'Your log has a hard day right before it. Pick another date.';
      case 'tune-up-too-short':
      case 'tune-up-not-shorter':
        return `Pick a distance of at least ${atLeast(problem.params.minM, unit)}, shorter than your race.`;
      case 'tune-up-name':
        return `Give the race a name of ${problem.params.minChars} to ${problem.params.maxChars} characters.`;
      case 'tune-up-no-fitness':
        return 'Your plan has no fitness to predict a race time from.';

      case 'activity-minutes':
        return `Give a time of ${problem.params.min} to ${problem.params.max} minutes.`;
      case 'activity-on-race-day':
        return 'That day is a race. Pick another date.';
      case 'activity-day-full':
        return `That day has ${problem.params.max} activities already. Pick another date.`;
      case 'activity-after-plan':
        return 'Date is after this plan ends.';
      case 'only-activity':
        return 'This session only a planned activity can be removed.';

      case 'birth-date':
        return 'Check the birth date.';
      case 'max-hr-range':
        return `Max heart rate has to be between ${problem.params.min} and ${problem.params.max}.`;
      case 'rest-hr-range':
        return `Resting heart rate has to be between ${problem.params.min} and ${problem.params.max}.`;
      case 'zone-limit-range':
        return `Use a number between ${problem.params.min} and ${problem.params.max}.`;
      case 'zones-order':
        return 'Each zone has to end above the one before.';
      case 'zones-above-max':
        return 'Zone 4 has to end below your max heart rate.';

      case 'link-no-run':
        return 'This run is not a stored run.';
      case 'link-run-taken':
        return 'This run is already linked to a session.';
      case 'link-run-copy':
        return 'This run is a copy of a run linked to a session.';
      case 'link-not-a-run':
        return 'This session is not a run of the plan.';
      case 'link-session-taken':
        return 'This session is skipped or already has a recorded run.';
      case 'link-session-waiting':
        return 'This session is waiting for its treadmill speeds.';
      case 'link-other-week':
        return 'The run date must be in the same week as the session.';
      case 'link-speeds-missing':
        return 'Treadmill is required for a treadmill run with paced reps.';
      case 'link-speeds-not-asked':
        return 'Treadmill is only for an open session with paced reps run on a treadmill.';
      case 'run-not-linked':
        return 'This run is not linked to a session of the plan.';

      case 'log-session-gone':
        return 'Session id is not a session of the plan.';
      case 'log-other-date':
        return 'The run date must be the date of the session.';
      case 'log-after-today':
        return 'The run date must be today or earlier.';
      case 'skip-reason-missing':
        return 'Pick a reason for skipping.';
      case 'effort-missing':
        return 'Effort is required for this run.';
      case 'effort-range':
        return `Effort must be at least ${problem.params.min} and at most ${problem.params.max}.`;
      case 'rep-speeds-missing':
        return 'Rep speed is required for this run.';
      case 'rep-speeds-not-asked':
        return 'Rep speed only a log of a pace-checked run has rep speeds.';
      case 'rep-speeds-too-many':
        return `Rep speed must have at most ${problem.params.count} items.`;
      case 'rep-speeds-count':
        return `Rep speed must have ${problem.params.count} values, one per paced rep.`;
      case 'rep-speed-range':
        return `Rep speed must be at least ${problem.params.minKph} and at most ${problem.params.maxKph}.`;
      case 'rep-speed-step':
        return `Rep speed must be a multiple of ${f.trimmed(problem.params.step, 1)}${problem.params.unit === 'mi' ? ' mph' : ''}.`;

      case 'lined-start':
        return 'Pick a start date after today.';
      case 'undo-loses-run':
        return 'The change cannot be undone without losing a done run.';
      case 'change-not-found':
        return 'This change is no longer in the history.';
    }
  };
}

export type ProblemText = ReturnType<typeof problemText>;
