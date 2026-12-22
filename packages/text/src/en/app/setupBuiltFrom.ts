import { STANDARD_DISTANCES, distanceMetres, metresPer } from '@openrun/engine';
import type {
  Distance,
  DistanceUnit,
  Fitness,
  IsoDate,
  PlanRequest,
  RaceResult,
  Runner,
  StrengthPrefs,
  Style,
  Weekday,
} from '@openrun/engine';
import type { Format } from '../../format.js';
import type { List } from '../../list.js';
import type { Plural } from '../../plural.js';
import { DISTANCES_IN_SENTENCE } from '../distances.js';
import { withArticle } from './fragments.js';

type Race = Extract<PlanRequest, { kind: 'race' }>['race'];
type Base = Extract<PlanRequest, { kind: 'base' }>['base'];
type Recovery = Extract<PlanRequest, { kind: 'recovery' }>['recoveringFrom'];

const COURSE: Record<Race['elevation'], string> = {
  flat: 'flat course',
  rolling: 'rolling course',
  hilly: 'hilly course',
};

const FOCUS: Record<StrengthPrefs['focus'], string> = {
  running: 'strength for running',
  overall: 'overall strength',
};

const EQUIPMENT: Record<StrengthPrefs['equipment'], string> = {
  gym: 'gym',
  dumbbells: 'dumbbells at home',
  none: 'no equipment',
};

const LEG_DAY: Record<StrengthPrefs['legDay'], string> = {
  withHardRuns: 'legs with hard runs',
  separate: 'legs on separate days',
};

const VOLUME: Record<Style['volume'], string> = {
  steady: 'steady volume',
  progressive: 'progressive volume',
};

const DIFFICULTY: Record<Style['difficulty'], string> = {
  comfortable: 'comfortable sessions',
  balanced: 'balanced sessions',
  challenging: 'challenging sessions',
};

// "Level 4, age 35, no injuries in the last year."
function factLine(facts: readonly string[]): string {
  const line = facts.join(', ');
  return `${line.charAt(0).toUpperCase()}${line.slice(1)}.`;
}

// What a plan is built from: a line of facts for the answers of each step
export function builtFromText(f: Format, plural: Plural, list: List) {
  const day = (date: IsoDate) => f.date(date, 'weekdayShort');
  const days = (on: readonly Weekday[]) => list(on.map((d) => f.weekday(d, 'short')));
  const distance = (d: Distance, unit: DistanceUnit) =>
    typeof d === 'string' ? DISTANCES_IN_SENTENCE[d] : f.distance(d.customM, unit);
  // As the runner typed it, to two decimals
  const typedDistance = (km: number, unit: DistanceUnit) =>
    f.measure(f.trimmed((km * 1000) / metresPer(unit), 2), unit);
  const result = ({ distanceM, timeS, date }: RaceResult, unit: DistanceUnit) => {
    const race = STANDARD_DISTANCES.find((d) => distanceMetres(d) === distanceM);
    return `${distance(race ?? { customM: distanceM }, unit)} in ${f.raceTime(timeS)} on ${f.date(date, 'short')}`;
  };

  return {
    race: ({ name, distance: d, date, elevation }: Race, unit: DistanceUnit): string => {
      const line = factLine([`${distance(d, unit)} on ${day(date)}`, COURSE[elevation]]);
      return name === undefined ? line : `${name}: ${line}`;
    },
    base: ({ ceilingKm, weeks }: Base, unit: DistanceUnit): string =>
      factLine([
        `base building up to ${typedDistance(ceilingKm, unit)} a week`,
        weeks === undefined
          ? 'open-ended'
          : plural(weeks, { one: `for ${weeks} week`, other: `for ${weeks} weeks` }),
      ]),
    recovery: ({ distance: d, date }: Recovery, unit: DistanceUnit): string => {
      const raced = typeof d === 'string' ? distance(d, unit) : `${distance(d, unit)} race`;
      return factLine([`recovering from ${withArticle(raced)} on ${day(date)}`]);
    },
    you: ({ level, age, injuryHistory }: Runner): string =>
      factLine([
        `level ${level}`,
        ...(age === undefined ? [] : [`age ${age}`]),
        injuryHistory ? 'injured in the last year' : 'no injuries in the last year',
      ]),
    week: ({ runsPerWeek: n, availableDays, longRunDay }: Runner): string => {
      const which = availableDays.length > n ? 'from' : 'on';
      return factLine([
        plural(n, {
          one: `${n} run a week ${which} ${days(availableDays)}`,
          other: `${n} runs a week ${which} ${days(availableDays)}`,
        }),
        `long run on ${f.weekday(longRunDay, 'short')}`,
      ]);
    },
    fitness: ({ results, weeklyVolumeKm, longestRunKm }: Fitness, unit: DistanceUnit): string =>
      factLine([
        ...(results.length === 0 ? ['no recent time'] : results.map((r) => result(r, unit))),
        ...(weeklyVolumeKm === undefined ? [] : [`${typedDistance(weeklyVolumeKm, unit)} a week`]),
        ...(longestRunKm === undefined ? [] : [`longest run ${typedDistance(longestRunKm, unit)}`]),
      ]),
    // minutes: the runner can run without stopping
    runWalk: (minutes: number): string =>
      factLine([
        'run/walk',
        minutes === 0
          ? 'starting before you can run without stopping'
          : `you can run ${f.minutes(minutes)} without stopping`,
      ]),
    start: (date: IsoDate): string => factLine([`starts ${day(date)}`]),
    strength: (s: StrengthPrefs): string => {
      if (!s.enabled) return 'No strength training.';
      const n = s.sessionsPerWeek;
      return factLine([
        plural(n, {
          one: `${n} strength session a week on ${days(s.availableDays)}`,
          other: `${n} strength sessions a week on ${days(s.availableDays)}`,
        }),
        f.minutes(s.minutes),
        FOCUS[s.focus],
        EQUIPMENT[s.equipment],
        LEG_DAY[s.legDay],
      ]);
    },
    style: ({ volume, difficulty }: Style): string =>
      factLine([VOLUME[volume], DIFFICULTY[difficulty]]),
  };
}
