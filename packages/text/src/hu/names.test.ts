import { ACTIVITY_TYPES } from '@plansays/engine';
import type {
  ActivityType,
  Effort,
  PhaseName,
  RaceSession,
  RunSession,
  Session,
  Step,
  TuneUpSession,
} from '@plansays/engine';
import type { NamedDistance } from '../codes.js';
import { titleHasLength } from '../sessionSize.js';
import { DISTANCES_IN_SENTENCE, DISTANCE_LABELS, DISTANCE_TITLES } from './distances.js';
import { hungarianFormat } from './format.js';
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

const f = hungarianFormat();
const { raceName, tuneUpName, tuneUpLength, sessionName, unbrokenSessionName } = distanceNames(f);

const base = { id: 'x', date: '2026-12-19', effort: 5, why: [] } as const;
const race: RaceSession = { ...base, kind: 'race', distanceM: 10_000, targetTimeS: 3000 };
const tuneUp: TuneUpSession = {
  ...base,
  kind: 'tuneUp',
  distanceM: 5000,
  targetTimeS: 1500,
  goal: false,
};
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
      1: 'Regeneráló',
      2: 'Könnyű',
      3: 'Közepes',
      4: 'Küszöb',
      5: 'Kemény',
    });
  });

  it('names the phases', () => {
    expect(PHASE_NAMES).toEqual<Record<PhaseName, string>>({
      leadIn: 'Bevezető',
      runWalk: 'Futás-séta',
      base: 'Alapozás',
      build: 'Építés',
      peak: 'Csúcs',
      taper: 'Taper',
      recovery: 'Regeneráció',
    });
  });

  it('names the steps', () => {
    expect(STEP_NAMES).toEqual<Record<Step['kind'], string>>({
      run: 'Futás',
      walk: 'Séta',
      recover: 'Pihenő',
    });
  });

  it('names the distances', () => {
    const names: Record<NamedDistance, string> = {
      '1k': '1 km',
      mile: '1 mérföld',
      '5k': '5 km',
      '10k': '10 km',
      half: 'Félmaraton',
      marathon: 'Maraton',
    };
    expect(DISTANCE_LABELS).toEqual(names);
    expect(DISTANCE_TITLES).toEqual(names);
    expect(DISTANCES_IN_SENTENCE).toEqual({ ...names, half: 'félmaraton', marathon: 'maraton' });
  });
});

describe('activities', () => {
  const NAMES: Record<ActivityType, [name: string, noun: string]> = {
    walk: ['Séta', 'séta'],
    hike: ['Túra', 'túra'],
    cycle: ['Kerékpározás', 'kerékpározás'],
    swim: ['Úszás', 'úszás'],
    row: ['Evezés', 'evezés'],
    elliptical: ['Ellipszistréner', 'ellipszistréneres edzés'],
    stairs: ['Lépcsőzés', 'lépcsőzés'],
    crossCountrySki: ['Sífutás', 'sífutás'],
    downhillSki: ['Síelés', 'síelés'],
    snowboard: ['Snowboard', 'snowboardozás'],
    strength: ['Erősítés', 'erősítés'],
    hiit: ['HIIT', 'HIIT-edzés'],
    yoga: ['Jóga', 'jóga'],
    pilates: ['Pilates', 'pilates'],
    dance: ['Tánc', 'tánc'],
    climbing: ['Mászás', 'mászás'],
    paddle: ['Kajak-kenu', 'kajak-kenu'],
    teamSport: ['Csapatsport', 'csapatsport'],
    racketSport: ['Ütős sport', 'ütős sport'],
    other: ['Egyéb edzés', 'tevékenység'],
  };

  it.each(Object.entries(NAMES))('names %s %j', (type, [name, noun]) => {
    expect(activityName(type as ActivityType)).toBe(name);
    expect(activityNoun(type as ActivityType)).toBe(noun);
  });

  it('gives every type its own name, and an unknown type a noun', () => {
    expect(new Set(ACTIVITY_TYPES.map(activityName)).size).toBe(ACTIVITY_TYPES.length);
    expect(activityNoun()).toBe('tevékenység');
  });

  it("calls Apple's own apps Edzés, and other apps by their name", () => {
    expect(sourceName({ bundleId: 'com.apple.health.8C1F0E2A' })).toBe('Edzés');
    expect(sourceName({ bundleId: 'com.runna.app', app: 'Runna' })).toBe('Runna');
    expect(sourceName({ bundleId: 'com.runna.app' })).toBe('com.runna.app');
  });
});

describe('race names', () => {
  it.each([
    [5000, '5 km-es verseny', '5 km-es verseny'],
    [10_000, '10 km-es verseny', '10 km-es verseny'],
    [21_097.5, 'Félmaraton', 'Félmaraton'],
    [21_098, 'Félmaraton', 'Félmaraton'],
    [42_195, 'Maraton', 'Maraton'],
    [1000, '1 km-es verseny', '0,6 mi-es verseny'],
    [2000, '2 km-es verseny', '1,2 mi-es verseny'],
    [15_000, '15 km-es verseny', '9,3 mi-es verseny'],
    [21_082, '21,1 km-es verseny', '13,1 mi-es verseny'],
    [32_186.88, '32,2 km-es verseny', '20 mi-es verseny'],
  ])('names a race of %d m', (distanceM, km, mi) => {
    expect(raceName({ distanceM }, 'km')).toBe(km);
    expect(raceName({ distanceM }, 'mi')).toBe(mi);
  });

  it.each([
    [1609.344, 'Felkészülési 1 mérföld', 'Felkészülési 1 mérföld'],
    [1609, 'Felkészülési 1 mérföld', 'Felkészülési 1 mérföld'],
    [5000, 'Felkészülési 5 km', 'Felkészülési 5 km'],
    [10_000, 'Felkészülési 10 km', 'Felkészülési 10 km'],
    [21_097.5, 'Felkészülési félmaraton', 'Felkészülési félmaraton'],
    [42_195, 'Felkészülési maraton', 'Felkészülési maraton'],
    [7500, 'Felkészülési 7,5 km', 'Felkészülési 4,7 mi'],
    [8047, 'Felkészülési 8 km', 'Felkészülési 5 mi'],
  ])('names a tune-up of %d m', (distanceM, km, mi) => {
    expect(tuneUpName({ distanceM }, 'km')).toBe(km);
    expect(tuneUpName({ distanceM }, 'mi')).toBe(mi);
  });

  it('has the length of a tune-up on its own', () => {
    expect(tuneUpLength(21_097.5, 'km')).toBe('félmaraton');
    expect(tuneUpLength(1609, 'mi')).toBe('1 mérföld');
    expect(tuneUpLength(8047, 'mi')).toBe('5 mi');
  });

  it.each(['Balaton Félmaraton', '10K', 'Wien', '🏃', 'Á'])('keeps the typed name "%s"', (name) => {
    expect(raceName({ distanceM: 15_000, name }, 'mi')).toBe(name);
    expect(tuneUpName({ distanceM: 5000, name }, 'km')).toBe(name);
  });
});

describe('session names', () => {
  it('names each kind of session', () => {
    expect(sessionName(run, 'km')).toBe('Könnyű futás');
    expect(sessionName(race, 'km')).toBe('10 km-es verseny');
    expect(sessionName(tuneUp, 'km')).toBe('Felkészülési 5 km');
    expect(sessionName(strength, 'km')).toBe('Erősítés');
    expect(
      sessionName({ ...base, kind: 'activity', type: 'cycle', minutes: 60, effort: 2 }, 'km'),
    ).toBe('Kerékpározás');
  });

  const kept = (words: string) => words.replaceAll('_', '\u00a0');

  it('keeps the numbers of a name with their units', () => {
    expect(unbrokenSessionName({ ...run, nameId: 'reps-200' }, 'km')).toBe(
      kept('200_m-es ismétlések'),
    );
    expect(unbrokenSessionName({ ...run, nameId: 'cruise-1.5mi' }, 'mi')).toBe(
      kept('Küszöbtempós 1,5_mérföl\u00addesek'),
    );
    expect(unbrokenSessionName({ ...run, nameId: 'time-trial-5k' }, 'km')).toBe(
      kept('5_km-es felmérő futás'),
    );
    expect(unbrokenSessionName(run, 'km')).toBe('Könnyű futás');
    expect(unbrokenSessionName(tuneUp, 'km')).toBe(kept('Felkészülési 5_km'));
    expect(unbrokenSessionName({ ...tuneUp, distanceM: 1609 }, 'km')).toBe(
      kept('Felkészülési 1_mérföld'),
    );
  });

  it.each([
    ['Park 15 km', 'Park 15_km'],
    ['Váltó 4 × 5 km', 'Váltó 4_×_5_km'],
    ['Pálya 3 × 40 mp', 'Pálya 3_×_40_mp'],
    ['Futás 90 perc', 'Futás 90_perc'],
    ['A 12 órás futás', 'A 12_órás futás'],
    ['Tavaszi 10K 3 más városban', 'Tavaszi 10K 3 más városban'],
  ])('keeps the numbers of the typed name "%s" with their units', (name, unbroken) => {
    expect(unbrokenSessionName({ ...race, name }, 'km')).toBe(kept(unbroken));
  });
});

describe('whether a title says how long a race is', () => {
  it.each<[string, RaceSession | TuneUpSession, km: boolean, mi: boolean]>([
    ['5 km-es verseny', { ...race, distanceM: 5000 }, true, false],
    ['10 km-es verseny', race, true, false],
    ['Félmaraton', { ...race, distanceM: 21_098 }, false, false],
    ['Maraton', { ...race, distanceM: 42_195 }, false, false],
    ['15 km-es verseny', { ...race, distanceM: 15_000 }, true, true],
    ['a typed name', { ...race, name: 'Wien' }, true, false],
    ['Felkészülési 5 km', tuneUp, true, false],
    ['Felkészülési 15 km', { ...tuneUp, distanceM: 15_000 }, true, true],
  ])('%s', (_name, session, km, mi) => {
    const has = titleHasLength(f, raceNameHasLength);
    expect([has(session, 'km'), has(session, 'mi')]).toEqual([km, mi]);
  });
});
