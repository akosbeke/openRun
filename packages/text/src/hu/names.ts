import { isAppleSource } from '@openrun/engine';
import type {
  ActivityType,
  DistanceUnit,
  Effort,
  PhaseName,
  RunSource,
  Session,
  StandardDistance,
  Step,
} from '@openrun/engine';
import type { Format } from '../format.js';
import { standardRace, tuneUpDistance } from '../namedDistances.js';
import { unbrokenWith } from '../unbroken.js';
import { DISTANCES_IN_SENTENCE, DISTANCE_TITLES } from './distances.js';
import { withEnding } from './grammar.js';
import { runName } from './runNames.js';

type NamedRace = { readonly distanceM: number; readonly name?: string };

const RACES: Record<StandardDistance, string> = {
  '5k': '5 km-es verseny',
  '10k': '10 km-es verseny',
  half: DISTANCE_TITLES.half,
  marathon: DISTANCE_TITLES.marathon,
};

export const EFFORT_NAMES: Record<Effort, string> = {
  1: 'Regeneráló',
  2: 'Könnyű',
  3: 'Közepes',
  4: 'Küszöb',
  5: 'Kemény',
};

export const PHASE_NAMES: Record<PhaseName, string> = {
  leadIn: 'Bevezető',
  runWalk: 'Futás-séta',
  base: 'Alapozás',
  build: 'Építés',
  peak: 'Csúcs',
  taper: 'Taper',
  recovery: 'Regeneráció',
};

export const STEP_NAMES: Record<Step['kind'], string> = {
  run: 'Futás',
  walk: 'Séta',
  recover: 'Pihenő',
};

export const ACTIVITY_NAMES: Record<ActivityType, string> = {
  walk: 'Séta',
  hike: 'Túra',
  cycle: 'Kerékpározás',
  swim: 'Úszás',
  row: 'Evezés',
  elliptical: 'Ellipszistréner',
  stairs: 'Lépcsőzés',
  crossCountrySki: 'Sífutás',
  downhillSki: 'Síelés',
  snowboard: 'Snowboard',
  strength: 'Erősítés',
  hiit: 'HIIT',
  yoga: 'Jóga',
  pilates: 'Pilates',
  dance: 'Tánc',
  climbing: 'Mászás',
  paddle: 'Kajakozás',
  teamSport: 'Csapatsport',
  racketSport: 'Ütős sport',
  other: 'Egyéb edzés',
};

// The activity in a sentence that puts no ending on it: "a szombati ___ miatt", "a ___ után"
const ACTIVITY_NOUNS: Record<ActivityType, string> = {
  walk: 'séta',
  hike: 'túra',
  cycle: 'kerékpározás',
  swim: 'úszás',
  row: 'evezés',
  elliptical: 'ellipszistréneres edzés',
  stairs: 'lépcsőzés',
  crossCountrySki: 'sífutás',
  downhillSki: 'síelés',
  snowboard: 'snowboardozás',
  strength: 'erősítés',
  hiit: 'HIIT-edzés',
  yoga: 'jóga',
  pilates: 'pilates',
  dance: 'tánc',
  climbing: 'mászás',
  paddle: 'kajakozás',
  teamSport: 'csapatsport',
  racketSport: 'ütős sport',
  other: 'tevékenység',
};

export const activityName = (type: ActivityType): string => ACTIVITY_NAMES[type];

// The app that recorded a run or an activity, by the name the runner knows it by
export const sourceName = ({ bundleId, app }: RunSource): string =>
  isAppleSource(bundleId) ? 'Edzés' : (app ?? bundleId);

export const activityNoun = (type: ActivityType = 'other'): string => ACTIVITY_NOUNS[type];

// The words also with an ending: "12 órás"
const unbroken = unbrokenWith(
  '\\/?(?:km|mi)(?!\\p{L})|(?:m|mp|bpm|mph)(?!\\p{L})|perc|ór[aá]|mérföld',
);

// "10 km-es verseny" has its length for a runner in km, "Félmaraton" does not
export const raceNameHasLength = ({ distanceM }: NamedRace, unit: DistanceUnit): boolean => {
  const race = standardRace(distanceM);
  return race === undefined || (unit === 'km' && race !== 'half' && race !== 'marathon');
};

// The names that can hold a distance
export function distanceNames(f: Format) {
  const raceName = ({ distanceM, name }: NamedRace, unit: DistanceUnit): string => {
    const race = standardRace(distanceM);
    return (
      name ?? (race ? RACES[race] : `${withEnding(f.distance(distanceM, unit), '-s')} verseny`)
    );
  };

  // "félmaraton", "7,5 km"
  const tuneUpLength = (distanceM: number, unit: DistanceUnit): string => {
    const race = tuneUpDistance(distanceM);
    return race ? DISTANCES_IN_SENTENCE[race] : f.distance(distanceM, unit);
  };

  const tuneUpName = ({ distanceM, name }: NamedRace, unit: DistanceUnit): string =>
    name ?? `Felkészülési ${tuneUpLength(distanceM, unit)}`;

  const sessionName = (s: Session, unit: DistanceUnit): string => {
    switch (s.kind) {
      case 'run':
        return runName(s.nameId);
      case 'race':
        return raceName(s, unit);
      case 'tuneUp':
        return tuneUpName(s, unit);
      case 'strength':
        return 'Erősítés';
      case 'activity':
        return activityName(s.type);
    }
  };

  const unbrokenSessionName: typeof sessionName = (s, unit) => unbroken(sessionName(s, unit));

  return { raceName, tuneUpName, tuneUpLength, sessionName, unbrokenSessionName };
}
