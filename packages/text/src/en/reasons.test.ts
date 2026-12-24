import {
  ACTIVITY_TYPES,
  InvalidRequestError,
  LOADED_WEEKS_BEFORE_CUTBACK,
  generatePlan,
} from '@plansays/engine';
import type { Reason, ReasonCode } from '@plansays/engine';
import { benchmarkRequest } from '../../../engine/src/fixtures/requests.js';
import { textFor } from '../text.js';

const explain = textFor('en').reason;

const SAMPLES: { [C in ReasonCode]: Extract<Reason, { code: C }> } = {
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
  QUALITY_REDUCED: {
    code: 'QUALITY_REDUCED',
    params: { from: 2, to: 1, week: 7 },
  },
  STRENGTH_DOWNGRADED: {
    code: 'STRENGTH_DOWNGRADED',
    params: {
      from: { type: 'lower', intensity: 'moderate' },
      to: { type: 'core', intensity: 'moderate' },
      week: 7,
    },
  },
  STRENGTH_DROPPED: {
    code: 'STRENGTH_DROPPED',
    params: { type: 'upper', week: 7 },
  },
  STRENGTH_PLACEMENT: {
    code: 'STRENGTH_PLACEMENT',
    params: { type: 'lower', reason: 'withHardRun' },
  },
  INJURY_GROWTH_REDUCED: { code: 'INJURY_GROWTH_REDUCED' },
  RUN_WALK_WEEK: { code: 'RUN_WALK_WEEK', params: { row: 3 } },
  VOLUME_LIMITED_BY_RUNS: {
    code: 'VOLUME_LIMITED_BY_RUNS',
    params: { runsPerWeek: 4 },
  },
  RUNS_REDUCED: { code: 'RUNS_REDUCED', params: { from: 4, to: 3, week: 7 } },
  TIME_TRIAL_SKIPPED: { code: 'TIME_TRIAL_SKIPPED', params: { week: 4 } },
  START_VOLUME_RAISED: {
    code: 'START_VOLUME_RAISED',
    params: { fromKm: 4.5, toKm: 7.5, stated: true },
  },
  QUALITY_FIT_TO_WEEK: {
    code: 'QUALITY_FIT_TO_WEEK',
    params: { from: 2, to: 1, week: 7 },
  },
  MOVED_HARD_ADJACENT: {
    code: 'MOVED_HARD_ADJACENT',
    params: { week: 2, first: '2026-12-10', second: '2026-12-11' },
  },
  MOVED_STRENGTH_AFTER_LONG: {
    code: 'MOVED_STRENGTH_AFTER_LONG',
    params: { week: 2, date: '2026-12-07' },
  },
  MOVED_STRENGTH_BEFORE_HARD: {
    code: 'MOVED_STRENGTH_BEFORE_HARD',
    params: { week: 2, date: '2026-12-11' },
  },
  MOVED_RUN_UNAVAILABLE: {
    code: 'MOVED_RUN_UNAVAILABLE',
    params: { week: 2, date: '2026-12-09' },
  },
  AWAY_EASY: { code: 'AWAY_EASY', params: { week: 3 } },
  EASING: { code: 'EASING', params: { week: 3 } },
  RETURN: { code: 'RETURN', params: { week: 4 } },
  TUNE_UP: { code: 'TUNE_UP', params: { week: 5 } },
  TUNE_UP_BEFORE: { code: 'TUNE_UP_BEFORE', params: { week: 5 } },
  TUNE_UP_AFTER: { code: 'TUNE_UP_AFTER', params: { week: 6 } },
  SHORTENED: { code: 'SHORTENED', params: { week: 6, easy: false } },
  EASED_FOR_ACTIVITY: { code: 'EASED_FOR_ACTIVITY', params: { week: 6 } },
  MOVED_FOR_ACTIVITY: {
    code: 'MOVED_FOR_ACTIVITY',
    params: { type: 'hike', date: '2026-12-12' },
  },
  SHORTENED_FOR_ACTIVITY: {
    code: 'SHORTENED_FOR_ACTIVITY',
    params: { type: 'hike', date: '2026-12-12' },
  },
  ACTIVITY_CLASH_KEPT: {
    code: 'ACTIVITY_CLASH_KEPT',
    params: { type: 'hike', date: '2026-12-12' },
  },
  ACTIVITY_NEAR_RACE: {
    code: 'ACTIVITY_NEAR_RACE',
    params: { type: 'hike', date: '2026-12-12' },
  },
  PLANNED_ACTIVITY: { code: 'PLANNED_ACTIVITY', params: { type: 'hike' } },
  STYLE_RECOMMENDED: {
    code: 'STYLE_RECOMMENDED',
    params: { basis: 'regular' },
  },
  REALIGN_LATE: { code: 'REALIGN_LATE', params: { daysOff: 14, goal: true } },
  HOT_DAY: { code: 'HOT_DAY', params: { celsius: 27, pct: 3.1, paces: true } },
  ALTITUDE: {
    code: 'ALTITUDE',
    params: { metres: 2000, pct: 6, paces: true, reps: true },
  },
};

describe('explain', () => {
  it.each(Object.values(SAMPLES))('renders $code as filled-in English', (reason) => {
    const text = explain(reason, 'km');
    expect(text.trim().length).toBeGreaterThan(0);
    expect(text).not.toMatch(/[{}]/);
    expect(text).not.toContain('undefined');
  });

  it('words the forecast span in singular and plural weeks', () => {
    const forecast = (weeks: number) => explain({ code: 'RACE_FORECAST', params: { weeks } }, 'km');
    expect(forecast(1)).toContain('over 1 week of training');
    expect(forecast(12)).toContain('over 12 weeks of training');
  });

  it('has a text for each new activity reason', () => {
    expect(explain(SAMPLES.MOVED_FOR_ACTIVITY, 'km')).toBe(
      "Moved so it doesn't stack with your hike on Saturday.",
    );
    expect(explain(SAMPLES.SHORTENED_FOR_ACTIVITY, 'km')).toBe(
      "Shorter than planned, so it doesn't stack with your hike on Saturday.",
    );
    expect(explain(SAMPLES.ACTIVITY_CLASH_KEPT, 'km')).toContain('hike on Saturday');
    expect(explain(SAMPLES.ACTIVITY_NEAR_RACE, 'km')).toContain('close to a race');
    expect(explain(SAMPLES.PLANNED_ACTIVITY, 'km')).toBe(
      "A planned hike. It doesn't count toward your running volume.",
    );
  });

  it('has the activity by the same noun as the rest of the app', () => {
    expect(explain({ code: 'PLANNED_ACTIVITY', params: { type: 'stairs' } }, 'km')).toBe(
      "A planned stair climb. It doesn't count toward your running volume.",
    );
  });

  it('counts one of something in the singular, and none in a word', () => {
    const suggested = (weeksAvailable: number) =>
      explain(
        { code: 'RUN_WALK_PLAN_SUGGESTED', params: { weeksNeeded: 8, weeksAvailable } },
        'km',
      );
    expect(suggested(2)).toContain('but only 2 fit before the race');
    expect(suggested(1)).toContain('but only 1 fits before the race');
    expect(suggested(0)).toContain('but none fit before the race');
    expect(explain({ code: 'VOLUME_LIMITED_BY_RUNS', params: { runsPerWeek: 1 } }, 'km')).toContain(
      'what 1 run a week can hold without',
    );
  });

  it('words every activity type', () => {
    for (const type of ACTIVITY_TYPES) {
      const text = explain({ code: 'PLANNED_ACTIVITY', params: { type } }, 'km');
      expect(text).not.toContain('undefined');
    }
  });

  it('words the tune-up reasons', () => {
    expect(explain(SAMPLES.TUNE_UP, 'km')).toBe('A tune-up race: a rehearsal and a fitness check.');
    expect(explain(SAMPLES.TUNE_UP_BEFORE, 'km')).toBe('Easy before your tune-up race.');
    expect(explain(SAMPLES.TUNE_UP_AFTER, 'km')).toBe('Recovering from your tune-up race.');
    expect(explain(SAMPLES.SHORTENED, 'km')).toBe('Shorter than planned, at your request.');
    expect(explain(SAMPLES.EASED_FOR_ACTIVITY, 'km')).toBe(
      'Made easy after a big activity, at your request.',
    );
    expect(explain({ code: 'SHORTENED', params: { week: 6, easy: true } }, 'km')).toBe(
      "Shorter than planned, at your request. Too short for its main set, so it's an easy run.",
    );
  });

  it('fills parameters into the text', () => {
    expect(explain(SAMPLES.RESULT_OLD, 'km')).toContain('100');
    expect(explain(SAMPLES.RUN_WALK_WEEK, 'km')).toContain('3');
    expect(explain(SAMPLES.QUALITY_REDUCED, 'km')).toMatch(/2.*1/);
  });

  it.each([
    'QUALITY_REDUCED',
    'STRENGTH_DOWNGRADED',
    'STRENGTH_DROPPED',
    'RUNS_REDUCED',
    'QUALITY_FIT_TO_WEEK',
  ] as const)('names the week of a %s warning', (code) => {
    expect(explain(SAMPLES[code], 'km')).toContain('Week 7');
  });

  it("presents a level default start volume as a default, not as the runner's", () => {
    const stated = explain(SAMPLES.START_VOLUME_RAISED, 'km');
    const fallback = explain(
      {
        code: 'START_VOLUME_RAISED',
        params: { fromKm: 8, toKm: 10, stated: false },
      },
      'km',
    );
    expect(stated).toContain('4.5 km you gave');
    expect(fallback).not.toContain('you gave');
    expect(fallback).toContain('8 km');
    expect(fallback).toMatch(/level/);
  });

  it('words a raised start volume in the given unit', () => {
    const raised: Reason = {
      code: 'START_VOLUME_RAISED',
      params: { fromKm: 16.1, toKm: 24.1, stated: true },
    };
    expect(explain(raised, 'mi')).toContain('about 15 mi a week');
    expect(explain(raised, 'mi')).toContain('the 10 mi you gave');
    expect(explain(raised, 'mi')).not.toContain('km');
    expect(explain(raised, 'km')).toContain('about 24.1 km a week');
    expect(explain(raised, 'km')).toContain('the 16.1 km you gave');
    const byLevel: Reason = {
      ...raised,
      params: { ...raised.params, stated: false },
    };
    expect(explain(byLevel, 'mi')).toContain('the 10 mi a week your level');
  });

  it('names a session by its own name, whatever unit the text is in', () => {
    const planned: Reason = {
      code: 'SESSION_PURPOSE',
      params: { nameId: 'cruise-1mi', purpose: 'threshold' },
    };
    expect(explain(planned, 'mi')).toMatch(/^Cruise miles: /);
    expect(explain(planned, 'km')).toMatch(/^Cruise miles: /);
    expect(explain(SAMPLES.SESSION_PURPOSE, 'mi')).toMatch(/^Cruise kilometres: /);
  });

  // A name can be plural
  it.each([
    ['easy', 'aerobic', 'Easy run: the aim is to build your aerobic base at an easy effort.'],
    ['long-easy', 'endurance', 'Long run: the aim is to build endurance.'],
    ['easy', 'recovery', 'Easy run: the aim is to help you recover while keeping you moving.'],
    ['easy', 'raceSpecific', 'Easy run: the aim is to practise the effort of your race.'],
    ['easy', 'test', 'Easy run: the aim is to measure your current fitness.'],
    [
      'intervals-1000',
      'vo2max',
      'Kilometre intervals: the aim is to raise your aerobic ceiling (VO2max).',
    ],
    ['reps-400', 'speed', '400 m reps: the aim is to sharpen speed and running economy.'],
    [
      'cruise-1k',
      'threshold',
      'Cruise kilometres: the aim is to lift the pace you can hold for a long time (threshold).',
    ],
  ] as const)('says what %s is for: %s', (nameId, purpose, sentence) => {
    expect(explain({ code: 'SESSION_PURPOSE', params: { nameId, purpose } }, 'km')).toBe(sentence);
  });

  it('calls an easy walk by its name, not a run/walk', () => {
    const walk: Reason = {
      code: 'SESSION_PURPOSE',
      params: { nameId: 'easy-walk', purpose: 'aerobic' },
    };
    expect(explain(walk, 'km')).toMatch(/^Easy walk: /);
  });

  it('words the warnings for moved sessions with weekday names', () => {
    expect(explain(SAMPLES.MOVED_HARD_ADJACENT, 'km')).toBe(
      'Hard sessions on Thursday and Friday are now back to back.',
    );
    expect(explain(SAMPLES.MOVED_STRENGTH_AFTER_LONG, 'km')).toBe(
      'Leg day on Monday is now the day after your long run.',
    );
    expect(explain(SAMPLES.MOVED_STRENGTH_BEFORE_HARD, 'km')).toBe(
      'Leg day on Friday is now the day before a hard session.',
    );
    expect(explain(SAMPLES.MOVED_RUN_UNAVAILABLE, 'km')).toBe(
      "Wednesday is a day you said you can't run.",
    );
  });

  it('words the reasons for adjusted weeks', () => {
    expect(explain(SAMPLES.AWAY_EASY, 'km')).toBe("Easy running while you're away.");
    expect(explain(SAMPLES.EASING, 'km')).toBe(
      "Easier while you're not feeling 100%. Run by feel; no pace targets.",
    );
    expect(explain(SAMPLES.RETURN, 'km')).toBe('Building back after time off.');
  });

  it('words the late return warning by how long the runner was off', () => {
    expect(explain(SAMPLES.REALIGN_LATE, 'km')).toBe(
      'This leaves little time before race day. Consider a slower goal time.',
    );
    expect(explain({ code: 'REALIGN_LATE', params: { daysOff: 29, goal: true } }, 'km')).toBe(
      'After this long off, the plan may need rethinking. Consider a slower goal time.',
    );
  });

  it('words the late return warning without a goal time as an expectation', () => {
    expect(explain({ code: 'REALIGN_LATE', params: { daysOff: 14, goal: false } }, 'km')).toBe(
      'This leaves little time before race day. Expect a slower race than planned.',
    );
    expect(explain({ code: 'REALIGN_LATE', params: { daysOff: 29, goal: false } }, 'km')).toBe(
      'After this long off, the plan may need rethinking. Expect a slower race than planned.',
    );
  });

  it('names both strength sessions of a downgrade in words', () => {
    expect(explain(SAMPLES.STRENGTH_DOWNGRADED, 'km')).toBe(
      'Week 7: a moderate lower-body strength session became moderate core strength to protect your hard runs.',
    );
  });

  it('throws a typed error on a downgrade of an unknown strength type', () => {
    const odd = {
      code: 'STRENGTH_DOWNGRADED',
      params: {
        ...SAMPLES.STRENGTH_DOWNGRADED.params,
        from: { type: 'legs', intensity: 'light' },
      },
    } as unknown as Reason;
    expect(() => explain(odd, 'km')).toThrow(InvalidRequestError);
  });

  it('throws a typed error on a dropped session of an unknown strength type', () => {
    const odd = {
      code: 'STRENGTH_DROPPED',
      params: { ...SAMPLES.STRENGTH_DROPPED.params, type: 'legs' },
    } as unknown as Reason;
    expect(() => explain(odd, 'km')).toThrow(InvalidRequestError);
  });

  it('throws a typed error on an unknown strength intensity', () => {
    const odd = {
      code: 'STRENGTH_DOWNGRADED',
      params: {
        ...SAMPLES.STRENGTH_DOWNGRADED.params,
        from: { type: 'lower', intensity: 'brutal' },
      },
    } as unknown as Reason;
    expect(() => explain(odd, 'km')).toThrow(InvalidRequestError);
  });

  it.each(['runWalk', 'recovery', 'newer', 'injury', 'regular', 'experienced'] as const)(
    'gives a sentence for the %s style basis',
    (basis) => {
      const text = explain({ code: 'STYLE_RECOMMENDED', params: { basis } }, 'km');
      expect(text.trim().length).toBeGreaterThan(0);
      expect(text).not.toContain('undefined');
    },
  );

  it('counts the loaded weeks before a cutback from the table', () => {
    expect(explain(SAMPLES.CUTBACK_WEEK, 'km')).toContain(
      `${LOADED_WEEKS_BEFORE_CUTBACK} loaded weeks`,
    );
  });

  it('throws a typed error on an unknown reason code', () => {
    const unknown = { code: 'NOT_A_CODE' } as unknown as Reason;
    expect(() => explain(unknown, 'km')).toThrow(InvalidRequestError);
  });

  it('throws a typed error on an unknown strength type or placement', () => {
    const odd = [
      { code: 'STRENGTH_PLACEMENT', params: { type: 'legs', reason: 'restDay' } },
      { code: 'STRENGTH_PLACEMENT', params: { type: 'lower', reason: 'someday' } },
    ] as unknown as Reason[];
    for (const reason of odd) expect(() => explain(reason, 'km')).toThrow(InvalidRequestError);
  });

  it('names every placement reason and strength type in words', () => {
    for (const reason of ['withHardRun', 'qualityDay', 'restDay', 'easyDay'] as const) {
      for (const type of ['lower', 'upper', 'full', 'core'] as const) {
        const text = explain({ code: 'STRENGTH_PLACEMENT', params: { type, reason } }, 'km');
        expect(text).not.toMatch(/withHardRun|qualityDay|restDay|easyDay/);
      }
    }
  });
});

describe('heat and altitude', () => {
  const hot = (celsius: number, pct: number, paces: boolean): Reason => ({
    code: 'HOT_DAY',
    params: { celsius, pct, paces },
  });
  const high = (metres: number, pct: number, paces: boolean, reps = true): Reason => ({
    code: 'ALTITUDE',
    params: { metres, pct, paces, reps },
  });

  it('explains heat and altitude in km', () => {
    expect(explain(hot(30, 4, true), 'km')).toBe('Paces eased by 4% for 30 °C heat.');
    expect(explain(hot(33, 4.8, false), 'km')).toBe(
      'Too hot for pace targets at 33 °C: run by effort and heart rate.',
    );
    expect(explain(high(2000, 6, true), 'km')).toBe(
      'Paces eased by 6% for 2,000 m altitude. Short fast reps keep their speed.',
    );
    expect(explain(high(2800, 10.8, false), 'km')).toBe(
      'At 2,800 m pace targets stop being useful: run by effort and heart rate.',
    );
  });

  it('leaves out the rep sentence when no rep kept its speed', () => {
    expect(explain(high(2000, 6, true, false), 'km')).toBe(
      'Paces eased by 6% for 2,000 m altitude.',
    );
  });

  it('explains heat and altitude in miles', () => {
    expect(explain(hot(30, 4, true), 'mi')).toBe('Paces eased by 4% for 86 °F heat.');
    expect(explain(high(2000, 6, true), 'mi')).toBe(
      'Paces eased by 6% for 6,562 ft altitude. Short fast reps keep their speed.',
    );
  });
});

describe('the reasons of a generated plan', () => {
  const bench = benchmarkRequest();
  const reasonsOf = (startDate: string): Reason[] => {
    const plan = generatePlan({ ...bench, startDate });
    return [...plan.warnings, ...plan.weeks.flatMap((w) => w.sessions.flatMap((s) => s.why))];
  };

  it('explains every reason it emits', () => {
    for (const r of reasonsOf('2026-11-25')) expect(explain(r, 'km').length).toBeGreaterThan(0);
  });

  it('explains the forecast on the race session', () => {
    const reason = reasonsOf(bench.startDate).find((r) => r.code === 'RACE_FORECAST');
    if (reason?.code !== 'RACE_FORECAST') throw new Error('No forecast reason');
    expect(explain(reason, 'km')).toContain(`${reason.params.weeks} weeks`);
  });
});
