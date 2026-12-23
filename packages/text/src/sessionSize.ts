import type { DistanceUnit, RaceSession, Session, TuneUpSession } from '@plansays/engine';
import type { Format } from './format.js';

export type Unbroken = { readonly unbroken?: boolean };

// How long a session is: its distance, or its time where it has none
export const sessionSize =
  (f: Format) =>
  (s: Session, unit: DistanceUnit, { unbroken = false }: Unbroken = {}): string => {
    const format = unbroken ? f.unbroken : f;
    switch (s.kind) {
      case 'run':
        return s.estimatedDistanceM !== undefined
          ? format.distance(s.estimatedDistanceM, unit)
          : format.duration(s.estimatedDurationS);
      case 'race':
      case 'tuneUp':
        return format.raceDistance(s.distanceM, unit);
      case 'strength':
        return format.minutes(s.minutes);
      case 'activity':
        return format.hoursMinutes(s.minutes * 60);
    }
  };

// A race the runner gave no name is named after its distance, so the distance is not repeated
export const namedByDistance = (s: Session): boolean => s.kind === 'race' && s.name === undefined;

// Whether a title of the name, and of the size unless the race is named by it, says how long the race
// is. In miles a standard race is only named: "10K". nameHasLength: whether the language's name for
// it does, in this unit
export const titleHasLength =
  (f: Format, nameHasLength: (race: RaceSession | TuneUpSession, unit: DistanceUnit) => boolean) =>
  (race: RaceSession | TuneUpSession, unit: DistanceUnit): boolean =>
    namedByDistance(race)
      ? nameHasLength(race, unit)
      : f.raceDistance(race.distanceM, unit) === f.distance(race.distanceM, unit);
