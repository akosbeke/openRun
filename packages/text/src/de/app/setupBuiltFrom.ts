import { distanceMetres } from '@plansays/engine';
import type {
  DistanceUnit,
  IsoDate,
  PlanRequest,
  StrengthPrefs,
  Style,
  Weekday,
} from '@plansays/engine';
import { factLine, resultDistance, typedDistance as typedDistanceIn } from '../../answers.js';
import type { Format } from '../../format.js';
import { listIn } from '../../list.js';
import { pluralIn } from '../../plural.js';
import type { Text } from '../../text.js';
import { DISTANCE_TITLES } from '../distances.js';
import { inForm, sessionNouns } from '../grammar.js';

type Race = Extract<PlanRequest, { kind: 'race' }>['race'];

const COURSE: Record<Race['elevation'], string> = {
  flat: 'flache Strecke',
  rolling: 'wellige Strecke',
  hilly: 'hügelige Strecke',
};

const FOCUS: Record<StrengthPrefs['focus'], string> = {
  running: 'Kraft fürs Laufen',
  overall: 'allgemeine Kraft',
};

const EQUIPMENT: Record<StrengthPrefs['equipment'], string> = {
  gym: 'Fitnessstudio',
  dumbbells: 'Kurzhanteln zu Hause',
  none: 'ohne Geräte',
};

const LEG_DAY: Record<StrengthPrefs['legDay'], string> = {
  withHardRuns: 'Beine an Tagen mit harten Läufen',
  separate: 'Beine an eigenen Tagen',
};

const VOLUME: Record<Style['volume'], string> = {
  steady: 'gleichmäßiger Umfang',
  progressive: 'steigender Umfang',
};

const DIFFICULTY: Record<Style['difficulty'], string> = {
  comfortable: 'angenehme Einheiten',
  balanced: 'ausgewogene Einheiten',
  challenging: 'fordernde Einheiten',
};

const plural = pluralIn('de');
const list = listIn('de');

// What a plan is built from: a line of facts for the answers of each step. A short date ends with a
// full stop of its own, so none stands at the end of a line
export function builtFromText(f: Format): Text['setup']['builtFrom'] {
  const { raceNoun } = sessionNouns(f);
  const day = (date: IsoDate) => f.date(date, 'weekdayShort');
  const days = (picked: readonly Weekday[]) => list(picked.map((d) => f.weekday(d, 'short')));
  const distance = (d: Race['distance'], unit: DistanceUnit) =>
    typeof d === 'string' ? DISTANCE_TITLES[d] : f.distance(d.customM, unit);
  const typedDistance = typedDistanceIn(f);

  return {
    race: ({ name, distance: d, date, elevation }, unit) => {
      const line = factLine([`${distance(d, unit)} am ${day(date)}`, COURSE[elevation]]);
      return name === undefined ? line : `${name}: ${line}`;
    },
    base: ({ ceilingKm, weeks }, unit) =>
      factLine([
        `Grundlagenaufbau bis ${typedDistance(ceilingKm, unit)} pro Woche`,
        weeks === undefined
          ? 'ohne Enddatum'
          : plural(weeks, { one: `${weeks} Woche lang`, other: `${weeks} Wochen lang` }),
      ]),
    recovery: ({ distance: d, date }, unit) => {
      const race = inForm(raceNoun({ distanceM: distanceMetres(d) }, unit), 'a', 'dative');
      return factLine([`Regeneration nach ${race} (${day(date)})`]);
    },
    you: ({ level, age, injuryHistory }) =>
      factLine([
        `Niveau ${level}`,
        ...(age === undefined ? [] : [`${age} Jahre alt`]),
        `${injuryHistory ? 'Verletzung' : 'keine Verletzung'} in den letzten 12 Monaten`,
      ]),
    week: ({ runsPerWeek: n, availableDays, longRunDay }) => {
      const runs = plural(n, { one: `${n} Lauf pro Woche`, other: `${n} Läufe pro Woche` });
      const longRun = `langer Lauf am ${f.weekday(longRunDay, 'short')}`;
      return factLine(
        availableDays.length > n
          ? [runs, longRun, `mögliche Lauftage: ${days(availableDays)}`]
          : [`${runs} am ${days(availableDays)}`, longRun],
      );
    },
    fitness: ({ results, weeklyVolumeKm, longestRunKm }, unit) =>
      factLine([
        ...(results.length === 0
          ? ['keine aktuelle Zeit']
          : results.map(
              ({ distanceM, timeS, date }) =>
                `${distance(resultDistance(distanceM), unit)} in ${f.raceTime(timeS)} (${f.date(date, 'short')})`,
            )),
        ...(weeklyVolumeKm === undefined
          ? []
          : [`${typedDistance(weeklyVolumeKm, unit)} pro Woche`]),
        ...(longestRunKm === undefined
          ? []
          : [`längster Lauf ${typedDistance(longestRunKm, unit)}`]),
      ]),
    runWalk: (minutes) =>
      factLine([
        'Laufen und Gehen',
        minutes === 0
          ? 'du kannst noch nicht ohne Pause laufen'
          : `du kannst ${f.minutes(minutes)} ohne Pause laufen`,
      ]),
    start: (date) => factLine([`Start am ${f.date(date, 'full')}`]),
    strength: (s) => {
      if (!s.enabled) return 'Kein Krafttraining.';
      const n = s.sessionsPerWeek;
      const sessions = plural(n, {
        one: `${n} Krafteinheit pro Woche`,
        other: `${n} Krafteinheiten pro Woche`,
      });
      const choice = s.availableDays.length > n;
      return factLine([
        choice ? sessions : `${sessions} am ${days(s.availableDays)}`,
        f.minutes(s.minutes),
        FOCUS[s.focus],
        EQUIPMENT[s.equipment],
        LEG_DAY[s.legDay],
        ...(choice ? [`mögliche Krafttage: ${days(s.availableDays)}`] : []),
      ]);
    },
    style: ({ volume, difficulty }) => factLine([VOLUME[volume], DIFFICULTY[difficulty]]),
  };
}
