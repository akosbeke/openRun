import type { DistanceUnit, IsoDate, PaceCheck, PaceSession } from '@plansays/engine';
import type { FitnessSource } from '../../codes.js';
import type { ChangeText } from '../../en/changes.js';
import type { Format } from '../../format.js';
import { nameOrDistance } from '../../namedDistances.js';
import { speedRange } from '../../repSpeeds.js';
import type { Text } from '../../text.js';
import { DISTANCE_TITLES } from '../distances.js';
import { capital, inForm, sessionNouns } from '../grammar.js';

const STATUSES: Record<Exclude<PaceCheck['status'], 'noData'>, string> = {
  onTarget: 'Im Zielbereich',
  runningFast: 'Schneller als geplant',
  struggling: 'Es fällt dir schwer',
};

const SESSION_KINDS: Record<PaceSession['kind'], string> = { speed: 'Tempo', long: 'Lang' };

const NOT_COUNTED: Record<NonNullable<PaceSession['conditions']>, string> = {
  heat: 'Heißer Tag: zählt nicht',
  altitude: 'In der Höhe: zählt nicht',
  both: 'Hitze und Höhe: zählt nicht',
};

const ESTIMATED = 'Prognose über 10 km';

// The page of the estimated race times, and where today's fitness comes from
export function fitnessText(f: Format, change: ChangeText): Text['progress']['fitness'] {
  const { raceNoun, tuneUpNoun } = sessionNouns(f);
  const day = (date: IsoDate) => f.date(date, 'short');
  const distance = nameOrDistance(f, DISTANCE_TITLES);

  // As it goes on in a sentence
  const from = (source: FitnessSource, unit: DistanceUnit): string => {
    switch (source.from) {
      case 'level':
        return 'aus deinem Niveau';
      case 'timeTrial':
        return `aus deinem Testlauf, ${day(source.date)}`;
      case 'training':
        return `aus deinem Training, ${day(source.date)}`;
      case 'tuneUp': {
        const { race, inPlan } = source;
        const noun = inPlan
          ? tuneUpNoun(race, unit)
          : raceNoun({ distanceM: race.distanceM }, unit);
        return `aus ${inForm(noun, 'your', 'dative')}, ${day(race.date)}`;
      }
      case 'entered': {
        const { distanceM, date } = source.race;
        return `aus der Zeit, die du eingegeben hast: ${distance(distanceM, unit)}, ${day(date)}`;
      }
    }
  };

  return {
    ifRacedToday: 'Bei einem Wettkampf heute',
    note: 'Diese Zeiten beruhen auf derselben Form wie die Paces in deinem Plan. Welche Zeit du wirklich läufst, hängt auch von deinem Einsatz und vom Wetter an dem Tag ab.',
    estimated: ESTIMATED,
    fasterIsHigher: 'Höher ist schneller',
    whatChanged: 'Was sie verändert hat',
    rebuilt:
      'Dein früherer Formverlauf ließ sich nicht lesen und wurde deshalb aus deinen Plänen neu erstellt.',
    none: 'Deine Form erscheint hier, sobald du einen Plan mit Paces hast.',

    source: (source, use, unit) => {
      const text = from(source, unit);
      return use === 'ownLine' ? capital(text) : text;
    },
    timeTrialCheck: (date) => `Der Testlauf am ${day(date)} überprüft das`,

    tenKChange: (fasterS, since) =>
      fasterS > 0
        ? `10 km: ${f.raceTime(fasterS)} schneller als am ${day(since)}`
        : `10 km: ${f.raceTime(-fasterS)} langsamer als am ${day(since)}`,
    trend: (steps) =>
      `${ESTIMATED}: ${steps.map((s) => `${f.raceTime(s.timeS)} am ${day(s.date)}`).join(', ')}`,

    cause: (cause, context) => {
      switch (cause.kind) {
        case 'plan':
          return cause.planKind === 'recovery' ? 'Regeneration begonnen' : 'Plan gestartet';
        case 'change':
          return change(cause.note, context);
        case 'raceResult':
          return 'Wettkampfergebnis';
      }
    },
    basis: (basis, unit) => {
      if (!basis) return 'Aus deinem Niveau geschätzt';
      const { distanceM, timeS, source } = basis;
      const result = `${distance(distanceM, unit)} in ${f.raceTime(timeS)}`;
      if (source === undefined) return `${result}, von dir eingegeben`;
      switch (source) {
        case 'timeTrial':
          return `Testlauf: ${result}`;
        case 'tuneUp':
          return `Wettkampf: ${result}`;
        case 'training':
          return `Aus deinem Training: ${result}`;
      }
    },
  };
}

// The page that checks the runs against the paces of the plan
export function paceCheckText(f: Format): Text['progress']['paceCheck'] {
  const day = (date: IsoDate) => f.date(date, 'short');
  const speeds = speedRange(f);

  return {
    title: 'Pace-Check',
    byEffort: 'In diesem Plan läufst du nach Intensität, deshalb gibt es keinen Pace-Check.',
    status: STATUSES,
    noData: (since) => `Keine Läufe mit Pace-Vorgabe seit ${day(since)}`,
    since: (date) => `Seit ${day(date)}`,
    sessions: 'Einheiten',
    kind: SESSION_KINDS,
    noneLogged: 'Noch nichts eingetragen.',
    legend: 'Grau hinterlegt: der Zielbereich. Höher ist schneller.',
    notCounted: (date, conditions) => `${day(date)} · ${NOT_COUNTED[conditions]}`,
    noPaces: (date) => `${day(date)} · keine Paces der Wiederholungen`,

    chart: 'Geschwindigkeit der Wiederholungen im Vergleich zum Zielbereich',
    // Under a narrow column of the chart
    effort: (effort) => `${effort}/10`,
    session: ({ date, effort, fastestKph, slowestKph }, { minKph, maxKph }, unit) => {
      const rated = effort === undefined ? 'ohne Anstrengungswert' : `Anstrengung ${effort}`;
      return `${day(date)}, ${rated}: ${speeds(slowestKph, fastestKph, unit)}, Zielbereich ${speeds(minKph, maxKph, unit)}`;
    },
  };
}
