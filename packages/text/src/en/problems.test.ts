import type { Problem, ProblemCode } from '@openrun/engine';
import { textFor } from '../text.js';

type ParamsOf<C extends ProblemCode> =
  Extract<Problem, { code: C }> extends { params: infer P } ? P : undefined;
type Case<P> = readonly [params: P, km: string, mi?: string];

const NONE = undefined;

// Every code: what a runner reads in km, and in miles where it differs
const SENTENCES: { readonly [C in ProblemCode]: readonly Case<ParamsOf<C>>[] } = {
  general: [[NONE, "This change can't be applied. Your plan is unchanged."]],

  'bad-date': [
    [{ date: 'date', why: 'format' }, 'Date not a YYYY-MM-DD date.'],
    [{ date: 'planStart', why: 'calendar' }, 'Start date not a real calendar date.'],
    [{ date: 'result', why: 'calendar' }, 'The result date not a real calendar date.'],
  ],
  'date-year': [[{ date: 'race', maxYear: 9000 }, 'The race date must be in 9000 or earlier.']],
  'date-past': [
    [{ date: 'start' }, 'The start date must be today or later.'],
    [{ date: 'date' }, 'Date must be today or later.'],
  ],
  'date-outside-plan': [[{ date: 'start' }, 'The start date must fall within the plan.']],

  'plan-too-short': [
    [
      { minWeeks: 4, availableWeeks: 2 },
      'This race needs at least 4 weeks of training, and only 2 fit before it.',
    ],
  ],
  'plan-too-long': [
    [
      { start: '2027-11-01' },
      'The race is too far away: the earliest sensible start is Mon 1 Nov 2027.',
    ],
  ],
  'race-before-start': [[NONE, 'The race date must be after the start date.']],
  'recovery-before-race': [[NONE, 'The race date must not be after the start date.']],
  'race-distance-range': [
    [
      { maxM: 50_000 },
      'Race distance must be more than 0 and at most 50 km.',
      'Race distance must be more than 0 and at most 31 mi.',
    ],
  ],
  'race-time-unknown': [[NONE, 'Race distance is too short to predict a time for.']],
  'goal-pace': [
    [
      { fastSPerKm: 150, slowSPerKm: 900 },
      'Goal time must give a pace from 2:30 to 15:00 per km.',
      'Goal time must give a pace from 4:02 to 24:08 per mile.',
    ],
  ],
  'name-too-long': [[{ maxChars: 500 }, 'Name must be at most 500 characters.']],
  'notes-too-long': [[{ maxChars: 500 }, 'Injury notes must be at most 500 characters.']],
  'weekly-volume-max': [
    [
      { maxKm: 300 },
      'Weekly volume must be at most 300 km.',
      'Weekly volume must be at most 186 mi.',
    ],
  ],
  'longest-run-max': [
    [{ maxKm: 100 }, 'Longest run must be at most 100 km.', 'Longest run must be at most 62 mi.'],
  ],
  'runs-exceed-days': [[NONE, 'Runs per week cannot exceed the number of available days.']],
  'race-min-runs': [[{ min: 2 }, 'Runs per week must be at least 2 for a race plan.']],
  'long-run-day': [[NONE, 'The long run day must be one of the available days.']],
  'strength-exceeds-days': [
    [NONE, 'Strength sessions per week cannot exceed the number of strength days.'],
  ],
  'no-layout': [
    [{ runs: 4 }, 'Available days No legal arrangement of 4 runs on the available days.'],
  ],

  'result-distance': [
    [
      { maxM: 100_000 },
      'Result distance must be more than 0 and at most 100 km.',
      'Result distance must be more than 0 and at most 62 mi.',
    ],
  ],
  'result-time': [[{ maxS: 172_800 }, 'Time s must be greater than 0 and at most 172800.']],
  'result-unrealistic': [[NONE, 'Result is not a realistic running result.']],
  'result-after-race': [[NONE, 'The result date must not be after the race date.']],
  'result-is-goal-race': [
    [NONE, 'Result is the goal race; enter it in the app, where it starts your recovery.'],
  ],
  'no-paces': [[NONE, 'Kind a run/walk plan has no paces to recalibrate.']],
  'no-week-left': [
    [{ after: 'today' }, 'Your plan has no full week left to update.'],
    [{ after: 'result' }, 'Date leaves no week of the plan to recalibrate.'],
  ],

  'session-not-in-plan': [[NONE, 'This session is not a session of the plan.']],
  'session-past': [[NONE, 'This session is in the past.']],
  'move-after-plan': [[{ until: '2026-11-22' }, 'To date must be on or before 2026-11-22.']],
  'move-race': [[NONE, 'This session a race cannot move.']],
  'move-tune-up': [[NONE, 'This session a tune-up race cannot move.']],
  'move-activity': [
    [NONE, 'This session a planned activity cannot move; remove it and add it again.'],
  ],
  'move-logged': [[NONE, 'This session a logged session cannot move.']],
  'move-same-day': [[NONE, 'To date is where the session already is.']],
  'move-other-week': [[NONE, 'To date must be in the same week as the session.']],
  'move-past-race': [[NONE, 'To date must be before the race.']],
  'move-on-tune-up': [[NONE, 'To date is a tune-up race day.']],
  'move-on-logged': [[NONE, 'To date holds a logged session.']],

  'only-run': [
    [{ action: 'shorten' }, 'This session only a run can be shortened.'],
    [{ action: 'ease' }, 'This session only a run can be eased.'],
  ],
  'time-trial': [[{ action: 'shorten' }, 'This session a time trial cannot be shortened.']],
  'session-logged': [[{ action: 'ease' }, 'This session a logged session cannot be eased.']],
  'cannot-shorten': [[NONE, 'This session cannot be shortened.']],
  'shorten-not-positive': [[NONE, 'Target must be a positive number.']],
  'shorten-no-distance': [[NONE, 'Target this session has no distance.']],
  'shorten-not-shorter': [[NONE, 'Target must be shorter than the session.']],
  'shorten-min-time': [[{ minutes: 15 }, 'Target must be at least 15 minutes.']],
  'shorten-min-distance': [
    [{ metres: 3401 }, 'Target must be at least 3.5 km.', 'Target must be at least 2.2 mi.'],
  ],
  'shorten-min-run-walk': [[NONE, 'Target is shorter than the shortest version of this run/walk.']],

  'trip-end-before-start': [[NONE, 'A trip must end on or after its start.']],
  'trip-too-long': [[{ days: 28 }, 'A trip can be up to 28 days. For longer, start a new plan.']],
  'trip-on-race': [[NONE, "Your trip can't include race day."]],
  'trip-on-tune-up': [[NONE, "Your trip can't include race day."]],
  'ease-days': [[{ min: 3, max: 14 }, 'Days must be a whole number from 3 to 14.']],
  'ease-back-kind': [[NONE, 'Only a race or base plan can ease back in.']],
  'ease-back-too-soon': [[{ days: 7 }, 'Easing back in needs at least 7 days off.']],
  'no-suggestion': [[NONE, 'There is no such suggestion any more.']],

  'heat-range': [
    [{ minC: 16, maxC: 50 }, 'Enter from 16 °C to 50 °C.', 'Enter from 60 °F to 122 °F.'],
  ],
  'no-hot-day': [[NONE, 'Date has no hot day.']],
  'second-hot-day': [[{ date: '2026-12-21' }, 'The plan already has a hot day on 21 Dec.']],
  'stay-too-long': [[{ days: 28 }, 'A stay can be up to 28 days.']],
  'altitude-range': [
    [{ minM: 1001, maxM: 5000 }, 'From 1,001 to 5,000 m.', 'From 3,283 to 16,405 ft.'],
  ],
  'altitude-overlap': [[NONE, 'This stay overlaps another altitude stay.']],

  'not-monday': [[NONE, 'Pick a Monday inside your plan, from today on.']],
  'start-before-log': [[NONE, 'Pick a Monday inside your plan, from today on.']],
  'changes-nothing': [[NONE, 'Change at least one thing.']],
  'no-effect': [[NONE, 'This change does not affect the weeks left in your plan.']],
  'repeated-week': [
    [{ what: 'days' }, 'A repeated week in your plan cannot change its days.'],
    [{ what: 'style' }, 'A repeated week in your plan cannot change its style.'],
    [{ what: 'unit' }, 'A repeated week in your plan cannot change its units.'],
  ],

  'no-goal-race': [
    [{ for: 'goalTime' }, 'Plan only a plan with a goal race can hold a goal time.'],
    [{ for: 'tuneUp' }, 'Plan only a plan with a goal race can hold a tune-up.'],
  ],
  'no-goal-time': [[NONE, 'Your plan has no goal time to clear.']],
  'tune-up-near-race': [
    [{ days: 14 }, 'Pick a date at least two weeks before your race.'],
    [{ days: 21 }, 'Pick a date at least 3 weeks before your race.'],
    [{ days: 10 }, 'Pick a date at least 10 days before your race.'],
  ],
  'tune-up-on-activity': [[NONE, 'You planned an activity that day. Pick another date.']],
  'tune-up-in-taper': [[NONE, 'Pick a date before your taper starts.']],
  'tune-up-near-another': [[{ days: 7 }, 'Pick a date at least a week from your other tune-up.']],
  'tune-up-on-log': [[NONE, 'You already ran that day. Pick another date.']],
  'tune-up-after-hard-day': [[NONE, 'Your log has a hard day right before it. Pick another date.']],
  'tune-up-too-short': [
    [
      { minM: 1000 },
      'Pick a distance of at least 1 km, shorter than your race.',
      'Pick a distance of at least 0.7 mi, shorter than your race.',
    ],
  ],
  'tune-up-not-shorter': [
    [
      { minM: 1000, raceM: 10_000 },
      'Pick a distance of at least 1 km, shorter than your race.',
      'Pick a distance of at least 0.7 mi, shorter than your race.',
    ],
  ],
  'tune-up-name': [[{ minChars: 1, maxChars: 60 }, 'Give the race a name of 1 to 60 characters.']],
  'tune-up-no-fitness': [[NONE, 'Your plan has no fitness to predict a race time from.']],

  'activity-minutes': [[{ min: 10, max: 1440 }, 'Give a time of 10 to 1440 minutes.']],
  'activity-on-race-day': [[NONE, 'That day is a race. Pick another date.']],
  'activity-day-full': [[{ max: 2 }, 'That day has 2 activities already. Pick another date.']],
  'activity-after-plan': [[NONE, 'Date is after this plan ends.']],
  'only-activity': [[NONE, 'This session only a planned activity can be removed.']],

  'birth-date': [[NONE, 'Check the birth date.']],
  'max-hr-range': [[{ min: 100, max: 230 }, 'Max heart rate has to be between 100 and 230.']],
  'rest-hr-range': [[{ min: 30, max: 100 }, 'Resting heart rate has to be between 30 and 100.']],
  'zone-limit-range': [[{ min: 60, max: 230 }, 'Use a number between 60 and 230.']],
  'zones-order': [[NONE, 'Each zone has to end above the one before.']],
  'zones-above-max': [[NONE, 'Zone 4 has to end below your max heart rate.']],

  'link-no-run': [[NONE, 'This run is not a stored run.']],
  'link-run-taken': [[NONE, 'This run is already linked to a session.']],
  'link-run-copy': [[NONE, 'This run is a copy of a run linked to a session.']],
  'link-not-a-run': [[NONE, 'This session is not a run of the plan.']],
  'link-session-taken': [[NONE, 'This session is skipped or already has a recorded run.']],
  'link-session-waiting': [[NONE, 'This session is waiting for its treadmill speeds.']],
  'link-other-week': [[NONE, 'The run date must be in the same week as the session.']],
  'link-speeds-missing': [[NONE, 'Treadmill is required for a treadmill run with paced reps.']],
  'link-speeds-not-asked': [
    [NONE, 'Treadmill is only for an open session with paced reps run on a treadmill.'],
  ],
  'run-not-linked': [[NONE, 'This run is not linked to a session of the plan.']],

  'log-session-gone': [[NONE, 'Session id is not a session of the plan.']],
  'log-other-date': [[NONE, 'The run date must be the date of the session.']],
  'log-after-today': [[NONE, 'The run date must be today or earlier.']],
  'skip-reason-missing': [[NONE, 'Pick a reason for skipping.']],
  'effort-missing': [[NONE, 'Effort is required for this run.']],
  'effort-range': [[{ min: 1, max: 10 }, 'Effort must be at least 1 and at most 10.']],
  'rep-speeds-missing': [[NONE, 'Rep speed is required for this run.']],
  'rep-speeds-not-asked': [[NONE, 'Rep speed only a log of a pace-checked run has rep speeds.']],
  'rep-speeds-too-many': [[{ count: 3 }, 'Rep speed must have at most 3 items.']],
  'rep-speeds-count': [[{ count: 3 }, 'Rep speed must have 3 values, one per paced rep.']],
  'rep-speed-range': [[{ minKph: 3, maxKph: 25 }, 'Rep speed must be at least 3 and at most 25.']],
  'rep-speed-step': [
    [{ step: 0.1, unit: 'km' }, 'Rep speed must be a multiple of 0.1.'],
    [{ step: 0.1, unit: 'mi' }, 'Rep speed must be a multiple of 0.1 mph.'],
  ],

  'lined-start': [[NONE, 'Pick a start date after today.']],
  'undo-loses-run': [[NONE, 'The change cannot be undone without losing a done run.']],
  'change-not-found': [[NONE, 'This change is no longer in the history.']],
};

const rows = Object.entries(SENTENCES).flatMap(([code, cases]) =>
  (cases as readonly Case<unknown>[]).map(([params, km, mi]) => ({
    problem: (params === undefined ? { code } : { code, params }) as Problem,
    km,
    mi: mi ?? km,
  })),
);

describe('problem', () => {
  const { problem: say } = textFor('en');

  it.each(rows)('$problem.code: $km', ({ problem, km, mi }) => {
    expect(say(problem, 'km')).toBe(km);
    expect(say(problem, 'mi')).toBe(mi);
  });
});
