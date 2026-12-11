import type { DayRole } from './skeleton.js';
import { placeStrength } from './strength.js';
import type { PhaseName, StrengthPrefs, Weekday } from './types.js';

type Roles = Record<Weekday, DayRole | 'race'>;

const benchmark: Roles = {
  mon: 'long',
  tue: 'easy',
  wed: 'easy',
  thu: 'quality',
  fri: 'rest',
  sat: 'quality',
  sun: 'rest',
};

function run(over: {
  roles?: Roles;
  prefs?: Partial<StrengthPrefs>;
  phase?: PhaseName;
  isCutback?: boolean;
  isRaceWeek?: boolean;
  nextWeekFirstHard?: Weekday | undefined;
  prevWeekLastRole?: DayRole | 'race';
}) {
  return placeStrength({
    roles: over.roles ?? benchmark,
    prefs: {
      enabled: true,
      sessionsPerWeek: 2,
      availableDays: ['wed', 'thu'],
      legDay: 'withHardRuns',
      focus: 'overall',
      minutes: 45,
      equipment: 'gym',
      ...over.prefs,
    },
    phase: over.phase ?? 'build',
    isCutback: over.isCutback ?? false,
    isRaceWeek: over.isRaceWeek ?? false,
    weekStart: '2026-12-07',
    nextWeekFirstHard: over.nextWeekFirstHard,
    prevWeekLastRole: over.prevWeekLastRole,
  });
}

describe('placeStrength', () => {
  it('places lower work on an easy or rest day that keeps the gap when a week has no quality day', () => {
    const base: Roles = {
      mon: 'long',
      tue: 'easy',
      wed: 'rest',
      thu: 'easy',
      fri: 'rest',
      sat: 'easy',
      sun: 'rest',
    };
    const { sessions, reasons } = run({ roles: base, phase: 'base', nextWeekFirstHard: 'mon' });
    expect(sessions.map((s) => [s.date, s.type, s.intensity])).toEqual([
      ['2026-12-09', 'lower', 'heavy'],
      ['2026-12-10', 'upper', 'heavy'],
    ]);
    expect(sessions[0]?.why).toEqual([
      { code: 'STRENGTH_PLACEMENT', params: { type: 'lower', reason: 'restDay' } },
    ]);
    expect(reasons).toEqual([]);
  });

  it('puts moderate lower work on the quality day and upper on the easy day in build', () => {
    const { sessions, reasons } = run({});
    expect(sessions.map((s) => [s.date, s.type, s.intensity])).toEqual([
      ['2026-12-09', 'upper', 'moderate'],
      ['2026-12-10', 'lower', 'moderate'],
    ]);
    expect(reasons).toEqual([]);
  });

  it('builds ids, length, slot and placement reason from the tables', () => {
    const { sessions } = run({});
    const lower = sessions[1];
    expect(lower?.id).toBe('2026-12-10-strength-1');
    expect([lower?.type, lower?.intensity, lower?.minutes, lower?.slot]).toEqual([
      'lower',
      'moderate',
      45,
      'A',
    ]);
    expect(lower?.why).toEqual([
      { code: 'STRENGTH_PLACEMENT', params: { type: 'lower', reason: 'withHardRun' } },
    ]);
  });

  it('downgrades lower to core when the quality day is followed by another hard day', () => {
    const roles: Roles = { ...benchmark, fri: 'quality', sat: 'easy' };
    const { sessions, reasons } = run({ roles });
    expect(sessions.map((s) => [s.date, s.type])).toEqual([
      ['2026-12-09', 'upper'],
      ['2026-12-10', 'core'],
    ]);
    expect(reasons).toEqual([
      {
        code: 'STRENGTH_DOWNGRADED',
        params: {
          from: { type: 'lower', intensity: 'moderate' },
          to: { type: 'core', intensity: 'moderate' },
        },
      },
    ]);
  });

  it('uses heavy in base, light in peak and one step lighter in a cutback', () => {
    expect(run({ phase: 'base' }).sessions.map((s) => s.intensity)).toEqual(['heavy', 'heavy']);
    expect(run({ phase: 'peak' }).sessions.map((s) => s.intensity)).toEqual(['light', 'light']);
    expect(run({ phase: 'base', isCutback: true }).sessions[0]?.intensity).toBe('moderate');
    expect(run({ phase: 'build', isCutback: true }).sessions[0]?.intensity).toBe('light');
    expect(run({ phase: 'taper', isCutback: true }).sessions[0]?.intensity).toBe('light');
  });

  it('plans no lower or full work in race week', () => {
    const roles: Roles = { ...benchmark, mon: 'easy', thu: 'easy', sat: 'race' };
    const { sessions } = run({ roles, isRaceWeek: true, phase: 'taper' });
    expect(sessions.map((s) => s.type).sort()).toEqual(['core', 'upper']);
    expect(sessions.every((s) => s.intensity === 'light')).toBe(true);
  });

  it('leaves the day after the race free of strength', () => {
    const roles: Roles = { ...benchmark, mon: 'easy', thu: 'race', fri: 'rest', sat: 'rest' };
    const { sessions } = run({
      roles,
      isRaceWeek: true,
      phase: 'taper',
      prefs: { sessionsPerWeek: 2, availableDays: ['fri', 'sat'] },
    });
    expect(sessions.map((s) => s.date)).toEqual(['2026-12-12']);
  });

  it('keeps recovery and run/walk phases to light core and upper work', () => {
    for (const phase of ['recovery', 'runWalk'] as const) {
      const { sessions } = run({ phase });
      expect(sessions.map((s) => s.type).sort()).toEqual(['core', 'upper']);
      expect(sessions.every((s) => s.intensity === 'light')).toBe(true);
    }
  });

  it('keeps lower work off the day after the long run in separate mode', () => {
    const roles: Roles = { ...benchmark, wed: 'rest', thu: 'easy' };
    const { sessions } = run({
      roles,
      prefs: { sessionsPerWeek: 2, availableDays: ['tue', 'wed'], legDay: 'separate' },
    });
    expect(sessions.find((s) => s.type === 'lower')?.date).toBe('2026-12-09');
  });

  it('downgrades lower to core when the only strength day follows the long run', () => {
    const { sessions } = run({
      prefs: { sessionsPerWeek: 1, availableDays: ['tue'], legDay: 'separate' },
    });
    expect(sessions.map((s) => [s.date, s.type])).toEqual([['2026-12-08', 'core']]);
  });

  it('applies the gap rule across Sunday into next week', () => {
    const roles: Roles = { ...benchmark, mon: 'easy', sun: 'rest' };
    const prefs = { sessionsPerWeek: 1, availableDays: ['sun'], legDay: 'separate' } as const;
    expect(run({ roles, prefs }).sessions[0]?.type).toBe('full');
    const crossing = run({ roles, prefs, nextWeekFirstHard: 'mon' });
    expect(crossing.sessions[0]?.type).toBe('core');
    expect(crossing.reasons[0]?.code).toBe('STRENGTH_DOWNGRADED');
  });

  it('allows light lower work the day before a quality run', () => {
    const roles: Roles = { ...benchmark, mon: 'easy', fri: 'easy' };
    const { sessions, reasons } = run({
      roles,
      phase: 'peak',
      prefs: { sessionsPerWeek: 1, availableDays: ['fri'], legDay: 'separate' },
    });
    expect(sessions.map((s) => [s.type, s.intensity])).toEqual([['full', 'light']]);
    expect(reasons).toEqual([]);
  });

  it('prefers the quality day with the largest gap to the next hard day, earliest on ties', () => {
    const roles: Roles = { ...benchmark, mon: 'quality', tue: 'easy', thu: 'quality', sat: 'long' };
    const { sessions } = run({
      roles,
      prefs: { sessionsPerWeek: 1, availableDays: ['mon', 'thu'] },
    });
    expect(sessions.map((s) => [s.date, s.type])).toEqual([['2026-12-07', 'full']]);
  });

  it('adds a core session at three sessions per week', () => {
    const { sessions } = run({
      prefs: { sessionsPerWeek: 3, availableDays: ['tue', 'wed', 'thu', 'fri'] },
    });
    expect(sessions.map((s) => s.type).sort()).toEqual(['core', 'lower', 'upper']);
  });

  it('adds a second upper session at four sessions per week', () => {
    const { sessions } = run({
      prefs: { sessionsPerWeek: 4, availableDays: ['tue', 'wed', 'thu', 'fri'] },
    });
    expect(sessions.map((s) => s.type).sort()).toEqual(['core', 'lower', 'upper', 'upper']);
  });

  it('plans one session a day, only on available days, sorted by date', () => {
    const { sessions } = run({
      prefs: { sessionsPerWeek: 4, availableDays: ['fri', 'thu', 'wed', 'tue'] },
    });
    const dates = sessions.map((s) => s.date);
    expect(new Set(dates).size).toBe(dates.length);
    expect(dates).toEqual([...dates].sort());
  });

  it('drops a session with a reason when no strength day is left', () => {
    const { sessions, reasons } = run({
      prefs: { sessionsPerWeek: 2, availableDays: ['thu'] },
    });
    expect(sessions.map((s) => s.type)).toEqual(['lower']);
    expect(reasons).toEqual([{ code: 'STRENGTH_DROPPED', params: { type: 'upper' } }]);
  });

  it('plans nothing when strength is disabled or has zero sessions', () => {
    expect(run({ prefs: { enabled: false } })).toEqual({ sessions: [], reasons: [] });
    expect(run({ prefs: { sessionsPerWeek: 0 } })).toEqual({ sessions: [], reasons: [] });
  });

  it("keeps lower work off a Monday that follows last week's Sunday long run", () => {
    const roles: Roles = { ...benchmark, mon: 'easy' };
    const prefs = { sessionsPerWeek: 1, availableDays: ['mon'], legDay: 'separate' } as const;
    expect(run({ roles, prefs }).sessions[0]?.type).toBe('full');
    const after = run({ roles, prefs, prevWeekLastRole: 'long' });
    expect(after.sessions.map((s) => s.type)).toEqual(['core']);
    expect(after.reasons[0]?.code).toBe('STRENGTH_DOWNGRADED');
  });

  it('treats a missing next week as no upcoming hard day', () => {
    const roles: Roles = { ...benchmark, mon: 'easy', sun: 'rest' };
    const prefs = { sessionsPerWeek: 1, availableDays: ['sun'], legDay: 'separate' } as const;
    expect(run({ roles, prefs, nextWeekFirstHard: undefined }).sessions[0]?.type).toBe('full');
  });

  it('reports the core-only conversion of lower work as a downgrade', () => {
    const { reasons } = run({ phase: 'recovery' });
    expect(reasons).toEqual([
      {
        code: 'STRENGTH_DOWNGRADED',
        params: {
          from: { type: 'lower', intensity: 'light' },
          to: { type: 'core', intensity: 'light' },
        },
      },
    ]);
    const race = run({ phase: 'taper', isRaceWeek: true, isCutback: true });
    expect(race.reasons[0]).toEqual({
      code: 'STRENGTH_DOWNGRADED',
      params: {
        from: { type: 'lower', intensity: 'light' },
        to: { type: 'core', intensity: 'light' },
      },
    });
  });

  it('gives a second upper session a day before core when days are scarce', () => {
    const { sessions, reasons } = run({
      prefs: { sessionsPerWeek: 4, availableDays: ['wed', 'thu', 'fri'] },
    });
    expect(sessions.map((s) => s.type)).toEqual(['upper', 'lower', 'upper']);
    expect(reasons).toEqual([{ code: 'STRENGTH_DROPPED', params: { type: 'core' } }]);
  });

  it('drops lower work when no day is free', () => {
    const { sessions, reasons } = run({
      prefs: { sessionsPerWeek: 2, availableDays: ['mon'] },
    });
    expect(sessions).toEqual([]);
    expect(reasons).toEqual([
      { code: 'STRENGTH_DROPPED', params: { type: 'lower' } },
      { code: 'STRENGTH_DROPPED', params: { type: 'upper' } },
    ]);
  });

  it('downgrades a full session with a reason when there is no quality day to use', () => {
    const { sessions, reasons } = run({
      prefs: { sessionsPerWeek: 1, availableDays: ['tue'] },
    });
    expect(sessions.map((s) => s.type)).toEqual(['core']);
    expect(reasons).toEqual([
      {
        code: 'STRENGTH_DOWNGRADED',
        params: {
          from: { type: 'full', intensity: 'moderate' },
          to: { type: 'core', intensity: 'moderate' },
        },
      },
    ]);
  });

  it('gives running focus legs and core and no upper body', () => {
    const { sessions } = run({
      prefs: { focus: 'running', sessionsPerWeek: 2, availableDays: ['wed', 'thu'] },
    });
    expect(sessions.map((s) => s.type).sort()).toEqual(['core', 'lower']);
  });

  it('marks the second session of the same type as the B day', () => {
    const { sessions } = run({
      phase: 'base',
      prefs: { focus: 'running', sessionsPerWeek: 3, availableDays: ['tue', 'thu', 'sat'] },
    });
    const lowers = sessions.filter((s) => s.type === 'lower');
    expect(lowers.map((s) => [s.date, s.slot])).toEqual([
      ['2026-12-10', 'A'],
      ['2026-12-12', 'B'],
    ]);
  });

  it('keeps a lone remaining lower as the A day when the other is downgraded', () => {
    const roles: Roles = { ...benchmark, sat: 'easy' };
    const { sessions } = run({
      roles,
      phase: 'base',
      prefs: { focus: 'running', sessionsPerWeek: 3, availableDays: ['tue', 'thu', 'sat'] },
    });
    expect(sessions.filter((s) => s.type === 'lower').map((s) => s.slot)).toEqual(['A']);
    expect(sessions.filter((s) => s.type === 'core').map((s) => s.slot)).toEqual(['A', 'B']);
  });

  it('builds sessions for the chosen length', () => {
    const { sessions } = run({ prefs: { minutes: 75 } });
    expect(sessions.map((s) => s.minutes)).toEqual([75, 75]);
  });

  it('caps downgraded core sessions at 20 minutes', () => {
    const { sessions } = run({ isRaceWeek: true, prefs: { minutes: 75 } });
    expect(sessions.map((s) => [s.type, s.minutes]).sort()).toEqual([
      ['core', 20],
      ['upper', 75],
    ]);
  });

  it('caps every downgraded core session at 20 minutes in core-only phases', () => {
    for (const phase of ['recovery', 'runWalk'] as const) {
      const { sessions } = run({ phase, prefs: { minutes: 75 } });
      expect(sessions.map((s) => [s.type, s.minutes]).sort()).toEqual([
        ['core', 20],
        ['upper', 75],
      ]);
    }
  });

  it('caps lower work turned into core for lack of a legal day at 20 minutes', () => {
    const { sessions } = run({
      prefs: { sessionsPerWeek: 1, availableDays: ['tue'], legDay: 'separate', minutes: 75 },
    });
    expect(sessions.map((s) => [s.type, s.minutes])).toEqual([['core', 20]]);
  });

  it('caps a full session turned into core for lack of a quality day at 20 minutes', () => {
    const { sessions } = run({
      prefs: { sessionsPerWeek: 1, availableDays: ['tue'], minutes: 75 },
    });
    expect(sessions.map((s) => [s.type, s.minutes])).toEqual([['core', 20]]);
  });

  it('gives running focus one lower session at one session a week', () => {
    const { sessions } = run({
      prefs: { focus: 'running', sessionsPerWeek: 1, availableDays: ['thu'] },
    });
    expect(sessions.map((s) => s.type)).toEqual(['lower']);
  });

  it('gives running focus two lower and two core sessions at four a week, lowers A and B', () => {
    const { sessions } = run({
      phase: 'base',
      prefs: { focus: 'running', sessionsPerWeek: 4, availableDays: ['tue', 'wed', 'thu', 'sat'] },
    });
    expect(sessions.map((s) => s.type).sort()).toEqual(['core', 'core', 'lower', 'lower']);
    expect(sessions.filter((s) => s.type === 'lower').map((s) => s.slot)).toEqual(['A', 'B']);
  });
});
