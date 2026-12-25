import type { Problem, ProblemCode } from '@plansays/engine';
import { textFor } from '../text.js';

type ParamsOf<C extends ProblemCode> =
  Extract<Problem, { code: C }> extends { params: infer P } ? P : undefined;
type Case<P> = readonly [params: P, km: string, mi?: string];

const NONE = undefined;

// Every code: what a runner reads in km, and in miles where it differs
const SENTENCES: { readonly [C in ProblemCode]: readonly Case<ParamsOf<C>>[] } = {
  general: [[NONE, "This change can't be applied. Your plan is unchanged."]],

  'bad-date': [
    [{ date: 'date', why: 'format' }, "This date isn't valid. Pick another one."],
    [{ date: 'planStart', why: 'calendar' }, "The start date isn't valid. Pick another one."],
    [{ date: 'result', why: 'calendar' }, "The result date isn't valid. Pick another one."],
  ],
  'date-year': [
    [
      { date: 'race', maxYear: 9000 },
      'The race date is too far away. Pick a date no later than the year 9000.',
    ],
  ],
  'date-past': [
    [{ date: 'start' }, 'The start date is in the past. Pick a date from today on.'],
    [{ date: 'date' }, 'This date is in the past. Pick a date from today on.'],
  ],
  'date-outside-plan': [
    [{ date: 'start' }, 'The start date is outside your plan. Pick a date inside it.'],
  ],

  'plan-too-short': [
    [
      { minWeeks: 4, availableWeeks: 2 },
      'This race needs at least 4 weeks of training, and only 2 fit before it.',
    ],
    [
      { minWeeks: 6, availableWeeks: 1 },
      'This race needs at least 6 weeks of training, and only 1 fits before it.',
    ],
    [
      { minWeeks: 4, availableWeeks: 0 },
      'This race needs at least 4 weeks of training, and no full week fits before it.',
    ],
  ],
  'plan-too-long': [
    [
      { start: '2027-11-01' },
      'The race is too far away. The earliest start that makes sense is Mon 1 Nov 2027.',
    ],
  ],
  'race-before-start': [[NONE, 'The race date must be after the start date.']],
  'recovery-before-race': [
    [NONE, "The start date can't be before the race you're recovering from."],
  ],
  'race-distance-range': [
    [
      { maxM: 50_000 },
      'Enter a race distance of up to 50 km.',
      'Enter a race distance of up to 31 mi.',
    ],
  ],
  'race-time-unknown': [
    [NONE, "Plan Says Run can't predict a time for this race distance. Enter another distance."],
  ],
  'goal-pace': [
    [
      { fastSPerKm: 150, slowSPerKm: 900 },
      'Enter a goal time that gives a pace from 2:30 to 15:00 per km.',
      'Enter a goal time that gives a pace from 4:02 to 24:08 per mile.',
    ],
  ],
  'name-too-long': [[{ maxChars: 500 }, 'The race name can have up to 500 characters.']],
  'notes-too-long': [[{ maxChars: 500 }, 'Your injury notes can have up to 500 characters.']],
  'weekly-volume-max': [
    [
      { maxKm: 300 },
      'Enter a weekly distance of up to 300 km.',
      'Enter a weekly distance of up to 186 mi.',
    ],
  ],
  'longest-run-max': [
    [{ maxKm: 100 }, 'Enter a longest run of up to 100 km.', 'Enter a longest run of up to 62 mi.'],
  ],
  'runs-exceed-days': [
    [NONE, 'You have more runs a week than days to run. Add a day or run less often.'],
  ],
  'race-min-runs': [[{ min: 2 }, 'A race plan needs at least 2 runs a week.']],
  'long-run-day': [[NONE, 'Your long run has to be on one of the days you can run.']],
  'strength-exceeds-days': [
    [
      NONE,
      'You have more strength sessions a week than days to lift. Add a day or lift less often.',
    ],
  ],
  'no-layout': [
    [
      { runs: 4 },
      "4 runs a week don't fit on the days you can run. Pick other days or run less often.",
    ],
    [
      { runs: 1 },
      "1 run a week doesn't fit on the days you can run. Pick other days or run less often.",
    ],
  ],

  'result-distance': [
    [
      { maxM: 100_000 },
      'Enter a result distance of up to 100 km.',
      'Enter a result distance of up to 62 mi.',
    ],
  ],
  'result-time': [[{ maxS: 172_800 }, 'Enter a result time of up to 48 hours.']],
  'result-unrealistic': [
    [NONE, "Plan Says Run can't work out paces from this distance and time. Check them both."],
  ],
  'result-after-race': [[NONE, "The result can't be from after your race day."]],
  'result-is-goal-race': [
    [NONE, "This is the result of your goal race. Add it on the race's own page."],
  ],
  'no-paces': [[NONE, 'A run/walk plan has no paces to update.']],
  'no-week-left': [
    [{ after: 'today' }, 'Your plan has no full week left to change.'],
    [
      { after: 'result' },
      "Your plan has no week left after this result, so there's nothing to update.",
    ],
  ],

  'session-not-in-plan': [[NONE, 'This session is no longer in your plan.']],
  'session-past': [[NONE, 'This session is in the past.']],
  'move-after-plan': [
    [{ until: '2026-11-22' }, 'This plan ends on 22 Nov. Pick a day up to then.'],
  ],
  'move-race': [[NONE, "A race can't be moved."]],
  'move-tune-up': [[NONE, "A tune-up race can't be moved."]],
  'move-activity': [[NONE, "A planned activity can't be moved. Remove it and add it again."]],
  'move-logged': [[NONE, "A logged session can't be moved."]],
  'start-time-logged': [[NONE, "The start time of a logged session can't be changed."]],
  'move-same-day': [[NONE, 'This session is already on that day. Pick another day.']],
  'move-other-week': [
    [NONE, 'A session can only move to its own week, the week before or the week after.'],
  ],
  'move-race-week': [[NONE, 'Your race is early that week, so no other session fits in.']],
  'move-past-race': [[NONE, 'Pick a day before your race.']],
  'move-on-tune-up': [[NONE, 'That day has a tune-up race. Pick another day.']],
  'move-on-logged': [[NONE, 'That day has a logged session. Pick another day.']],

  'only-run': [
    [{ action: 'shorten' }, 'Only a run can be shortened.'],
    [{ action: 'ease' }, 'Only a run can be eased.'],
  ],
  'time-trial': [[{ action: 'shorten' }, "A time trial can't be shortened."]],
  'session-logged': [[{ action: 'ease' }, "A logged session can't be eased."]],
  'cannot-shorten': [[NONE, "This session can't be shortened."]],
  'shorten-not-positive': [[NONE, 'Enter a number above 0.']],
  'shorten-no-distance': [[NONE, 'This session has no distance to shorten.']],
  'shorten-not-shorter': [[NONE, 'Enter less than the session has now.']],
  'shorten-min-time': [[{ minutes: 15 }, 'Enter at least 15 minutes.']],
  'shorten-min-distance': [[{ metres: 3401 }, 'Enter at least 3.5 km.', 'Enter at least 2.2 mi.']],
  'shorten-min-run-walk': [[NONE, "This run/walk can't get that short. Enter a longer time."]],

  'trip-end-before-start': [[NONE, 'A trip must end on or after its start.']],
  'trip-too-long': [[{ days: 28 }, 'A trip can be up to 28 days. For longer, start a new plan.']],
  'trip-on-race': [[NONE, "Your trip can't include race day."]],
  'trip-on-tune-up': [[NONE, "Your trip can't include race day."]],
  'ease-days': [[{ min: 3, max: 14 }, 'Choose from 3 to 14 days.']],
  'ease-back-kind': [[NONE, 'Only a race plan or a base plan can ease back in.']],
  'ease-back-too-soon': [[{ days: 7 }, 'You can ease back in after at least 7 days off.']],
  'no-suggestion': [[NONE, 'This suggestion is no longer available.']],

  'heat-range': [
    [
      { minC: 16, maxC: 50 },
      'Enter a temperature from 16 °C to 50 °C.',
      'Enter a temperature from 60 °F to 122 °F.',
    ],
  ],
  'no-hot-day': [[NONE, "That day isn't marked as hot."]],
  'second-hot-day': [[{ date: '2026-12-21' }, 'The plan already has a hot day on 21 Dec.']],
  'stay-too-long': [[{ days: 28 }, 'A stay can be up to 28 days.']],
  'altitude-range': [
    [
      { minM: 1001, maxM: 5000 },
      'Enter an elevation from 1,001 to 5,000 m.',
      'Enter an elevation from 3,283 to 16,405 ft.',
    ],
  ],
  'altitude-overlap': [[NONE, 'This stay overlaps another altitude stay.']],

  'not-monday': [[NONE, 'Pick a Monday inside your plan, from today on.']],
  'start-before-log': [[NONE, 'Pick a Monday inside your plan, from today on.']],
  'changes-nothing': [[NONE, 'Change at least one thing.']],
  'no-effect': [[NONE, "This change doesn't affect the weeks left in your plan."]],
  'days-moved-runs': [
    [
      NONE,
      'You moved more runs out of that week than it would have. Move one back first, or start the change a week later.',
    ],
  ],
  'repeated-week': [
    [{ what: 'days' }, "Your plan has a repeated week, so its days can't be changed."],
    [{ what: 'style' }, "Your plan has a repeated week, so its style can't be changed."],
    [{ what: 'unit' }, "Your plan has a repeated week, so its units can't be changed."],
  ],

  'no-goal-race': [
    [{ for: 'goalTime' }, 'Only a plan with a goal race can have a goal time.'],
    [{ for: 'tuneUp' }, 'Only a plan with a goal race can have a tune-up race.'],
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
  'activity-after-plan': [[NONE, 'That date is after the end of your plan. Pick an earlier date.']],
  'only-activity': [[NONE, 'Only a planned activity can be removed.']],

  'birth-date': [[NONE, 'Check the birth date.']],
  'max-hr-range': [[{ min: 100, max: 230 }, 'Max heart rate has to be between 100 and 230.']],
  'rest-hr-range': [[{ min: 30, max: 100 }, 'Resting heart rate has to be between 30 and 100.']],
  'zone-limit-range': [[{ min: 60, max: 230 }, 'Use a number between 60 and 230.']],
  'zones-order': [[NONE, 'Each zone has to end above the one before.']],
  'zones-above-max': [[NONE, 'Zone 4 has to end below your max heart rate.']],

  'link-no-run': [[NONE, 'This run is no longer here.']],
  'link-run-taken': [[NONE, 'This run is already linked to a session.']],
  'link-run-copy': [[NONE, 'This is a copy of a run that is already linked to a session.']],
  'link-not-a-run': [[NONE, 'This session is no longer a run in your plan.']],
  'link-session-taken': [[NONE, 'This session is skipped or already has a recorded run.']],
  'link-session-waiting': [[NONE, 'This session is waiting for its treadmill speeds.']],
  'link-other-week': [
    [
      NONE,
      'A run can only be linked to a session of the same week, the week before or the week after.',
    ],
  ],
  'link-speeds-missing': [[NONE, 'Add your treadmill speeds to link this run.']],
  'link-speeds-not-asked': [[NONE, "This session doesn't need treadmill speeds."]],
  'run-not-linked': [[NONE, "This run isn't linked to a session of your plan."]],

  'log-session-gone': [[NONE, 'This session is no longer in your plan.']],
  'log-other-date': [[NONE, 'A run is logged on the date of its session.']],
  'log-after-today': [[NONE, 'This run is still to come. You can log it from its day on.']],
  'skip-reason-missing': [[NONE, 'Pick a reason for skipping.']],
  'effort-missing': [[NONE, 'Add your effort for this run.']],
  'effort-range': [[{ min: 1, max: 10 }, 'Choose an effort from 1 to 10.']],
  'rep-speeds-missing': [[NONE, 'Add the speed of each rep.']],
  'rep-speeds-not-asked': [[NONE, "This run doesn't need rep speeds."]],
  'rep-speeds-too-many': [[{ count: 3 }, 'Add 3 speeds, one for each rep.']],
  'rep-speeds-count': [[{ count: 3 }, 'Add 3 speeds, one for each rep.']],
  'rep-speed-range': [
    [
      { minKph: 3, maxKph: 25 },
      'Enter rep speeds from 3 to 25 km/h.',
      'Enter rep speeds from 1.9 to 15.5 mph.',
    ],
  ],
  'rep-speed-step': [
    [{ step: 0.1, unit: 'km' }, 'Rep speeds go in steps of 0.1 km/h.'],
    [{ step: 0.1, unit: 'mi' }, 'Rep speeds go in steps of 0.1 mph.'],
  ],

  'lined-start': [[NONE, 'Pick a start date after today.']],
  'next-moved-session': [
    [NONE, 'You moved a session out of the weeks your next plan replaces. Move it back first.'],
  ],
  'undo-loses-run': [[NONE, "This change can't be undone without losing a run you've done."]],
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
