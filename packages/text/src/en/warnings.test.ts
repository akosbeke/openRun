import { generatePlan, withUnit } from '@openrun/engine';
import type { PlanRequest, Reason } from '@openrun/engine';
import { RUNNERS } from '../../../engine/src/fixtures/runners.js';
import { textFor } from '../text.js';

const text = textFor('en');
const explain = text.reason;

const downgraded = (
  week: number,
  intensity: 'light' | 'moderate',
): Extract<Reason, { code: 'STRENGTH_DOWNGRADED' }> => ({
  code: 'STRENGTH_DOWNGRADED',
  params: { week, from: { type: 'lower', intensity }, to: { type: 'core', intensity: 'light' } },
});
const fit = (week: number): Extract<Reason, { code: 'QUALITY_FIT_TO_WEEK' }> => ({
  code: 'QUALITY_FIT_TO_WEEK',
  params: { week, from: 1, to: 0 },
});

// One of every code, about this week where it is about one. The type asks for a new code of the engine
const reasons = (week: number): { [C in Reason['code']]: Extract<Reason, { code: C }> } => ({
  PHASE_PURPOSE: { code: 'PHASE_PURPOSE', params: { phase: 'build' } },
  SESSION_PURPOSE: {
    code: 'SESSION_PURPOSE',
    params: { nameId: 'cruise-1k', purpose: 'threshold' },
  },
  CUTBACK_WEEK: { code: 'CUTBACK_WEEK' },
  TIME_TRIAL_RECALIBRATE: { code: 'TIME_TRIAL_RECALIBRATE' },
  TIME_TRIAL_ESTIMATED_FITNESS: { code: 'TIME_TRIAL_ESTIMATED_FITNESS' },
  TAPER_WEEK: { code: 'TAPER_WEEK' },
  RACE_DAY: { code: 'RACE_DAY' },
  RACE_FORECAST: { code: 'RACE_FORECAST', params: { weeks: 12 } },
  LEAD_IN_WEEK: { code: 'LEAD_IN_WEEK' },
  PLAN_SHORT: { code: 'PLAN_SHORT', params: { weeks: 5, recommended: 6 } },
  RESULT_OLD: { code: 'RESULT_OLD', params: { days: 100 } },
  RUN_WALK_PLAN_SUGGESTED: {
    code: 'RUN_WALK_PLAN_SUGGESTED',
    params: { weeksNeeded: 8, weeksAvailable: 2 },
  },
  QUALITY_REDUCED: { code: 'QUALITY_REDUCED', params: { week, from: 2, to: 1 } },
  STRENGTH_DOWNGRADED: downgraded(week, 'light'),
  STRENGTH_DROPPED: { code: 'STRENGTH_DROPPED', params: { week, type: 'core' } },
  STRENGTH_PLACEMENT: {
    code: 'STRENGTH_PLACEMENT',
    params: { type: 'lower', reason: 'withHardRun' },
  },
  INJURY_GROWTH_REDUCED: { code: 'INJURY_GROWTH_REDUCED' },
  RUN_WALK_WEEK: { code: 'RUN_WALK_WEEK', params: { row: 3 } },
  VOLUME_LIMITED_BY_RUNS: { code: 'VOLUME_LIMITED_BY_RUNS', params: { runsPerWeek: 4 } },
  RUNS_REDUCED: { code: 'RUNS_REDUCED', params: { week, from: 4, to: 3 } },
  TIME_TRIAL_SKIPPED: { code: 'TIME_TRIAL_SKIPPED', params: { week } },
  START_VOLUME_RAISED: {
    code: 'START_VOLUME_RAISED',
    params: { fromKm: 4.5, toKm: 7.5, stated: true },
  },
  QUALITY_FIT_TO_WEEK: fit(week),
  MOVED_HARD_ADJACENT: {
    code: 'MOVED_HARD_ADJACENT',
    params: { week, first: '2026-12-10', second: '2026-12-11' },
  },
  MOVED_STRENGTH_AFTER_LONG: {
    code: 'MOVED_STRENGTH_AFTER_LONG',
    params: { week, date: '2026-12-07' },
  },
  MOVED_STRENGTH_BEFORE_HARD: {
    code: 'MOVED_STRENGTH_BEFORE_HARD',
    params: { week, date: '2026-12-11' },
  },
  MOVED_RUN_UNAVAILABLE: { code: 'MOVED_RUN_UNAVAILABLE', params: { week, date: '2026-12-09' } },
  AWAY_EASY: { code: 'AWAY_EASY', params: { week } },
  EASING: { code: 'EASING', params: { week } },
  RETURN: { code: 'RETURN', params: { week } },
  TUNE_UP: { code: 'TUNE_UP', params: { week } },
  TUNE_UP_BEFORE: { code: 'TUNE_UP_BEFORE', params: { week } },
  TUNE_UP_AFTER: { code: 'TUNE_UP_AFTER', params: { week } },
  SHORTENED: { code: 'SHORTENED', params: { week, easy: false } },
  EASED_FOR_ACTIVITY: { code: 'EASED_FOR_ACTIVITY', params: { week } },
  MOVED_FOR_ACTIVITY: { code: 'MOVED_FOR_ACTIVITY', params: { type: 'hike', date: '2026-12-12' } },
  SHORTENED_FOR_ACTIVITY: {
    code: 'SHORTENED_FOR_ACTIVITY',
    params: { type: 'hike', date: '2026-12-12' },
  },
  ACTIVITY_CLASH_KEPT: {
    code: 'ACTIVITY_CLASH_KEPT',
    params: { type: 'hike', date: '2026-12-12' },
  },
  ACTIVITY_NEAR_RACE: { code: 'ACTIVITY_NEAR_RACE', params: { type: 'hike', date: '2026-12-12' } },
  PLANNED_ACTIVITY: { code: 'PLANNED_ACTIVITY', params: { type: 'hike' } },
  STYLE_RECOMMENDED: { code: 'STYLE_RECOMMENDED', params: { basis: 'regular' } },
  REALIGN_LATE: { code: 'REALIGN_LATE', params: { daysOff: 14, goal: true } },
  HOT_DAY: { code: 'HOT_DAY', params: { celsius: 27, pct: 3.1, paces: true } },
  ALTITUDE: { code: 'ALTITUDE', params: { metres: 2000, pct: 6, paces: true, reps: true } },
});

// What every example plan says, taken before the sentences for several weeks moved to the text package
const LINES: Record<string, readonly string[]> = {
  benchmark: [
    'Weekly volume stops growing at what 4 runs a week can hold without overlong easy runs. Adding a run day lets it grow further.',
    'Week 9: a light lower-body strength session became light core strength to protect your hard runs.',
  ],
  runWalkFirstTimer: [],
  beginner5k: [
    'Week 6 is too small for a 5K time trial, so the plan leaves it out. Your paces stay as they are.',
    'Weeks 6 and 9 are too small for 1 hard sessions, even shortened, so they have 0; the rest are easy runs.',
  ],
  half205Hilly: [
    'Weekly volume stops growing at what 3 runs a week can hold without overlong easy runs. Adding a run day lets it grow further.',
    'Week 14 is too small for 3 runs of a useful length, so it has 2.',
    'Week 14: instead of 1 hard sessions, your available days allow 0, so no two hard days fall back to back.',
    'Week 14: a light lower-body strength session became light core strength to protect your hard runs.',
  ],
  marathon315: [
    'Weekly volume stops growing at what 6 runs a week can hold without overlong easy runs. Adding a run day lets it grow further.',
    'Week 18 is too small for 5 runs of a useful length, so it has 2.',
    'Week 18: instead of 1 hard sessions, your available days allow 0, so no two hard days fall back to back.',
    'Weeks 4, 8, 12, 14 and 16–18: a light lower-body strength session became light core strength to protect your hard runs.',
    'Weeks 6 and 10: a moderate lower-body strength session became moderate core strength to protect your hard runs.',
  ],
  firstMarathonInjury: [
    'Weekly volume grows more slowly because of your injury history.',
    'Week 16 is too small for 3 runs of a useful length, so it has 2.',
    'Weeks 2, 3 and 5–16 are too small for 1 hard sessions, even shortened, so they have 0; the rest are easy runs.',
    'Weeks 4 and 16: a light lower-body strength session became light core strength to protect your hard runs.',
  ],
  baseOpenEnded: [],
  recoveryAfterMarathon: [],
};

describe('the warnings of the example plans', () => {
  it.each(
    Object.entries(RUNNERS).flatMap(([id, request]) =>
      (['km', 'mi'] as const).map((unit) => ({ id, unit, request })),
    ),
  )('$id in $unit', ({ id, unit, request }) => {
    const { warnings } = generatePlan(withUnit(request as PlanRequest, unit));
    expect(text.warnings(warnings, unit)).toEqual(LINES[id]);
  });
});

describe('warnings', () => {
  it('lists weeks of a repeating warning in one line', () => {
    const texts = text.warnings(
      [4, 8, 12, 14, 16, 17, 18].map((w) => downgraded(w, 'light')),
      'km',
    );
    expect(texts).toHaveLength(1);
    expect(texts[0]).toMatch(/^Weeks 4, 8, 12, 14 and 16–18: a light lower-body/);
  });

  it('keeps warnings that differ apart', () => {
    const texts = text.warnings(
      [downgraded(6, 'moderate'), downgraded(4, 'light'), downgraded(10, 'moderate')],
      'km',
    );
    expect(texts).toHaveLength(2);
    expect(texts[0]).toMatch(/^Weeks 6 and 10: a moderate/);
    expect(texts[1]).toMatch(/^Week 4: a light/);
  });

  it('joins two weeks in a row with and, three or more with a dash', () => {
    expect(text.warnings([downgraded(4, 'light'), downgraded(5, 'light')], 'km')[0]).toMatch(
      /^Weeks 4 and 5: /,
    );
    expect(
      text.warnings(
        [4, 5, 6].map((w) => downgraded(w, 'light')),
        'km',
      )[0],
    ).toMatch(/^Weeks 4–6: /);
    expect(
      text.warnings(
        [4, 5, 9].map((w) => downgraded(w, 'light')),
        'km',
      )[0],
    ).toMatch(/^Weeks 4, 5 and 9: /);
  });

  it('puts no comma before the last week in the US either', () => {
    const weeks = [4, 5, 9].map((w) => downgraded(w, 'light'));
    expect(textFor('en', 'US').warnings(weeks, 'mi')[0]).toMatch(/^Weeks 4, 5 and 9: /);
  });

  it('sorts weeks, counts a week once and accepts week 0', () => {
    const texts = text.warnings(
      [3, 0, 1, 3].map((w) => downgraded(w, 'light')),
      'km',
    );
    expect(texts).toHaveLength(1);
    expect(texts[0]).toMatch(/^Weeks 0, 1 and 3: /);
  });

  // A new code whose sentence names its week has to be added here and to WEEK_WARNINGS in weekWarnings.ts
  it('turns every sentence about one week into one about several', () => {
    const [second, third] = [reasons(2), reasons(3)];
    const grouped = Object.values(second)
      .filter((reason) => /^Weeks? \d/.test(explain(reason, 'km')))
      .map(({ code }) => [code, text.warnings([second[code], third[code]], 'km')]);
    expect(Object.fromEntries(grouped)).toEqual({
      QUALITY_REDUCED: [
        'Weeks 2 and 3: instead of 2 hard sessions, your available days allow 1, so no two hard days fall back to back.',
      ],
      STRENGTH_DOWNGRADED: [
        'Weeks 2 and 3: a light lower-body strength session became light core strength to protect your hard runs.',
      ],
      STRENGTH_DROPPED: [
        'Weeks 2 and 3: core strength was left out, as no day fits it without hurting a hard run.',
      ],
      RUNS_REDUCED: ['Weeks 2 and 3 are too small for 4 runs of a useful length, so they have 3.'],
      TIME_TRIAL_SKIPPED: [
        'Weeks 2 and 3 are too small for a 5K time trial, so the plan leaves it out. Your paces stay as they are.',
      ],
      QUALITY_FIT_TO_WEEK: [
        'Weeks 2 and 3 are too small for 1 hard sessions, even shortened, so they have 0; the rest are easy runs.',
      ],
    });
  });

  it('writes a single week and a warning without a week as explain does', () => {
    const plain: Reason = { code: 'INJURY_GROWTH_REDUCED' };
    expect(text.warnings([fit(2), plain], 'km')).toEqual([
      explain(fit(2), 'km'),
      explain(plain, 'km'),
    ]);
  });

  it('does not group a warning with a week whose text has no week', () => {
    const away: Reason = { code: 'AWAY_EASY', params: { week: 2 } };
    const other: Reason = { code: 'AWAY_EASY', params: { week: 3 } };
    expect(text.warnings([away, other], 'km')).toEqual([explain(away, 'km'), explain(other, 'km')]);
  });

  it('puts a group where its first warning stood', () => {
    const plain: Reason = { code: 'INJURY_GROWTH_REDUCED' };
    const texts = text.warnings([plain, fit(2), downgraded(1, 'light'), fit(3)], 'km');
    expect(texts[0]).toBe(explain(plain, 'km'));
    expect(texts[1]).toMatch(/^Weeks 2 and 3 are too small/);
    expect(texts[2]).toMatch(/^Week 1: /);
  });
});
