import { MILE_M, distanceMetres, isAppleSource } from '@openrun/engine';
import type {
  ActivityType,
  DistanceUnit,
  Effort,
  PhaseName,
  RunSource,
  Session,
  Step,
} from '@openrun/engine';
import type { Format } from '../format.js';
import { DISTANCE_LABELS, DISTANCE_TITLES } from './distances.js';
import { lowerFirst, runName, runNameInSentence } from './runNames.js';

type NamedRace = { readonly distanceM: number; readonly name?: string };

const byMetres = (names: readonly (readonly [metres: number, name: string])[]) =>
  new Map(names.map(([metres, name]) => [Math.round(metres), name]));

const RACES = byMetres([
  [distanceMetres('5k'), '5K race'],
  [distanceMetres('10k'), '10K race'],
  [distanceMetres('half'), DISTANCE_TITLES.half],
  [distanceMetres('marathon'), DISTANCE_TITLES.marathon],
]);

const TUNE_UPS = byMetres([
  [MILE_M, DISTANCE_LABELS.mile],
  [distanceMetres('5k'), DISTANCE_LABELS['5k']],
  [distanceMetres('10k'), DISTANCE_LABELS['10k']],
  [distanceMetres('half'), DISTANCE_LABELS.half],
  [distanceMetres('marathon'), DISTANCE_LABELS.marathon],
]);

export const EFFORT_NAMES: Record<Effort, string> = {
  1: 'Recovery',
  2: 'Easy',
  3: 'Steady',
  4: 'Threshold',
  5: 'Hard',
};

export const PHASE_NAMES: Record<PhaseName, string> = {
  leadIn: 'Lead-in',
  runWalk: 'Run/walk',
  base: 'Base',
  build: 'Build',
  peak: 'Peak',
  taper: 'Taper',
  recovery: 'Recovery',
};

export const STEP_NAMES: Record<Step['kind'], string> = {
  run: 'Run',
  walk: 'Walk',
  recover: 'Recover',
};

const ACTIVITY_NAMES: Record<ActivityType, string> = {
  walk: 'Walk',
  hike: 'Hike',
  cycle: 'Ride',
  swim: 'Swim',
  row: 'Row',
  elliptical: 'Elliptical',
  stairs: 'Stairs',
  crossCountrySki: 'Cross-country ski',
  downhillSki: 'Downhill ski',
  snowboard: 'Snowboard',
  strength: 'Strength',
  hiit: 'HIIT',
  yoga: 'Yoga',
  pilates: 'Pilates',
  dance: 'Dance',
  climbing: 'Climbing',
  paddle: 'Paddling',
  teamSport: 'Team sport',
  racketSport: 'Racket sport',
  other: 'Workout',
};

// The activity in a sentence: "Your 2 h ___ yesterday", "Ease after your ___"
const ACTIVITY_NOUNS: Record<ActivityType, string> = {
  walk: 'walk',
  hike: 'hike',
  cycle: 'ride',
  swim: 'swim',
  row: 'row',
  elliptical: 'elliptical session',
  stairs: 'stair climb',
  crossCountrySki: 'cross-country ski',
  downhillSki: 'ski day',
  snowboard: 'snowboard day',
  strength: 'strength session',
  hiit: 'HIIT session',
  yoga: 'yoga session',
  pilates: 'pilates session',
  dance: 'dance session',
  climbing: 'climbing session',
  paddle: 'paddle',
  teamSport: 'team sport game',
  racketSport: 'racket sport game',
  other: 'activity',
};

export const activityName = (type: ActivityType): string => ACTIVITY_NAMES[type];

// The app that recorded a run or an activity, by the name the runner knows it by
export const sourceName = ({ bundleId, app }: RunSource): string =>
  isAppleSource(bundleId) ? 'Workout' : (app ?? bundleId);

export const activityNoun = (type: ActivityType = 'other'): string => ACTIVITY_NOUNS[type];

// A name can hold a measure: "200 m reps", or a race the runner named. Keeps each number on one line
// with its unit, and sets with their reps
const unbroken = (name: string): string =>
  name
    .replace(/(\d) (?=(?:\/?(?:km|mi)|m|min|s|h|bpm|mph)\b|×)/g, '$1\u00a0')
    .replace(/× (?=\d)/g, '×\u00a0');

// "15 km race" has its length, "Half marathon" does not
export const raceNameHasLength = ({ distanceM }: NamedRace): boolean =>
  !RACES.has(Math.round(distanceM));

// The names that can hold a distance
export function distanceNames(f: Format) {
  const raceName = ({ distanceM, name }: NamedRace, unit: DistanceUnit): string =>
    name ?? RACES.get(Math.round(distanceM)) ?? `${f.distance(distanceM, unit)} race`;

  const tuneUpName = ({ distanceM, name }: NamedRace, unit: DistanceUnit): string =>
    name ?? `Tune-up ${TUNE_UPS.get(Math.round(distanceM)) ?? f.distance(distanceM, unit)}`;

  const sessionName = (s: Session, unit: DistanceUnit): string => {
    switch (s.kind) {
      case 'run':
        return runName(s.nameId);
      case 'race':
        return raceName(s, unit);
      case 'tuneUp':
        return tuneUpName(s, unit);
      case 'strength':
        return 'Strength';
      case 'activity':
        return activityName(s.type);
    }
  };

  // "your ___": a name the runner gave keeps its capitals
  const sessionInSentence = (s: Session, unit: DistanceUnit): string => {
    switch (s.kind) {
      case 'run':
        return runNameInSentence(s.nameId);
      case 'race':
        return s.name ?? lowerFirst(raceName(s, unit));
      case 'tuneUp':
        return s.name ?? lowerFirst(tuneUpName(s, unit));
      case 'strength':
        return 'strength session';
      case 'activity':
        return activityNoun(s.type);
    }
  };

  const unbrokenSessionName: typeof sessionName = (s, unit) => unbroken(sessionName(s, unit));

  return { raceName, tuneUpName, sessionName, sessionInSentence, unbrokenSessionName };
}
