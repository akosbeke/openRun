import type {
  Distance,
  DistanceUnit,
  IsoDate,
  PlanRequest,
  StrengthPrefs,
  Style,
  Weekday,
} from '@plansays/engine';
import { factLine, resultDistance, typedDistance as typedDistanceIn } from '../../answers.js';
import type { Format } from '../../format.js';
import type { List } from '../../list.js';
import type { Text } from '../../text.js';
import { DISTANCES_IN_SENTENCE } from '../distances.js';
import { article, onDay, withEnding } from '../grammar.js';

type Race = Extract<PlanRequest, { kind: 'race' }>['race'];

const COURSE: Record<Race['elevation'], string> = {
  flat: 'sík pályán',
  rolling: 'hullámos pályán',
  hilly: 'dombos pályán',
};

const FOCUS: Record<StrengthPrefs['focus'], string> = {
  running: 'erősítés futáshoz',
  overall: 'általános erősítés',
};

const EQUIPMENT: Record<StrengthPrefs['equipment'], string> = {
  gym: 'konditerem',
  dumbbells: 'kézisúlyzó otthon',
  none: 'eszköz nélkül',
};

const LEG_DAY: Record<StrengthPrefs['legDay'], string> = {
  withHardRuns: 'lábnap a kemény futások napján',
  separate: 'lábnap külön napon',
};

const VOLUME: Record<Style['volume'], string> = {
  steady: 'heti táv: egyenletes',
  progressive: 'heti táv: növekvő',
};

const DIFFICULTY: Record<Style['difficulty'], string> = {
  comfortable: 'nehézség: kényelmes',
  balanced: 'nehézség: kiegyensúlyozott',
  challenging: 'nehézség: kemény',
};

// What a plan is built from: a line of facts for the answers of each step
export function builtFromText(f: Format, list: List): Text['setup']['builtFrom'] {
  // "nov. 23-án, hétfőn"
  const on = (date: IsoDate) =>
    `${onDay(f.date(date, 'short'))}, ${onDay(f.date(date, 'dayName'))}`;
  const days = (picked: readonly Weekday[]) => list(picked.map((d) => f.weekday(d, 'long')));
  const onDays = (picked: readonly Weekday[]) =>
    list(picked.map((d) => onDay(f.weekday(d, 'long'))));
  const distance = (d: Distance, unit: DistanceUnit) =>
    typeof d === 'string' ? DISTANCES_IN_SENTENCE[d] : f.distance(d.customM, unit);
  const typedDistance = typedDistanceIn(f);
  // "félmaraton", "10 km-es verseny"
  const raced = (d: Distance, unit: DistanceUnit) =>
    d === 'half' || d === 'marathon'
      ? DISTANCES_IN_SENTENCE[d]
      : `${withEnding(distance(d, unit), '-s')} verseny`;

  return {
    race: ({ name, distance: d, date, elevation }, unit) => {
      const line = `${distance(d, unit)} ${on(date)}, ${COURSE[elevation]}`;
      // No capital after the name
      return name === undefined ? factLine([line]) : `${name}: ${line}.`;
    },
    base: ({ ceilingKm, weeks }, unit) =>
      factLine([
        'alapozás',
        `legfeljebb heti ${typedDistance(ceilingKm, unit)}`,
        weeks === undefined ? 'határozatlan ideig' : `${weeks} hét`,
      ]),
    recovery: ({ distance: d, date }, unit) => {
      const race = raced(d, unit);
      return factLine([
        `regeneráció ${article(race)} ${race} után (${f.date(date, 'dayNameShort')})`,
      ]);
    },
    you: ({ level, age, injuryHistory }) =>
      factLine([
        `${level}. szint`,
        ...(age === undefined ? [] : [`${age} éves`]),
        `${injuryHistory ? 'volt' : 'nem volt'} sérülésed az elmúlt egy évben`,
      ]),
    week: ({ runsPerWeek, availableDays, longRunDay }) => {
      const runs = `heti ${runsPerWeek} futás`;
      const longRun = `a hosszú futás ${onDay(f.weekday(longRunDay, 'long'))}`;
      return factLine(
        availableDays.length > runsPerWeek
          ? [runs, longRun, `lehetséges futónapok: ${days(availableDays)}`]
          : [`${runs} ${onDays(availableDays)}`, longRun],
      );
    },
    fitness: ({ results, weeklyVolumeKm, longestRunKm }, unit) =>
      factLine([
        ...(results.length === 0
          ? ['nincs friss eredmény']
          : results.map(
              ({ distanceM, timeS, date }) =>
                `${distance(resultDistance(distanceM), unit)}: ${f.raceTime(timeS)} (${f.date(date, 'short')})`,
            )),
        ...(weeklyVolumeKm === undefined ? [] : [`heti ${typedDistance(weeklyVolumeKm, unit)}`]),
        ...(longestRunKm === undefined
          ? []
          : [`leghosszabb futás: ${typedDistance(longestRunKm, unit)}`]),
      ]),
    runWalk: (minutes) =>
      factLine([
        'futás-séta',
        minutes === 0
          ? 'még nem tudsz megállás nélkül futni'
          : `${withEnding(f.minutes(minutes), '-t')} tudsz megállás nélkül futni`,
      ]),
    start: (date) => factLine([`kezdés ${on(date)}`]),
    strength: (s) => {
      if (!s.enabled) return 'Erősítés nélkül.';
      const sessions = `heti ${s.sessionsPerWeek} erősítés`;
      const choice = s.availableDays.length > s.sessionsPerWeek;
      return factLine([
        choice ? sessions : `${sessions} ${onDays(s.availableDays)}`,
        f.minutes(s.minutes),
        FOCUS[s.focus],
        EQUIPMENT[s.equipment],
        LEG_DAY[s.legDay],
        ...(choice ? [`lehetséges erősítőnapok: ${days(s.availableDays)}`] : []),
      ]);
    },
    style: ({ volume, difficulty }) => factLine([VOLUME[volume], DIFFICULTY[difficulty]]),
  };
}
