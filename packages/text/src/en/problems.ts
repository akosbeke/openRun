import { ceilingF, ceilingFt, floorF, floorFt, metresPer } from '@openrun/engine';
import type { DistanceUnit, Problem, ProblemDate } from '@openrun/engine';
import type { Format } from '../format.js';
import type { Plural } from '../plural.js';

const DATES: Record<ProblemDate, string> = {
  date: 'This date',
  start: 'The start date',
  planStart: 'The start date',
  race: 'The race date',
  result: 'The result date',
  run: 'The run date',
};

const DONE = { shorten: 'shortened', ease: 'eased' } as const;

// Also said where nothing was refused
export const NO_WEEK_LEFT = 'Your plan has no full week left to change.';
export const RUN_GONE = 'This run is no longer here.';

// "a week", "two weeks", "10 days"
function timeSpan(days: number): string {
  if (days === 7) return 'a week';
  if (days === 14) return 'two weeks';
  return days % 7 === 0 ? `${days / 7} weeks` : `${days} days`;
}

// What a runner can do about a refused change, or why it was refused
export function problemText(f: Format, plural: Plural) {
  // A least or a most in the unit, rounded to stay inside what the engine takes
  const atMost = (metres: number, unit: DistanceUnit): string =>
    f.measure(f.trimmed(Math.floor(metres / metresPer(unit)), 0), unit);
  const atLeast = (metres: number, unit: DistanceUnit): string =>
    f.measure(f.trimmed(Math.ceil((metres * 10) / metresPer(unit)) / 10, 1), unit);

  return (problem: Problem, unit: DistanceUnit): string => {
    switch (problem.code) {
      case 'general':
        return "This change can't be applied. Your plan is unchanged.";

      case 'bad-date':
        return `${DATES[problem.params.date]} isn't valid. Pick another one.`;
      case 'date-year':
        return `${DATES[problem.params.date]} is too far away. Pick a date no later than the year ${problem.params.maxYear}.`;
      case 'date-past':
        return `${DATES[problem.params.date]} is in the past. Pick a date from today on.`;
      case 'date-outside-plan':
        return `${DATES[problem.params.date]} is outside your plan. Pick a date inside it.`;

      case 'plan-too-short': {
        const { minWeeks, availableWeeks } = problem.params;
        const fits =
          availableWeeks === 0
            ? 'no full week fits'
            : plural(availableWeeks, {
                one: `only ${availableWeeks} fits`,
                other: `only ${availableWeeks} fit`,
              });
        return `This race needs at least ${minWeeks} weeks of training, and ${fits} before it.`;
      }
      case 'plan-too-long':
        return `The race is too far away. The earliest start that makes sense is ${f.date(problem.params.start, 'long')}.`;
      case 'race-before-start':
        return 'The race date must be after the start date.';
      case 'recovery-before-race':
        return "The start date can't be before the race you're recovering from.";
      case 'race-distance-range':
        return `Enter a race distance of up to ${atMost(problem.params.maxM, unit)}.`;
      // The least distance depends on fitness, so it is not named
      case 'race-time-unknown':
        return "openRun can't predict a time for this race distance. Enter another distance.";
      case 'goal-pace': {
        const perUnit = metresPer(unit) / 1000;
        const fast = f.raceTime(Math.ceil(problem.params.fastSPerKm * perUnit));
        const slow = f.raceTime(Math.floor(problem.params.slowSPerKm * perUnit));
        return `Enter a goal time that gives a pace from ${fast} to ${slow} per ${unit === 'mi' ? 'mile' : 'km'}.`;
      }
      case 'name-too-long':
        return `The race name can have up to ${problem.params.maxChars} characters.`;
      case 'notes-too-long':
        return `Your injury notes can have up to ${problem.params.maxChars} characters.`;
      case 'weekly-volume-max':
        return `Enter a weekly distance of up to ${atMost(problem.params.maxKm * 1000, unit)}.`;
      case 'longest-run-max':
        return `Enter a longest run of up to ${atMost(problem.params.maxKm * 1000, unit)}.`;
      case 'runs-exceed-days':
        return 'You have more runs a week than days to run. Add a day or run less often.';
      case 'race-min-runs':
        return `A race plan needs at least ${problem.params.min} runs a week.`;
      case 'long-run-day':
        return 'Your long run has to be on one of the days you can run.';
      case 'strength-exceeds-days':
        return 'You have more strength sessions a week than days to lift. Add a day or lift less often.';
      case 'no-layout':
        return plural(problem.params.runs, {
          one: `${problem.params.runs} run a week doesn't fit on the days you can run. Pick other days or run less often.`,
          other: `${problem.params.runs} runs a week don't fit on the days you can run. Pick other days or run less often.`,
        });

      case 'result-distance':
        return `Enter a result distance of up to ${atMost(problem.params.maxM, unit)}.`;
      case 'result-time':
        return `Enter a result time of up to ${problem.params.maxS / 3600} hours.`;
      case 'result-unrealistic':
        return "This distance and time don't look like a real running result. Check them both.";
      case 'result-after-race':
        return "The result can't be from after your race day.";
      case 'result-is-goal-race':
        return "This is the result of your goal race. Add it on the race's own page, where it starts your recovery.";
      case 'no-paces':
        return 'A run/walk plan has no paces to update.';
      case 'no-week-left':
        return problem.params.after === 'today'
          ? NO_WEEK_LEFT
          : "Your plan has no week left after this result, so there's nothing to update.";

      case 'session-not-in-plan':
      case 'log-session-gone':
        return 'This session is no longer in your plan.';
      case 'session-past':
        return 'This session is in the past.';
      case 'move-after-plan':
        return `This plan ends on ${f.date(problem.params.until, 'short')}. Pick a day up to then.`;
      case 'move-race':
        return "A race can't be moved.";
      case 'move-tune-up':
        return "A tune-up race can't be moved.";
      case 'move-activity':
        return "A planned activity can't be moved. Remove it and add it again.";
      case 'move-logged':
        return "A logged session can't be moved.";
      case 'move-same-day':
        return 'This session is already on that day. Pick another day.';
      case 'move-other-week':
        return 'A session can only move within its own week.';
      case 'move-past-race':
        return 'Pick a day before your race.';
      case 'move-on-tune-up':
        return 'That day has a tune-up race. Pick another day.';
      case 'move-on-logged':
        return 'That day has a logged session. Pick another day.';

      case 'only-run':
        return `Only a run can be ${DONE[problem.params.action]}.`;
      case 'time-trial':
        return `A time trial can't be ${DONE[problem.params.action]}.`;
      case 'session-logged':
        return `A logged session can't be ${DONE[problem.params.action]}.`;
      case 'cannot-shorten':
        return "This session can't be shortened.";
      case 'shorten-not-positive':
        return 'Enter a number above 0.';
      case 'shorten-no-distance':
        return 'This session has no distance to shorten.';
      case 'shorten-not-shorter':
        return 'Enter less than the session has now.';
      case 'shorten-min-time':
        return `Enter at least ${problem.params.minutes} minutes.`;
      case 'shorten-min-distance':
        return `Enter at least ${atLeast(problem.params.metres, unit)}.`;
      case 'shorten-min-run-walk':
        return "This run/walk can't get that short. Enter a longer time.";

      case 'trip-end-before-start':
        return 'A trip must end on or after its start.';
      case 'trip-too-long':
        return `A trip can be up to ${problem.params.days} days. For longer, start a new plan.`;
      case 'trip-on-race':
      case 'trip-on-tune-up':
        return "Your trip can't include race day.";
      case 'ease-days':
        return `Choose from ${problem.params.min} to ${problem.params.max} days.`;
      case 'ease-back-kind':
        return 'Only a race plan or a base plan can ease back in.';
      case 'ease-back-too-soon':
        return `You can ease back in after at least ${problem.params.days} days off.`;
      case 'no-suggestion':
        return 'This suggestion is no longer available.';

      case 'heat-range': {
        const { minC, maxC } = problem.params;
        return unit === 'mi'
          ? `Enter a temperature from ${f.temperature(floorF(minC), 'F')} to ${f.temperature(ceilingF(maxC), 'F')}.`
          : `Enter a temperature from ${f.temperature(minC, 'C')} to ${f.temperature(maxC, 'C')}.`;
      }
      case 'no-hot-day':
        return "That day isn't marked as hot.";
      case 'second-hot-day':
        return `The plan already has a hot day on ${f.date(problem.params.date, 'short')}.`;
      case 'stay-too-long':
        return `A stay can be up to ${problem.params.days} days.`;
      case 'altitude-range': {
        const { minM, maxM } = problem.params;
        return unit === 'mi'
          ? `Enter an elevation from ${f.whole(floorFt(minM))} to ${f.elevation(ceilingFt(maxM), 'ft')}.`
          : `Enter an elevation from ${f.whole(minM)} to ${f.elevation(maxM, 'm')}.`;
      }
      case 'altitude-overlap':
        return 'This stay overlaps another altitude stay.';

      case 'not-monday':
      case 'start-before-log':
        return 'Pick a Monday inside your plan, from today on.';
      case 'changes-nothing':
        return 'Change at least one thing.';
      case 'no-effect':
        return "This change doesn't affect the weeks left in your plan.";
      case 'repeated-week': {
        const what = { days: 'days', style: 'style', unit: 'units' }[problem.params.what];
        return `Your plan has a repeated week, so its ${what} can't be changed.`;
      }

      case 'no-goal-race': {
        const what = problem.params.for === 'goalTime' ? 'goal time' : 'tune-up race';
        return `Only a plan with a goal race can have a ${what}.`;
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
        return 'That date is after the end of your plan. Pick an earlier date.';
      case 'only-activity':
        return 'Only a planned activity can be removed.';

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
        return RUN_GONE;
      case 'link-run-taken':
        return 'This run is already linked to a session.';
      case 'link-run-copy':
        return 'This is a copy of a run that is already linked to a session.';
      case 'link-not-a-run':
        return 'This session is no longer a run in your plan.';
      case 'link-session-taken':
        return 'This session is skipped or already has a recorded run.';
      case 'link-session-waiting':
        return 'This session is waiting for its treadmill speeds.';
      case 'link-other-week':
        return 'A run can only be linked to a session of the same week.';
      case 'link-speeds-missing':
        return 'Add your treadmill speeds to link this run.';
      case 'link-speeds-not-asked':
        return "This session doesn't need treadmill speeds.";
      case 'run-not-linked':
        return "This run isn't linked to a session of your plan.";

      case 'log-other-date':
        return 'A run is logged on the date of its session.';
      case 'log-after-today':
        return 'This run is still to come. You can log it from its day on.';
      case 'skip-reason-missing':
        return 'Pick a reason for skipping.';
      case 'effort-missing':
        return 'Add your effort for this run.';
      case 'effort-range':
        return `Choose an effort from ${problem.params.min} to ${problem.params.max}.`;
      case 'rep-speeds-missing':
        return 'Add the speed of each rep.';
      case 'rep-speeds-not-asked':
        return "This run doesn't need rep speeds.";
      case 'rep-speeds-too-many':
      case 'rep-speeds-count':
        return plural(problem.params.count, {
          one: `Add ${problem.params.count} speed, for the one rep.`,
          other: `Add ${problem.params.count} speeds, one for each rep.`,
        });
      case 'rep-speed-range': {
        const perUnit = metresPer(unit) / 1000;
        const least = f.trimmed(Math.ceil((problem.params.minKph * 10) / perUnit) / 10, 1);
        const most = f.trimmed(Math.floor((problem.params.maxKph * 10) / perUnit) / 10, 1);
        return `Enter rep speeds from ${least} to ${f.measure(most, f.speedUnit(unit))}.`;
      }
      case 'rep-speed-step':
        return `Rep speeds go in steps of ${f.measure(f.trimmed(problem.params.step, 1), f.speedUnit(problem.params.unit))}.`;

      case 'lined-start':
        return 'Pick a start date after today.';
      case 'undo-loses-run':
        return "This change can't be undone without losing a run you've done.";
      case 'change-not-found':
        return 'This change is no longer in the history.';
    }
  };
}

export type ProblemText = ReturnType<typeof problemText>;
