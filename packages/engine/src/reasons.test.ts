import { inWeek, weekOfReason, withWeek } from './reasons.js';

describe('weekOfReason', () => {
  it('reads the week of a week-scoped reason', () => {
    expect(weekOfReason({ code: 'TIME_TRIAL_SKIPPED', params: { week: 4 } })).toBe(4);
    expect(weekOfReason({ code: 'RUNS_REDUCED', params: { from: 3, to: 2, week: 6 } })).toBe(6);
  });

  it('gives no week for a plan-wide reason', () => {
    expect(weekOfReason({ code: 'VOLUME_LIMITED_BY_RUNS', params: { runsPerWeek: 3 } })).toBe(
      undefined,
    );
    expect(weekOfReason({ code: 'INJURY_GROWTH_REDUCED' })).toBe(undefined);
  });
});

describe('withWeek', () => {
  it('moves a week-scoped reason to another week, keeping its other params', () => {
    expect(withWeek({ code: 'QUALITY_REDUCED', params: { from: 2, to: 1, week: 3 } }, 4)).toEqual({
      code: 'QUALITY_REDUCED',
      params: { from: 2, to: 1, week: 4 },
    });
  });
});

describe('inWeek', () => {
  it('scopes a reason to the week it was found in', () => {
    expect(inWeek({ code: 'STRENGTH_DROPPED', params: { type: 'core' } }, 5)).toEqual({
      code: 'STRENGTH_DROPPED',
      params: { type: 'core', week: 5 },
    });
  });
});
