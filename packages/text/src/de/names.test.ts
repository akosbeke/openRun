import { ACTIVITY_TYPES } from '@openrun/engine';
import type {
  ActivityType,
  Effort,
  PhaseName,
  RaceSession,
  RunSession,
  Session,
  Step,
  TuneUpSession,
} from '@openrun/engine';
import type { NamedDistance } from '../codes.js';
import { titleHasLength } from '../sessionSize.js';
import { DISTANCE_LABELS, DISTANCE_TITLES } from './distances.js';
import { germanFormat } from './format.js';
import {
  EFFORT_NAMES,
  PHASE_NAMES,
  STEP_NAMES,
  activityName,
  activityNoun,
  distanceNames,
  raceNameHasLength,
  sourceName,
} from './names.js';

const f = germanFormat();
const { raceName, tuneUpName, sessionName, unbrokenSessionName } = distanceNames(f);

const base = { id: 'x', date: '2026-12-19', effort: 5, why: [] } as const;
const race: RaceSession = { ...base, kind: 'race', distanceM: 10_000, targetTimeS: 3000 };
const tuneUp: TuneUpSession = { ...race, kind: 'tuneUp', distanceM: 5000, goal: false };
const run: RunSession = {
  ...base,
  kind: 'run',
  templateId: 'easy',
  nameId: 'easy',
  purpose: 'aerobic',
  quality: false,
  effort: 2,
  estimatedDurationS: 3000,
  blocks: [],
};
const strength: Session = {
  id: 'x',
  date: '2026-12-19',
  why: [],
  kind: 'strength',
  type: 'lower',
  intensity: 'light',
  minutes: 30,
  slot: 'A',
};

describe('words for a code', () => {
  it('names the efforts', () => {
    expect(EFFORT_NAMES).toEqual<Record<Effort, string>>({
      1: 'Regeneration',
      2: 'Locker',
      3: 'Moderat',
      4: 'Schwelle',
      5: 'Hart',
    });
  });

  it('names the phases', () => {
    expect(PHASE_NAMES).toEqual<Record<PhaseName, string>>({
      leadIn: 'Einstieg',
      runWalk: 'Laufen/Gehen',
      base: 'Grundlage',
      build: 'Aufbau',
      peak: 'Höhepunkt',
      taper: 'Tapering',
      recovery: 'Regeneration',
    });
  });

  it('names the steps', () => {
    expect(STEP_NAMES).toEqual<Record<Step['kind'], string>>({
      run: 'Laufen',
      walk: 'Gehen',
      recover: 'Pause',
    });
  });

  it('names the distances', () => {
    const names: Record<NamedDistance, string> = {
      '1k': '1 km',
      mile: '1 Meile',
      '5k': '5 km',
      '10k': '10 km',
      half: 'Halbmarathon',
      marathon: 'Marathon',
    };
    expect(DISTANCE_LABELS).toEqual(names);
    expect(DISTANCE_TITLES).toEqual(names);
  });
});

describe('activities', () => {
  const NAMES: Record<ActivityType, [name: string, noun: string]> = {
    walk: ['Spaziergang', 'Spaziergang'],
    hike: ['Wanderung', 'Wanderung'],
    cycle: ['Radfahren', 'Radfahrt'],
    swim: ['Schwimmen', 'Schwimmeinheit'],
    row: ['Rudern', 'Rudereinheit'],
    elliptical: ['Crosstrainer', 'Crosstrainer-Einheit'],
    stairs: ['Treppensteigen', 'Treppentraining'],
    crossCountrySki: ['Skilanglauf', 'Skilanglauf'],
    downhillSki: ['Skifahren', 'Skitag'],
    snowboard: ['Snowboarden', 'Snowboardtag'],
    strength: ['Krafttraining', 'Krafttraining'],
    hiit: ['HIIT', 'HIIT-Einheit'],
    yoga: ['Yoga', 'Yoga-Einheit'],
    pilates: ['Pilates', 'Pilates-Einheit'],
    dance: ['Tanzen', 'Tanztraining'],
    climbing: ['Klettern', 'Klettertraining'],
    paddle: ['Paddeln', 'Paddeltour'],
    teamSport: ['Teamsport', 'Teamspiel'],
    racketSport: ['Schlägersport', 'Schlägersport-Einheit'],
    other: ['Sonstige Aktivität', 'Aktivität'],
  };

  it.each(ACTIVITY_TYPES)('names %s', (type) => {
    expect([activityName(type), activityNoun(type)]).toEqual(NAMES[type]);
  });

  it('gives every type its own name, and an unknown type a noun', () => {
    expect(new Set(ACTIVITY_TYPES.map(activityName)).size).toBe(ACTIVITY_TYPES.length);
    expect(activityNoun()).toBe('Aktivität');
  });

  it("calls Apple's own apps Training, and other apps by their name", () => {
    expect(sourceName({ bundleId: 'com.apple.health.8C1F0E2A' })).toBe('Training');
    expect(sourceName({ bundleId: 'com.runna.app', app: 'Runna' })).toBe('Runna');
    expect(sourceName({ bundleId: 'com.runna.app' })).toBe('com.runna.app');
  });
});

describe('race names', () => {
  it.each([
    [5000, 'Wettkampf über 5 km', 'Wettkampf über 5 km'],
    [10_000, 'Wettkampf über 10 km', 'Wettkampf über 10 km'],
    [21_097.5, 'Halbmarathon', 'Halbmarathon'],
    [21_098, 'Halbmarathon', 'Halbmarathon'],
    [42_195, 'Marathon', 'Marathon'],
    [1000, 'Wettkampf über 1 km', 'Wettkampf über 0,6 mi'],
    [2000, 'Wettkampf über 2 km', 'Wettkampf über 1,2 mi'],
    [15_000, 'Wettkampf über 15 km', 'Wettkampf über 9,3 mi'],
    [21_082, 'Wettkampf über 21,1 km', 'Wettkampf über 13,1 mi'],
    [32_186.88, 'Wettkampf über 32,2 km', 'Wettkampf über 20 mi'],
  ])('names a race of %d m', (distanceM, km, mi) => {
    expect(raceName({ distanceM }, 'km')).toBe(km);
    expect(raceName({ distanceM }, 'mi')).toBe(mi);
  });

  it.each([
    [1609.344, 'Vorbereitungswettkampf über 1 Meile', 'Vorbereitungswettkampf über 1 Meile'],
    [1609, 'Vorbereitungswettkampf über 1 Meile', 'Vorbereitungswettkampf über 1 Meile'],
    [5000, 'Vorbereitungswettkampf über 5 km', 'Vorbereitungswettkampf über 5 km'],
    [10_000, 'Vorbereitungswettkampf über 10 km', 'Vorbereitungswettkampf über 10 km'],
    [21_097.5, 'Vorbereitungswettkampf im Halbmarathon', 'Vorbereitungswettkampf im Halbmarathon'],
    [42_195, 'Vorbereitungswettkampf im Marathon', 'Vorbereitungswettkampf im Marathon'],
    [7500, 'Vorbereitungswettkampf über 7,5 km', 'Vorbereitungswettkampf über 4,7 mi'],
    [8047, 'Vorbereitungswettkampf über 8 km', 'Vorbereitungswettkampf über 5 mi'],
  ])('names a tune-up of %d m', (distanceM, km, mi) => {
    expect(tuneUpName({ distanceM }, 'km')).toBe(km);
    expect(tuneUpName({ distanceM }, 'mi')).toBe(mi);
  });

  it.each(['Rund um Wien', '10K', 'berlin läuft', '🏃'])('keeps the typed name "%s"', (name) => {
    expect(raceName({ distanceM: 15_000, name }, 'mi')).toBe(name);
    expect(tuneUpName({ distanceM: 5000, name }, 'km')).toBe(name);
  });
});

describe('session names', () => {
  it('names each kind of session', () => {
    expect(sessionName(run, 'km')).toBe('Lockerer Lauf');
    expect(sessionName(race, 'km')).toBe('Wettkampf über 10 km');
    expect(sessionName(tuneUp, 'km')).toBe('Vorbereitungswettkampf über 5 km');
    expect(sessionName(strength, 'km')).toBe('Krafttraining');
    expect(sessionName({ ...base, kind: 'activity', type: 'cycle', minutes: 60 }, 'km')).toBe(
      'Radfahren',
    );
  });

  const kept = (words: string) => words.replaceAll('_', '\u00a0');

  it('keeps the numbers of a name with their units', () => {
    expect(unbrokenSessionName(run, 'km')).toBe('Lockerer Lauf');
    expect(unbrokenSessionName({ ...run, nameId: 'cruise-2k' }, 'km')).toBe(
      kept('Schwellenläufe über 2_km'),
    );
    expect(unbrokenSessionName({ ...run, nameId: 'cruise-1.5mi' }, 'mi')).toBe(
      kept('Schwellenläufe über 1,5_Meilen'),
    );
    expect(unbrokenSessionName(race, 'km')).toBe(kept('Wettkampf über 10_km'));
    expect(unbrokenSessionName({ ...race, name: 'Staffel 4 × 5 km' }, 'km')).toBe(
      kept('Staffel 4_×_5_km'),
    );
  });
});

describe('whether a title says how long a race is', () => {
  it.each<[string, RaceSession | TuneUpSession, km: boolean, mi: boolean]>([
    ['Wettkampf über 5 km', { ...race, distanceM: 5000 }, true, false],
    ['Wettkampf über 10 km', race, true, false],
    ['Halbmarathon', { ...race, distanceM: 21_098 }, false, false],
    ['Marathon', { ...race, distanceM: 42_195 }, false, false],
    ['Wettkampf über 15 km', { ...race, distanceM: 15_000 }, true, true],
    ['a typed name', { ...race, name: 'Wien' }, true, false],
    ['Vorbereitungswettkampf über 5 km', tuneUp, true, false],
  ])('%s', (_name, session, km, mi) => {
    const has = titleHasLength(f, raceNameHasLength);
    expect([has(session, 'km'), has(session, 'mi')]).toEqual([km, mi]);
  });
});
