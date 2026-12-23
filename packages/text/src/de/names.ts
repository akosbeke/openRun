import { isAppleSource } from '@openrun/engine';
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
import { unbroken } from '../unbroken.js';
import { STRENGTH, activityNounOf, sessionNouns, title } from './grammar.js';
import { runName } from './runNames.js';

export { raceNameHasLength } from '../namedDistances.js';

type NamedRace = { readonly distanceM: number; readonly name?: string };

export const EFFORT_NAMES: Record<Effort, string> = {
  1: 'Regeneration',
  2: 'Locker',
  3: 'Moderat',
  4: 'Schwelle',
  5: 'Hart',
};

export const PHASE_NAMES: Record<PhaseName, string> = {
  leadIn: 'Einstieg',
  runWalk: 'Laufen/Gehen',
  base: 'Grundlage',
  build: 'Aufbau',
  peak: 'Höhepunkt',
  taper: 'Tapering',
  recovery: 'Regeneration',
};

export const STEP_NAMES: Record<Step['kind'], string> = {
  run: 'Laufen',
  walk: 'Gehen',
  // Always jogged: a rest that is walked has the kind walk
  recover: 'Trabpause',
};

const ACTIVITY_NAMES: Record<ActivityType, string> = {
  walk: 'Spaziergang',
  hike: 'Wanderung',
  cycle: 'Radfahren',
  swim: 'Schwimmen',
  row: 'Rudern',
  elliptical: 'Crosstrainer',
  stairs: 'Treppensteigen',
  crossCountrySki: 'Skilanglauf',
  downhillSki: 'Skifahren',
  snowboard: 'Snowboarden',
  strength: 'Krafttraining',
  hiit: 'HIIT',
  yoga: 'Yoga',
  pilates: 'Pilates',
  dance: 'Tanzen',
  climbing: 'Klettern',
  paddle: 'Paddeln',
  teamSport: 'Teamsport',
  racketSport: 'Schlägersport',
  other: 'Sonstige Aktivität',
};

export const activityName = (type: ActivityType): string => ACTIVITY_NAMES[type];

// The app that recorded a run or an activity, by the name the runner knows it by
export const sourceName = ({ bundleId, app }: RunSource): string =>
  isAppleSource(bundleId) ? 'Training' : (app ?? bundleId);

// Without an article. In a sentence: inForm(activityNounOf(type), …)
export const activityNoun = (type?: ActivityType): string => title(activityNounOf(type));

// The names that can hold a distance
export function distanceNames(f: Format) {
  const { raceNoun, tuneUpNoun } = sessionNouns(f);

  const raceName = (race: NamedRace, unit: DistanceUnit): string =>
    race.name ?? title(raceNoun(race, unit));

  const tuneUpName = (race: NamedRace, unit: DistanceUnit): string =>
    race.name ?? title(tuneUpNoun(race, unit));

  const sessionName = (s: Session, unit: DistanceUnit): string => {
    switch (s.kind) {
      case 'run':
        return runName(s.nameId);
      case 'race':
        return raceName(s, unit);
      case 'tuneUp':
        return tuneUpName(s, unit);
      case 'strength':
        return title(STRENGTH);
      case 'activity':
        return activityName(s.type);
    }
  };

  const unbrokenSessionName: typeof sessionName = (s, unit) => unbroken(sessionName(s, unit));

  return { raceName, tuneUpName, sessionName, unbrokenSessionName };
}
