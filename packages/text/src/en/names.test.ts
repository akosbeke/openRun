import { ACTIVITY_TYPES, generatePlan } from '@plansays/engine';
import type { Session } from '@plansays/engine';
import { benchmarkRequest } from '../../../engine/src/fixtures/requests.js';
import { textFor } from '../text.js';
import { distanceNames } from './names.js';

const text = textFor('en');
const { raceName, unbrokenSessionName } = distanceNames(text.format);

const sessions = generatePlan(benchmarkRequest()).weeks.flatMap((w) => w.sessions);
const sessionOf = (kind: Session['kind']): Session => {
  const found = sessions.find((s) => s.kind === kind);
  if (!found) throw new Error(`expected a ${kind}`);
  return found;
};

describe('race names', () => {
  it.each([
    [5000, '5K race'],
    [10_000, '10K race'],
    [21_097.5, 'Half marathon'],
    [42_195, 'Marathon'],
  ])('names a race of %d m the same in both units', (distanceM, name) => {
    expect(raceName({ distanceM }, 'km')).toBe(name);
    expect(raceName({ distanceM }, 'mi')).toBe(name);
  });

  it('names a race of another length by its distance, with a decimal only when needed', () => {
    expect(raceName({ distanceM: 15_000 }, 'km')).toBe('15 km race');
    expect(raceName({ distanceM: 15_000 }, 'mi')).toBe('9.3 mi race');
    expect(raceName({ distanceM: 21_082 }, 'km')).toBe('21.1 km race');
    expect(raceName({ distanceM: 32_186.88 }, 'mi')).toBe('20 mi race');
  });

  it('keeps a typed name', () => {
    expect(raceName({ distanceM: 15_000, name: 'City 15K' }, 'mi')).toBe('City 15K');
  });
});

describe('tune-up names', () => {
  it('names a tune-up by its distance', () => {
    expect(text.tuneUpName({ distanceM: 10_000 }, 'km')).toBe('Tune-up 10K');
    expect(text.tuneUpName({ distanceM: 21_097.5 }, 'km')).toBe('Tune-up Half');
    expect(text.tuneUpName({ distanceM: 7500 }, 'km')).toBe('Tune-up 7.5 km');
    expect(text.tuneUpName({ distanceM: 8047 }, 'mi')).toBe('Tune-up 5 mi');
  });

  // The tools send whole metres, the app's preset the exact mile
  it.each([1609.344, 1609])('names a mile of %d m', (distanceM) => {
    expect(text.tuneUpName({ distanceM }, 'km')).toBe('Tune-up 1 mile');
    expect(text.tuneUpName({ distanceM }, 'mi')).toBe('Tune-up 1 mile');
  });

  it('keeps a typed name', () => {
    expect(text.tuneUpName({ distanceM: 5000, name: 'Parkrun' }, 'km')).toBe('Parkrun');
  });
});

describe('sessionName', () => {
  it('names each kind of session', () => {
    const base = { id: 'x', date: '2026-12-19', effort: 5, why: [] } as const;
    const race = { ...base, distanceM: 5000, targetTimeS: 1500 };
    expect(text.sessionName(sessionOf('run'), 'km')).toMatch(/^[A-Z]/);
    expect(text.sessionName(sessionOf('strength'), 'km')).toBe('Strength');
    expect(text.sessionName({ ...race, kind: 'race' }, 'km')).toBe('5K race');
    expect(text.sessionName({ ...race, kind: 'tuneUp', goal: false }, 'km')).toBe('Tune-up 5K');
    expect(text.sessionName({ ...base, kind: 'activity', type: 'cycle', minutes: 60 }, 'km')).toBe(
      'Ride',
    );
  });
});

describe('activityName', () => {
  it('gives every type its own name', () => {
    const names = ACTIVITY_TYPES.map(text.activityName);
    expect(names).not.toContain('');
    expect(new Set(names).size).toBe(ACTIVITY_TYPES.length);
  });

  it('has a noun for every type, and one for an unknown type', () => {
    for (const type of ACTIVITY_TYPES) expect(text.activityNoun(type).length).toBeGreaterThan(0);
    expect(text.activityNoun('cycle')).toBe('ride');
    expect(text.activityNoun('downhillSki')).toBe('ski day');
    expect(text.activityNoun()).toBe('activity');
  });

  it('names the common ones as Health does', () => {
    expect((['hike', 'cycle', 'crossCountrySki', 'other'] as const).map(text.activityName)).toEqual(
      ['Hike', 'Ride', 'Cross-country ski', 'Workout'],
    );
  });
});

describe('sourceName', () => {
  it("calls Apple's own apps Workout, and other apps by their name", () => {
    expect(text.sourceName({ bundleId: 'com.apple.health.8C1F0E2A' })).toBe('Workout');
    expect(text.sourceName({ bundleId: 'com.runna.app', app: 'Runna' })).toBe('Runna');
  });
});

describe('unbroken session names', () => {
  const run = sessionOf('run');
  const race = sessionOf('race');
  if (run.kind !== 'run' || race.kind !== 'race') throw new Error('expected a run and a race');
  const kept = (words: string) => words.replaceAll('_', '\u00a0');

  it('keeps the numbers of a run name with their units', () => {
    expect(unbrokenSessionName({ ...run, nameId: 'reps-200' }, 'km')).toBe(kept('200_m reps'));
    expect(unbrokenSessionName({ ...run, nameId: 'cruise-2k' }, 'km')).toBe(kept('Cruise 2_km'));
    expect(unbrokenSessionName({ ...run, nameId: 'easy' }, 'km')).toBe('Easy run');
  });

  it.each([
    ['Park 15 km race', 'Park 15_km race'],
    ['Relay 4 × 5 km', 'Relay 4_×_5_km'],
    ['Track 3 × 40 s', 'Track 3_×_40_s'],
    ['Spring 10K 3 months', 'Spring 10K 3 months'],
  ])('keeps the numbers of the typed name "%s" with their units', (name, unbroken) => {
    expect(unbrokenSessionName({ ...race, name }, 'km')).toBe(kept(unbroken));
  });
});
