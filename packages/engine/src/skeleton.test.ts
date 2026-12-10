import { InvalidRequestError } from './errors.js';
import { layoutWeek, qualityCount, type DayRole } from './skeleton.js';
import { WEEKDAYS } from './dates.js';
import type { Weekday } from './types.js';

const benchDays: Weekday[] = ['mon', 'tue', 'thu', 'sat'];

function hardIndices(roles: Record<Weekday, DayRole | 'race'>): number[] {
  return WEEKDAYS.flatMap((d, i) => (['long', 'quality', 'race'].includes(roles[d]) ? [i] : []));
}

describe('layoutWeek', () => {
  it('spreads the runs over non-consecutive days when asked and the days allow it', () => {
    const input = { availableDays: benchDays, runs: 3, longRunDay: 'mon' as const, quality: 0 };
    const runDays = (spread: boolean) =>
      WEEKDAYS.filter((d) => layoutWeek({ ...input, spread }).roles[d] !== 'rest');
    expect(runDays(false)).toEqual(['mon', 'tue', 'thu']);
    expect(runDays(true)).toEqual(['mon', 'thu', 'sat']);
  });

  it('leaves the long-run day free in a week without a long run', () => {
    const { roles } = layoutWeek({
      availableDays: ['mon', 'wed', 'fri', 'sun'],
      runs: 1,
      longRunDay: 'sun',
      quality: 0,
      longRun: false,
      fixed: { fri: 'easy', sat: 'rest', sun: 'rest' },
    });
    expect(Object.values(roles).filter((r) => r !== 'rest')).toEqual(['easy']);
  });

  it('keeps Monday easy after a hard Sunday the week before', () => {
    const input = {
      availableDays: ['mon', 'tue', 'thu', 'sat', 'sun'] as const,
      runs: 3,
      longRunDay: 'sun' as const,
      quality: 1,
      fixed: { thu: 'race', tue: 'rest', wed: 'rest' } as const,
    };
    expect(layoutWeek(input).roles.mon).toBe('quality');
    expect(layoutWeek({ ...input, previousSunday: 'long' }).roles.mon).toBe('easy');
  });

  it('places two quality days on thu and sat for the benchmark week', () => {
    const { roles, reasons } = layoutWeek({
      availableDays: benchDays,
      runs: 4,
      longRunDay: 'mon',
      quality: 2,
    });
    expect(roles).toEqual({
      mon: 'long',
      tue: 'easy',
      wed: 'rest',
      thu: 'quality',
      fri: 'rest',
      sat: 'quality',
      sun: 'rest',
    });
    expect(reasons).toEqual([]);
  });

  it('places a single quality day on thu for the benchmark week', () => {
    const { roles } = layoutWeek({
      availableDays: benchDays,
      runs: 4,
      longRunDay: 'mon',
      quality: 1,
    });
    expect(roles.thu).toBe('quality');
    expect(WEEKDAYS.filter((d) => roles[d] === 'quality')).toEqual(['thu']);
  });

  it('makes the day beside the quality day easy when only three days are available', () => {
    const { roles } = layoutWeek({
      availableDays: ['tue', 'wed', 'sun'],
      runs: 3,
      longRunDay: 'sun',
      quality: 1,
    });
    expect(roles.wed).toBe('quality');
    expect(roles.tue).toBe('easy');
    expect(roles.sun).toBe('long');
  });

  it('never puts two hard days on consecutive days in a six-run week', () => {
    const { roles } = layoutWeek({
      availableDays: [...WEEKDAYS],
      runs: 6,
      longRunDay: 'sat',
      quality: 2,
    });
    const hard = hardIndices(roles);
    expect(hard).toHaveLength(3);
    for (const h of hard) {
      expect(hard).not.toContain((h + 1) % 7);
    }
    expect(roles.sun).not.toBe('quality');
    expect(WEEKDAYS.filter((d) => roles[d] === 'rest')).toHaveLength(1);
  });

  it('wraps adjacency from sunday to monday', () => {
    const { roles } = layoutWeek({
      availableDays: ['mon', 'wed', 'fri', 'sun'],
      runs: 4,
      longRunDay: 'sun',
      quality: 1,
    });
    expect(roles.mon).not.toBe('quality');
  });

  it('keeps quality off the day before the long run', () => {
    const { roles } = layoutWeek({
      availableDays: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'],
      runs: 3,
      longRunDay: 'wed',
      quality: 1,
    });
    expect(roles.tue).not.toBe('quality');
  });

  it('puts the race on a fixed day even when it is not an available day', () => {
    const { roles } = layoutWeek({
      availableDays: ['mon', 'wed', 'fri'],
      runs: 3,
      longRunDay: 'fri',
      quality: 1,
      fixed: { sun: 'race' },
    });
    expect(roles.sun).toBe('race');
    expect(Object.values(roles).filter((r) => r === 'race')).toHaveLength(1);
  });

  it('drops the long run in a race week and counts the race as a run', () => {
    const { roles } = layoutWeek({
      availableDays: ['mon', 'wed', 'fri'],
      runs: 3,
      longRunDay: 'fri',
      quality: 0,
      fixed: { sun: 'race' },
    });
    expect(Object.values(roles)).not.toContain('long');
    const runs = Object.values(roles).filter((r) => r !== 'rest');
    expect(runs).toHaveLength(3);
  });

  it('keeps race-week hard days away from the race day', () => {
    const { roles } = layoutWeek({
      availableDays: ['mon', 'tue', 'wed', 'thu', 'fri'],
      runs: 4,
      longRunDay: 'fri',
      quality: 1,
      fixed: { sun: 'race' },
    });
    expect(roles.sat).toBe('rest');
    expect(roles.mon).not.toBe('quality');
    expect(roles.sat).not.toBe('quality');
  });

  it('never runs on a fixed rest day', () => {
    const { roles } = layoutWeek({
      availableDays: benchDays,
      runs: 3,
      longRunDay: 'mon',
      quality: 1,
      fixed: { tue: 'rest' },
    });
    expect(roles.tue).toBe('rest');
    expect(WEEKDAYS.filter((d) => roles[d] !== 'rest')).toHaveLength(3);
  });

  it('forces a fixed role onto its day and counts it as a run', () => {
    const { roles } = layoutWeek({
      availableDays: benchDays,
      runs: 3,
      longRunDay: 'mon',
      quality: 1,
      fixed: { sat: 'easy' },
    });
    expect(roles.sat).toBe('easy');
    expect(WEEKDAYS.filter((d) => roles[d] !== 'rest')).toHaveLength(3);
  });

  it('falls back to the earliest weekdays when nothing else separates the layouts', () => {
    const { roles } = layoutWeek({
      availableDays: ['mon', 'tue', 'thu', 'sat'],
      runs: 3,
      longRunDay: 'thu',
      quality: 0,
    });
    expect(roles.fri).toBe('rest');
    expect(roles).toEqual({
      mon: 'easy',
      tue: 'easy',
      wed: 'rest',
      thu: 'long',
      fri: 'rest',
      sat: 'rest',
      sun: 'rest',
    });
  });

  it('reduces quality and reports it when the requested count has no legal layout', () => {
    const { roles, reasons } = layoutWeek({
      availableDays: ['sat', 'sun'],
      runs: 2,
      longRunDay: 'sun',
      quality: 1,
    });
    expect(WEEKDAYS.filter((d) => roles[d] === 'quality')).toEqual([]);
    expect(reasons).toEqual([{ code: 'QUALITY_REDUCED', params: { from: 1, to: 0 } }]);
  });

  it('reduces quality by more than one step when needed', () => {
    const { reasons } = layoutWeek({
      availableDays: ['sat', 'sun'],
      runs: 2,
      longRunDay: 'sun',
      quality: 3,
    });
    expect(reasons).toEqual([{ code: 'QUALITY_REDUCED', params: { from: 3, to: 0 } }]);
  });

  it('throws when fixed puts a long run on another day than longRunDay', () => {
    expect(() =>
      layoutWeek({
        availableDays: benchDays,
        runs: 3,
        longRunDay: 'mon',
        quality: 0,
        fixed: { thu: 'long' },
      }),
    ).toThrow(InvalidRequestError);
  });

  it('throws when fixed gives longRunDay a non-long role', () => {
    expect(() =>
      layoutWeek({
        availableDays: benchDays,
        runs: 3,
        longRunDay: 'mon',
        quality: 0,
        fixed: { mon: 'rest' },
      }),
    ).toThrow(InvalidRequestError);
  });

  it('throws when fixed run days exceed runs', () => {
    expect(() =>
      layoutWeek({
        availableDays: benchDays,
        runs: 1,
        longRunDay: 'mon',
        quality: 0,
        fixed: { tue: 'easy', thu: 'easy' },
      }),
    ).toThrow(/exceed/);
  });

  it('throws when no layout exists even without quality', () => {
    expect(() =>
      layoutWeek({
        availableDays: ['mon', 'tue'],
        runs: 3,
        longRunDay: 'mon',
        quality: 0,
      }),
    ).toThrow(InvalidRequestError);
  });
});

describe('qualityCount', () => {
  const base = {
    difficulty: 'challenging',
    level: 4,
    runsPerWeek: 4,
    phase: 'build',
    isCutback: false,
    weekNumber: 1,
    maxQuality: 2,
  } as const;

  it('follows the benchmark sequence 2,1,2,1,2,1,2,1,1 for weeks 1-9', () => {
    const seq = Array.from({ length: 9 }, (_, i) => {
      const weekNumber = i + 1;
      return qualityCount({
        ...base,
        weekNumber,
        isCutback: weekNumber === 4,
        phase: weekNumber === 9 ? 'taper' : weekNumber > 6 ? 'peak' : 'build',
      });
    });
    expect(seq).toEqual([2, 1, 2, 1, 2, 1, 2, 1, 1]);
  });

  it('gives balanced runners below level 4 one quality day', () => {
    expect(qualityCount({ ...base, difficulty: 'balanced', level: 3 })).toBe(1);
  });

  it('gives balanced runners at level 4 or above the challenging pattern', () => {
    expect(qualityCount({ ...base, difficulty: 'balanced', level: 4, weekNumber: 1 })).toBe(2);
    expect(qualityCount({ ...base, difficulty: 'balanced', level: 5, weekNumber: 2 })).toBe(1);
  });

  it('gives comfortable runners one quality day', () => {
    expect(qualityCount({ ...base, difficulty: 'comfortable' })).toBe(1);
  });

  it('caps at maxQuality', () => {
    expect(qualityCount({ ...base, maxQuality: 1 })).toBe(1);
  });

  it('caps at one with three runs a week or fewer', () => {
    expect(qualityCount({ ...base, runsPerWeek: 3 })).toBe(1);
  });

  it('gives cutback weeks one quality day', () => {
    expect(qualityCount({ ...base, isCutback: true })).toBe(1);
  });

  it.each(['base', 'runWalk', 'leadIn', 'recovery'] as const)(
    'gives %s phase zero quality days',
    (phase) => {
      expect(qualityCount({ ...base, phase })).toBe(0);
    },
  );

  it('gives taper one sharpener', () => {
    expect(qualityCount({ ...base, phase: 'taper' })).toBe(1);
  });
});
