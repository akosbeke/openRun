import type {
  ActivityType,
  DistanceUnit,
  RunNameId,
  Session,
  StandardDistance,
  StrengthKind,
} from '@openrun/engine';
import type { Format } from '../format.js';
import { standardRace, tuneUpDistance } from '../namedDistances.js';
import { runNameFor, strengthWordFor } from '../wordFor.js';

// The names of sessions and activities inside a sentence, where the article and the adjectives change:
//   inForm(runNoun('easy'), 'your', 'accusative')       "deinen lockeren Lauf" (für …)
//   inForm(activityNounOf('hike'), 'your', 'dative')    "deiner Wanderung" (nach …, zu …)
//   inForm(runNoun('easy'), 'none', 'accusative')       "lockeren Lauf" (… kürzen)
//   title(runNoun('easy'))                              "Lockerer Lauf"
// The gender of each name is written in its table, never guessed. What the runner typed gets no
// article: sessionNoun puts it in quotes after a noun of ours, "deinen Wettkampf „Rund um Wien“".
// Weekdays need no table: "am Samstag", "auf Samstag", "seit Samstag".

export type Gender = 'masculine' | 'feminine' | 'neuter' | 'plural';
export type Case = 'nominative' | 'accusative' | 'dative';
// a: "ein", which a plural goes without
export type Determiner = 'the' | 'a' | 'your' | 'none';

export type Noun = {
  readonly gender: Gender;
  // Without their endings
  readonly adjectives?: readonly string[];
  readonly noun: string;
  // Where it differs from the noun, as in most plurals
  readonly dative?: string;
};

type Endings = Record<Case, Record<Gender, string>>;

const THE: Endings = {
  nominative: { masculine: 'der', feminine: 'die', neuter: 'das', plural: 'die' },
  accusative: { masculine: 'den', feminine: 'die', neuter: 'das', plural: 'die' },
  dative: { masculine: 'dem', feminine: 'der', neuter: 'dem', plural: 'den' },
};

// Of "ein" and "dein"
const A: Endings = {
  nominative: { masculine: '', feminine: 'e', neuter: '', plural: 'e' },
  accusative: { masculine: 'en', feminine: 'e', neuter: '', plural: 'e' },
  dative: { masculine: 'em', feminine: 'er', neuter: 'em', plural: 'en' },
};

// Of an adjective after no article, after "ein" or "dein", and after "der"
const ALONE: Endings = {
  nominative: { masculine: 'er', feminine: 'e', neuter: 'es', plural: 'e' },
  accusative: { masculine: 'en', feminine: 'e', neuter: 'es', plural: 'e' },
  dative: { masculine: 'em', feminine: 'er', neuter: 'em', plural: 'en' },
};
const AFTER_A: Endings = {
  nominative: { masculine: 'er', feminine: 'e', neuter: 'es', plural: 'en' },
  accusative: { masculine: 'en', feminine: 'e', neuter: 'es', plural: 'en' },
  dative: { masculine: 'en', feminine: 'en', neuter: 'en', plural: 'en' },
};
const AFTER_THE: Endings = {
  nominative: { masculine: 'e', feminine: 'e', neuter: 'e', plural: 'en' },
  accusative: { masculine: 'en', feminine: 'e', neuter: 'e', plural: 'en' },
  dative: { masculine: 'en', feminine: 'en', neuter: 'en', plural: 'en' },
};

export function inForm(name: Noun, determiner: Determiner, form: Case): string {
  const { gender, adjectives = [], noun, dative = noun } = name;
  const used = determiner === 'a' && gender === 'plural' ? 'none' : determiner;
  const [before, endings] = {
    the: [[THE[form][gender]], AFTER_THE] as const,
    a: [[`ein${A[form][gender]}`], AFTER_A] as const,
    your: [[`dein${A[form][gender]}`], AFTER_A] as const,
    none: [[], ALONE] as const,
  }[used];
  return [
    ...before,
    ...adjectives.map((adjective) => `${adjective}${endings[form][gender]}`),
    form === 'dative' ? dative : noun,
  ].join(' ');
}

export const capital = (text: string): string => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;

export const title = (name: Noun): string => capital(inForm(name, 'none', 'nominative'));

const RUN_NOUNS: Record<RunNameId, Noun> = {
  easy: { gender: 'masculine', adjectives: ['locker'], noun: 'Lauf' },
  'recovery-run': { gender: 'masculine', noun: 'Regenerationslauf' },
  'easy-strides': { gender: 'masculine', adjectives: ['locker'], noun: 'Lauf mit Steigerungen' },
  'fartlek-light': { gender: 'neuter', adjectives: ['leicht'], noun: 'Fahrtspiel' },
  'hill-sprints': { gender: 'plural', adjectives: ['kurz'], noun: 'Bergsprints' },
  'fartlek-structured': { gender: 'neuter', adjectives: ['strukturiert'], noun: 'Fahrtspiel' },
  'hill-repeats': { gender: 'plural', noun: 'Bergläufe', dative: 'Bergläufen' },
  'reps-200': { gender: 'plural', noun: '200er-Wiederholungen' },
  'reps-400': { gender: 'plural', noun: '400er-Wiederholungen' },
  'intervals-800': { gender: 'plural', noun: '800er-Intervalle', dative: '800er-Intervallen' },
  'intervals-1000': {
    gender: 'plural',
    noun: 'Kilometer-Intervalle',
    dative: 'Kilometer-Intervallen',
  },
  'intervals-1000m': { gender: 'plural', noun: '1000er-Intervalle', dative: '1000er-Intervallen' },
  'intervals-1200': { gender: 'plural', noun: '1200er-Intervalle', dative: '1200er-Intervallen' },
  'intervals-3min': {
    gender: 'plural',
    noun: 'Drei-Minuten-Intervalle',
    dative: 'Drei-Minuten-Intervallen',
  },
  pyramid: { gender: 'feminine', noun: 'Pyramide' },
  'cruise-1k': { gender: 'plural', noun: 'Schwellen-Kilometer', dative: 'Schwellen-Kilometern' },
  'cruise-1mi': { gender: 'plural', noun: 'Schwellen-Meilen' },
  'cruise-2k': {
    gender: 'plural',
    noun: 'Schwellenläufe über 2 km',
    dative: 'Schwellenläufen über 2 km',
  },
  'cruise-1.5mi': {
    gender: 'plural',
    noun: 'Schwellenläufe über 1,5 Meilen',
    dative: 'Schwellenläufen über 1,5 Meilen',
  },
  'tempo-continuous': { gender: 'masculine', noun: 'Tempodauerlauf am Stück' },
  'tempo-split': { gender: 'masculine', noun: 'Tempodauerlauf in Blöcken' },
  'threshold-speed': { gender: 'masculine', noun: 'Schwellenlauf mit Intervallen' },
  progression: { gender: 'masculine', adjectives: ['progressiv'], noun: 'Lauf' },
  'marathon-pace': { gender: 'masculine', noun: 'Lauf im Marathontempo' },
  'long-easy': { gender: 'masculine', adjectives: ['lang'], noun: 'Lauf' },
  'long-progressive': { gender: 'masculine', adjectives: ['progressiv', 'lang'], noun: 'Lauf' },
  'long-fast-finish': {
    gender: 'masculine',
    adjectives: ['lang'],
    noun: 'Lauf mit schnellem Ende',
  },
  'long-mp-blocks': {
    gender: 'masculine',
    adjectives: ['lang'],
    noun: 'Lauf mit Blöcken im Marathontempo',
  },
  'time-trial-5k': { gender: 'masculine', noun: 'Testlauf über 5 km' },
  sharpener: { gender: 'feminine', adjectives: ['kurz'], noun: 'Einheit in der Wettkampfwoche' },
  'run-walk': { gender: 'neuter', noun: 'Geh-Lauf-Training' },
  'easy-walk': { gender: 'masculine', adjectives: ['locker'], noun: 'Spaziergang' },
};

export const runNoun = (id: RunNameId): Noun => runNameFor(RUN_NOUNS, id);

// What the runner did, once: "deine Radfahrt", where the kind of activity is "Radfahren"
const ACTIVITY_NOUNS: Record<ActivityType, Noun> = {
  walk: { gender: 'masculine', noun: 'Spaziergang' },
  hike: { gender: 'feminine', noun: 'Wanderung' },
  cycle: { gender: 'feminine', noun: 'Radfahrt' },
  swim: { gender: 'feminine', noun: 'Schwimmeinheit' },
  row: { gender: 'feminine', noun: 'Rudereinheit' },
  elliptical: { gender: 'feminine', noun: 'Crosstrainer-Einheit' },
  stairs: { gender: 'neuter', noun: 'Treppentraining' },
  crossCountrySki: { gender: 'masculine', noun: 'Skilanglauf' },
  downhillSki: { gender: 'masculine', noun: 'Skitag' },
  snowboard: { gender: 'masculine', noun: 'Snowboardtag' },
  strength: { gender: 'neuter', noun: 'Krafttraining' },
  hiit: { gender: 'feminine', noun: 'HIIT-Einheit' },
  yoga: { gender: 'feminine', noun: 'Yoga-Einheit' },
  pilates: { gender: 'feminine', noun: 'Pilates-Einheit' },
  dance: { gender: 'neuter', noun: 'Tanztraining' },
  climbing: { gender: 'neuter', noun: 'Klettertraining' },
  paddle: { gender: 'feminine', noun: 'Paddeltour' },
  teamSport: { gender: 'neuter', noun: 'Teamspiel' },
  racketSport: { gender: 'feminine', noun: 'Schlägersport-Einheit' },
  other: { gender: 'feminine', noun: 'Aktivität' },
};

export const activityNounOf = (type: ActivityType = 'other'): Noun => ACTIVITY_NOUNS[type];

export const STRENGTH: Noun = { gender: 'neuter', noun: 'Krafttraining' };

const STRENGTH_NOUNS: Record<StrengthKind['type'], Noun> = {
  lower: { ...STRENGTH, noun: 'Krafttraining für den Unterkörper' },
  upper: { ...STRENGTH, noun: 'Krafttraining für den Oberkörper' },
  full: { ...STRENGTH, noun: 'Krafttraining für den ganzen Körper' },
  core: { ...STRENGTH, noun: 'Krafttraining für den Rumpf' },
};

// Also said without an ending: "Unterkörper, moderat"
export const INTENSITIES: Record<StrengthKind['intensity'], string> = {
  light: 'leicht',
  moderate: 'moderat',
  heavy: 'schwer',
};

export const strengthNoun = (type: StrengthKind['type']): Noun =>
  strengthWordFor(STRENGTH_NOUNS, type, 'type');

// "moderates Krafttraining für den Unterkörper"
export const strengthNounWithIntensity = ({ type, intensity }: StrengthKind): Noun => ({
  ...strengthNoun(type),
  adjectives: [strengthWordFor(INTENSITIES, intensity, 'intensity')],
});

type NamedRace = { readonly distanceM: number; readonly name?: string };

const RACE_NOUNS: Record<StandardDistance, string> = {
  '5k': 'Wettkampf über 5 km',
  '10k': 'Wettkampf über 10 km',
  half: 'Halbmarathon',
  marathon: 'Marathon',
};

const TUNE_UP_NOUNS: Record<StandardDistance | 'mile', string> = {
  mile: 'Vorbereitungswettkampf über 1 Meile',
  '5k': 'Vorbereitungswettkampf über 5 km',
  '10k': 'Vorbereitungswettkampf über 10 km',
  half: 'Vorbereitungswettkampf im Halbmarathon',
  marathon: 'Vorbereitungswettkampf im Marathon',
};

// The nouns that can hold a distance or a name the runner typed
export function sessionNouns(f: Format) {
  const raceNoun = ({ distanceM, name }: NamedRace, unit: DistanceUnit): Noun => {
    const race = standardRace(distanceM);
    const noun = race ? RACE_NOUNS[race] : `Wettkampf über ${f.distance(distanceM, unit)}`;
    return { gender: 'masculine', noun: name === undefined ? noun : `Wettkampf „${name}“` };
  };

  const tuneUpNoun = ({ distanceM, name }: NamedRace, unit: DistanceUnit): Noun => {
    const race = tuneUpDistance(distanceM);
    const noun = race
      ? TUNE_UP_NOUNS[race]
      : `Vorbereitungswettkampf über ${f.distance(distanceM, unit)}`;
    return {
      gender: 'masculine',
      noun: name === undefined ? noun : `Vorbereitungswettkampf „${name}“`,
    };
  };

  const sessionNoun = (s: Session, unit: DistanceUnit): Noun => {
    switch (s.kind) {
      case 'run':
        return runNoun(s.nameId);
      case 'race':
        return raceNoun(s, unit);
      case 'tuneUp':
        return tuneUpNoun(s, unit);
      case 'strength':
        return STRENGTH;
      case 'activity':
        return activityNounOf(s.type);
    }
  };

  return { raceNoun, tuneUpNoun, sessionNoun };
}
