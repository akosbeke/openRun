import { MILE_M, distanceMetres, metresPer } from '@openrun/engine';
import type { ActivityType, DistanceUnit, Session } from '@openrun/engine';
import { runName } from './runNames.js';

type NamedRace = { readonly distanceM: number; readonly name?: string };

const byMetres = (names: readonly (readonly [metres: number, name: string])[]) =>
  new Map(names.map(([metres, name]) => [Math.round(metres), name]));

const RACES = byMetres([
  [distanceMetres('5k'), '5K race'],
  [distanceMetres('10k'), '10K race'],
  [distanceMetres('half'), 'Half marathon'],
  [distanceMetres('marathon'), 'Marathon'],
]);

const TUNE_UPS = byMetres([
  [MILE_M, '1 mile'],
  [distanceMetres('5k'), '5K'],
  [distanceMetres('10k'), '10K'],
  [distanceMetres('half'), 'Half'],
  [distanceMetres('marathon'), 'Marathon'],
]);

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

// 15000 -> "15 km" or "9.3 mi"
const distance = (metres: number, unit: DistanceUnit): string =>
  `${Number((metres / metresPer(unit)).toFixed(1))} ${unit}`;

export const activityName = (type: ActivityType): string => ACTIVITY_NAMES[type];

export const raceName = ({ distanceM, name }: NamedRace, unit: DistanceUnit): string =>
  name ?? RACES.get(Math.round(distanceM)) ?? `${distance(distanceM, unit)} race`;

export const tuneUpName = ({ distanceM, name }: NamedRace, unit: DistanceUnit): string =>
  name ?? `Tune-up ${TUNE_UPS.get(Math.round(distanceM)) ?? distance(distanceM, unit)}`;

export function sessionName(s: Session, unit: DistanceUnit): string {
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
}
