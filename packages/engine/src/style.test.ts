import { RUNNERS } from './fixtures/runners.js';
import { recommendStyle } from './style.js';
import type { StyleInput } from './style.js';
import type { Level, PlanRequest, Style } from './types.js';

const COMFORTABLE: Style = { volume: 'steady', difficulty: 'comfortable' };
const BALANCED: Style = { volume: 'progressive', difficulty: 'balanced' };
const CHALLENGING: Style = { volume: 'progressive', difficulty: 'challenging' };

function input(kind: StyleInput['kind'], level: Level, injuryHistory = false): StyleInput {
  const { startDate, fitness, strength, runner } = RUNNERS.beginner5k as PlanRequest;
  const common = {
    startDate,
    fitness,
    strength,
    runner: { ...runner, level, injuryHistory },
  };
  switch (kind) {
    case 'race':
      return {
        ...common,
        kind,
        race: { date: '2027-02-21', distance: '5k', elevation: 'flat' },
      };
    case 'runWalk':
      return { ...common, kind };
    case 'base':
      return { ...common, kind, base: { ceilingKm: 30 } };
    case 'recovery':
      return { ...common, kind, recoveringFrom: { distance: 'half', date: '2026-10-01' } };
  }
}

describe('recommendStyle', () => {
  it('recommends steady and comfortable for a run/walk plan', () => {
    const result = recommendStyle(input('runWalk', 1));
    expect(result.style).toEqual(COMFORTABLE);
    expect(result.reason).toEqual({ code: 'STYLE_RECOMMENDED', params: { basis: 'runWalk' } });
  });

  it('recommends steady and comfortable when recovering', () => {
    const result = recommendStyle(input('recovery', 4));
    expect(result.style).toEqual(COMFORTABLE);
    expect(result.reason).toEqual({ code: 'STYLE_RECOMMENDED', params: { basis: 'recovery' } });
  });

  it.each([1, 2] as const)(
    'recommends steady and comfortable for a level %i race runner',
    (level) => {
      const result = recommendStyle(input('race', level));
      expect(result.style).toEqual(COMFORTABLE);
      expect(result.reason).toEqual({ code: 'STYLE_RECOMMENDED', params: { basis: 'newer' } });
    },
  );

  it('recommends steady and comfortable for an advanced runner with an injury history', () => {
    const result = recommendStyle(input('race', 4, true));
    expect(result.style).toEqual(COMFORTABLE);
    expect(result.reason).toEqual({ code: 'STYLE_RECOMMENDED', params: { basis: 'injury' } });
  });

  it('recommends progressive and balanced for a regular runner', () => {
    const result = recommendStyle(input('race', 3));
    expect(result.style).toEqual(BALANCED);
    expect(result.reason).toEqual({ code: 'STYLE_RECOMMENDED', params: { basis: 'regular' } });
  });

  it.each([
    ['race', 4],
    ['race', 5],
    ['base', 4],
    ['base', 5],
  ] as const)(
    'recommends progressive and challenging for a %s runner at level %i',
    (kind, level) => {
      const result = recommendStyle(input(kind, level));
      expect(result.style).toEqual(CHALLENGING);
      expect(result.reason).toEqual({
        code: 'STYLE_RECOMMENDED',
        params: { basis: 'experienced' },
      });
    },
  );

  it('lets the plan kind outrank level and injury history', () => {
    expect(recommendStyle(input('runWalk', 5, true)).reason).toEqual({
      code: 'STYLE_RECOMMENDED',
      params: { basis: 'runWalk' },
    });
    expect(recommendStyle(input('recovery', 5)).reason).toEqual({
      code: 'STYLE_RECOMMENDED',
      params: { basis: 'recovery' },
    });
  });

  it('recommends steady and comfortable for a regular runner with an injury history', () => {
    const result = recommendStyle(input('race', 3, true));
    expect(result.style).toEqual(COMFORTABLE);
    expect(result.reason).toEqual({ code: 'STYLE_RECOMMENDED', params: { basis: 'injury' } });
  });

  it('recommends steady and comfortable for a level 2 base runner', () => {
    const result = recommendStyle(input('base', 2));
    expect(result.style).toEqual(COMFORTABLE);
    expect(result.reason).toEqual({ code: 'STYLE_RECOMMENDED', params: { basis: 'newer' } });
  });

  it('lets a low level outrank injury history', () => {
    expect(recommendStyle(input('race', 1, true)).reason).toEqual({
      code: 'STYLE_RECOMMENDED',
      params: { basis: 'newer' },
    });
  });
});
