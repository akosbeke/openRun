import type { DistanceUnit, IsoDate, PaceCheck, PaceSession } from '@openrun/engine';
import type { FitnessSource } from '../../codes.js';
import type { ChangeText } from '../../en/changes.js';
import type { Format } from '../../format.js';
import { raceNear } from '../../namedDistances.js';
import { speedRange } from '../../repSpeeds.js';
import type { Text } from '../../text.js';
import { DISTANCES_IN_SENTENCE } from '../distances.js';
import { distanceNames } from '../names.js';

const STATUSES: Record<Exclude<PaceCheck['status'], 'noData'>, string> = {
  onTarget: 'Jó tempóban futsz',
  runningFast: 'A célnál gyorsabban futsz',
  struggling: 'Nehezen tartod a tempót',
};

const SESSION_KINDS: Record<PaceSession['kind'], string> = {
  speed: 'Gyorsasági',
  long: 'Hosszú',
};

const NOT_COUNTED: Record<NonNullable<PaceSession['conditions']>, string> = {
  heat: 'Meleg nap: nem számít bele',
  altitude: 'Magaslaton: nem számít bele',
  both: 'Meleg és magaslat: nem számít bele',
};

const ESTIMATED = 'Becsült 10 km';

// The page of the estimated race times, and where today's fitness comes from
export function fitnessText(f: Format, change: ChangeText): Text['progress']['fitness'] {
  const { tuneUpName } = distanceNames(f);
  const day = (date: IsoDate) => f.date(date, 'short');
  const distance = (metres: number, unit: DistanceUnit): string => {
    const race = raceNear(metres);
    return race ? DISTANCES_IN_SENTENCE[race] : f.distance(metres, unit);
  };

  // As it goes on in a sentence
  const basedOn = (source: FitnessSource, unit: DistanceUnit): string => {
    switch (source.from) {
      case 'level':
        return 'a szinted alapján';
      case 'timeTrial':
        return `a felmérő futásod alapján, ${day(source.date)}`;
      case 'training':
        return `az edzéseid alapján, ${day(source.date)}`;
      case 'tuneUp': {
        const { race, inPlan } = source;
        const name = inPlan ? tuneUpName(race, unit) : distance(race.distanceM, unit);
        return `a versenyed alapján: ${name}, ${day(race.date)}`;
      }
      case 'entered': {
        const { distanceM, date } = source.race;
        return `a megadott időd alapján: ${distance(distanceM, unit)}, ${day(date)}`;
      }
    }
  };

  return {
    ifRacedToday: 'Ha ma versenyeznél',
    note: 'Az időket ugyanabból az edzettségből számoljuk, mint a terved tempóit. A valódi időd attól is függ, mennyit adsz bele aznap, és milyen az idő.',
    estimated: ESTIMATED,
    fasterIsHigher: 'Feljebb: gyorsabb',
    whatChanged: 'Mitől változott?',
    rebuilt:
      'A korábbi edzettségi előzményeidet nem sikerült beolvasni, ezért a terveid alapján újra kiszámoltuk őket.',
    none: 'Itt látod majd az edzettségedet, ha lesz egy terved tempókkal.',

    source: (source, use, unit) => {
      const text = basedOn(source, unit);
      return use === 'ownLine' ? `A${text.slice(1)}` : text;
    },
    timeTrialCheck: (date) => `Következő ellenőrzés: felmérő futás, ${day(date)}`,

    tenKChange: (fasterS, since) =>
      fasterS > 0
        ? `10 km-en ${f.raceTime(fasterS)} javulás ${day(since)} óta`
        : `10 km-en ${f.raceTime(-fasterS)} romlás ${day(since)} óta`,
    trend: (steps) =>
      `${ESTIMATED}: ${steps.map((s) => `${f.raceTime(s.timeS)} (${day(s.date)})`).join(', ')}`,

    cause: (cause, context) => {
      switch (cause.kind) {
        case 'plan':
          return cause.planKind === 'recovery' ? 'Regeneráció kezdete' : 'Terv kezdete';
        case 'change':
          return change(cause.note, context);
        case 'raceResult':
          return 'Versenyeredmény';
      }
    },
    basis: (basis, unit) => {
      if (!basis) return 'A szinted alapján becsülve';
      const { distanceM, timeS, source } = basis;
      const result = `${distance(distanceM, unit)}, ${f.raceTime(timeS)}`;
      if (source === undefined) return `Általad megadott idő: ${result}`;
      switch (source) {
        case 'timeTrial':
          return `Felmérő futás: ${result}`;
        case 'tuneUp':
          return `Verseny: ${result}`;
        case 'training':
          return `Az edzéseid alapján: ${result}`;
      }
    },
  };
}

// The page that checks the runs against the paces of the plan
export function paceCheckText(f: Format): Text['progress']['paceCheck'] {
  const day = (date: IsoDate) => f.date(date, 'short');
  const speeds = speedRange(f);

  return {
    title: 'Tempóellenőrzés',
    byEffort: 'Ebben a tervben az intenzitás számít, nem a tempó, ezért nincs tempóellenőrzés.',
    status: STATUSES,
    noData: (since) => `Nincs céltempós futás ${day(since)} óta`,
    since: (date) => `${day(date)} óta`,
    sessions: 'Edzések',
    kind: SESSION_KINDS,
    noneLogged: 'Még nincs naplózott edzés.',
    legend: 'A színes sáv a céltartomány. Feljebb: gyorsabb.',
    notCounted: (date, conditions) => `${day(date)} · ${NOT_COUNTED[conditions]}`,
    noPaces: (date) => `${day(date)} · nincs megadva az ismétlések tempója`,

    chart: 'Az ismétlések sebessége a céltartományhoz képest',
    // Under a narrow column of the chart
    effort: (effort) => `${effort}/10`,
    session: ({ date, effort, fastestKph, slowestKph }, { minKph, maxKph }, unit) => {
      const rated =
        effort === undefined ? 'nincs megadva intenzitás' : `${effort}/10-es intenzitás`;
      return `${day(date)}, ${rated}: ${speeds(slowestKph, fastestKph, unit)}, a céltartomány ${speeds(minKph, maxKph, unit)}`;
    },
  };
}
