import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseHash, toHash } from './route';

describe('parseHash', () => {
  it('parses each route with and without the leading hash', () => {
    expect(parseHash('#/plan').route).toEqual({ name: 'plan' });
    expect(parseHash('/plans').route).toEqual({ name: 'plans' });
    expect(parseHash('#/today').route).toEqual({ name: 'today' });
    expect(parseHash('#/insights').route).toEqual({ name: 'insights' });
  });
  it('reads a valid date', () => {
    expect(parseHash('#/plan?date=2027-02-27')).toEqual({
      route: { name: 'plan' },
      date: '2027-02-27',
    });
  });
  it('drops an impossible date', () => {
    expect(parseHash('#/plan?date=2027-02-30')).toEqual({ route: { name: 'plan' } });
  });
  it('drops a malformed or empty date', () => {
    expect(parseHash('#/plan?date=abc')).toEqual({ route: { name: 'plan' } });
    expect(parseHash('#/plan?date=2027-2-3')).toEqual({ route: { name: 'plan' } });
    expect(parseHash('#/plan?date=')).toEqual({ route: { name: 'plan' } });
  });
  it('falls back to today for unknown or empty paths', () => {
    expect(parseHash('#/nope').route).toEqual({ name: 'today' });
    expect(parseHash('').route).toEqual({ name: 'today' });
  });
  it('parses and builds the activity, run and zones routes', () => {
    expect(parseHash('#/activity').route).toEqual({ name: 'activity' });
    expect(parseHash('#/zones').route).toEqual({ name: 'zones' });
    expect(parseHash('#/run/a%2Fb').route).toEqual({ name: 'run', id: 'a/b' });
    expect(toHash({ name: 'activity' }, '2026-12-13')).toBe('#/activity?date=2026-12-13');
    expect(toHash({ name: 'zones' }, '2026-12-13')).toBe('#/zones?date=2026-12-13');
    expect(toHash({ name: 'run', id: 'a/b' }, '2026-12-13')).toBe('#/run/a%2Fb?date=2026-12-13');
  });
  it('parses and builds the fitness route', () => {
    expect(parseHash('#/fitness?date=2026-12-15')).toEqual({
      route: { name: 'fitness' },
      date: '2026-12-15',
    });
    expect(toHash({ name: 'fitness' }, '2026-12-15')).toBe('#/fitness?date=2026-12-15');
  });
  it('parses and builds the route of all activities', () => {
    expect(parseHash('#/activities?date=2026-12-15')).toEqual({
      route: { name: 'activities' },
      date: '2026-12-15',
    });
    expect(toHash({ name: 'activities' }, '2026-12-15')).toBe('#/activities?date=2026-12-15');
  });
  it('parses and builds the records route', () => {
    expect(parseHash('#/records?date=2026-12-15')).toEqual({
      route: { name: 'records' },
      date: '2026-12-15',
    });
    expect(toHash({ name: 'records' }, '2026-12-15')).toBe('#/records?date=2026-12-15');
  });
  it('parses and builds the settings route', () => {
    expect(parseHash('#/settings?date=2026-12-15')).toEqual({
      route: { name: 'settings' },
      date: '2026-12-15',
    });
    expect(toHash({ name: 'settings' }, '2026-12-15')).toBe('#/settings?date=2026-12-15');
  });
  it.each([
    ['settingsServer', '/settings/server'],
    ['settingsCalendar', '/settings/calendar'],
    ['settingsGarmin', '/settings/garmin'],
    ['settingsData', '/settings/data'],
    ['settingsDeveloper', '/settings/developer'],
    ['weeks', '/weeks'],
    ['plans', '/plans'],
    ['paces', '/paces'],
    ['changes', '/changes'],
  ] as const)('parses and builds the %s route', (name, path) => {
    expect(parseHash(`#${path}?date=2026-12-15`)).toEqual({
      route: { name },
      date: '2026-12-15',
    });
    expect(toHash({ name }, '2026-12-15')).toBe(`#${path}?date=2026-12-15`);
  });
  describe('in the demo', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('has Your plans, but no developer view', () => {
      vi.stubGlobal('__DEMO__', true);
      expect(parseHash('#/settings/developer').route).toEqual({ name: 'today' });
      expect(parseHash('#/plans').route).toEqual({ name: 'plans' });
    });
  });
  it('a malformed run id falls back to today', () => {
    expect(parseHash('#/run/%E0%A4%A').route).toEqual({ name: 'today' });
  });
  it('treats a workout id with a malformed escape as today', () => {
    expect(parseHash('#/workout/%E0%A4%A').route).toEqual({ name: 'today' });
  });
  it('treats a workout route without an id as today', () => {
    expect(parseHash('#/workout/').route).toEqual({ name: 'today' });
  });
});

describe('setup routes', () => {
  it('parses a setup step and ignores a date', () => {
    expect(parseHash('#/setup/week').route).toEqual({ name: 'setup', step: 'week' });
  });
  it('opens the kind step for an unknown or missing step', () => {
    expect(parseHash('#/setup/nope').route).toEqual({ name: 'setup', step: 'kind' });
    expect(parseHash('#/setup').route).toEqual({ name: 'setup', step: 'kind' });
  });
  it('writes a setup hash without a date', () => {
    expect(toHash({ name: 'setup', step: 'race' }, '2026-12-11')).toBe('#/setup/race');
  });
});

describe('toHash', () => {
  it('round-trips the insights route with the date', () => {
    expect(toHash({ name: 'insights' }, '2026-12-11')).toBe('#/insights?date=2026-12-11');
    expect(parseHash('#/insights?date=2026-12-11')).toEqual({
      route: { name: 'insights' },
      date: '2026-12-11',
    });
  });
  it('writes a workout route with the date', () => {
    expect(toHash({ name: 'workout', id: 'abc' }, '2026-12-11')).toBe(
      '#/workout/abc?date=2026-12-11',
    );
  });
  it('round-trips a workout id containing slashes', () => {
    const id = 'a/b c?d';
    expect(parseHash(toHash({ name: 'workout', id }, '2026-12-11'))).toEqual({
      route: { name: 'workout', id },
      date: '2026-12-11',
    });
  });
});

describe('next and past plan routes', () => {
  const round = (route: Parameters<typeof toHash>[0]) =>
    expect(parseHash(toHash(route, '2027-02-01'))).toEqual({ route, date: '2027-02-01' });

  it('round-trips the next plan, a past plan and a past workout', () => {
    expect(toHash({ name: 'next' }, '2027-02-01')).toBe('#/next?date=2027-02-01');
    expect(toHash({ name: 'past', id: 'a1' }, '2027-02-01')).toBe('#/past/a1?date=2027-02-01');
    expect(toHash({ name: 'pastWorkout', plan: 'a1', id: 'w/2' }, '2027-02-01')).toBe(
      '#/past/a1/workout/w%2F2?date=2027-02-01',
    );
    round({ name: 'next' });
    round({ name: 'past', id: 'a/1 b' });
    round({ name: 'pastWorkout', plan: 'next', id: 'w/2' });
    round({ name: 'pastWorkout', plan: 'x/y', id: 'w' });
  });
  it('treats a past route without an id or with a malformed escape as today', () => {
    expect(parseHash('#/past/').route).toEqual({ name: 'today' });
    expect(parseHash('#/past/%E0%A4%A').route).toEqual({ name: 'today' });
    expect(parseHash('#/past/a1/workout/').route).toEqual({ name: 'today' });
    expect(parseHash('#/past/a1/workout/%E0%A4%A').route).toEqual({ name: 'today' });
  });
});
