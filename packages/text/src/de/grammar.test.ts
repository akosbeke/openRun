import { ACTIVITY_TYPES, InvalidRequestError, RUN_NAME_IDS } from '@openrun/engine';
import type {
  ActivityType,
  RaceSession,
  RunNameId,
  Session,
  StrengthKind,
  TuneUpSession,
} from '@openrun/engine';
import { germanFormat } from './format.js';
import {
  activityNounOf,
  inForm,
  runNoun,
  sessionNouns,
  strengthNoun,
  strengthNounWithIntensity,
  title,
} from './grammar.js';
import type { Noun } from './grammar.js';

const { raceNoun, tuneUpNoun, sessionNoun } = sessionNouns(germanFormat());

// Each as a sentence takes it: "___ steht an", "Trag ___ ein", "nach ___"
type Forms = [the: string, yourAccusative: string, yourDative: string];
const formsOf = (noun: Noun): Forms => [
  inForm(noun, 'the', 'nominative'),
  inForm(noun, 'your', 'accusative'),
  inForm(noun, 'your', 'dative'),
];

describe('a noun with an adjective in every form', () => {
  it.each<[RunNameId, the: string[], a: string[], your: string[], none: string[]]>([
    [
      'easy',
      ['der lockere Lauf', 'den lockeren Lauf', 'dem lockeren Lauf'],
      ['ein lockerer Lauf', 'einen lockeren Lauf', 'einem lockeren Lauf'],
      ['dein lockerer Lauf', 'deinen lockeren Lauf', 'deinem lockeren Lauf'],
      ['lockerer Lauf', 'lockeren Lauf', 'lockerem Lauf'],
    ],
    [
      'sharpener',
      [
        'die kurze Einheit in der Wettkampfwoche',
        'die kurze Einheit in der Wettkampfwoche',
        'der kurzen Einheit in der Wettkampfwoche',
      ],
      [
        'eine kurze Einheit in der Wettkampfwoche',
        'eine kurze Einheit in der Wettkampfwoche',
        'einer kurzen Einheit in der Wettkampfwoche',
      ],
      [
        'deine kurze Einheit in der Wettkampfwoche',
        'deine kurze Einheit in der Wettkampfwoche',
        'deiner kurzen Einheit in der Wettkampfwoche',
      ],
      [
        'kurze Einheit in der Wettkampfwoche',
        'kurze Einheit in der Wettkampfwoche',
        'kurzer Einheit in der Wettkampfwoche',
      ],
    ],
    [
      'fartlek-light',
      ['das leichte Fahrtspiel', 'das leichte Fahrtspiel', 'dem leichten Fahrtspiel'],
      ['ein leichtes Fahrtspiel', 'ein leichtes Fahrtspiel', 'einem leichten Fahrtspiel'],
      ['dein leichtes Fahrtspiel', 'dein leichtes Fahrtspiel', 'deinem leichten Fahrtspiel'],
      ['leichtes Fahrtspiel', 'leichtes Fahrtspiel', 'leichtem Fahrtspiel'],
    ],
    [
      'hill-sprints',
      ['die kurzen Bergsprints', 'die kurzen Bergsprints', 'den kurzen Bergsprints'],
      ['kurze Bergsprints', 'kurze Bergsprints', 'kurzen Bergsprints'],
      ['deine kurzen Bergsprints', 'deine kurzen Bergsprints', 'deinen kurzen Bergsprints'],
      ['kurze Bergsprints', 'kurze Bergsprints', 'kurzen Bergsprints'],
    ],
  ])('%s', (id, the, a, your, none) => {
    const all = (determiner: 'the' | 'a' | 'your' | 'none') =>
      (['nominative', 'accusative', 'dative'] as const).map((form) =>
        inForm(runNoun(id), determiner, form),
      );
    expect([all('the'), all('a'), all('your'), all('none')]).toEqual([the, a, your, none]);
  });
});

describe('session names in a sentence', () => {
  const RUNS: Record<RunNameId, Forms> = {
    easy: ['der lockere Lauf', 'deinen lockeren Lauf', 'deinem lockeren Lauf'],
    'recovery-run': [
      'der Regenerationslauf',
      'deinen Regenerationslauf',
      'deinem Regenerationslauf',
    ],
    'easy-strides': [
      'der lockere Lauf mit Steigerungen',
      'deinen lockeren Lauf mit Steigerungen',
      'deinem lockeren Lauf mit Steigerungen',
    ],
    'fartlek-light': [
      'das leichte Fahrtspiel',
      'dein leichtes Fahrtspiel',
      'deinem leichten Fahrtspiel',
    ],
    'hill-sprints': [
      'die kurzen Bergsprints',
      'deine kurzen Bergsprints',
      'deinen kurzen Bergsprints',
    ],
    'fartlek-structured': [
      'das strukturierte Fahrtspiel',
      'dein strukturiertes Fahrtspiel',
      'deinem strukturierten Fahrtspiel',
    ],
    'hill-repeats': ['die Bergläufe', 'deine Bergläufe', 'deinen Bergläufen'],
    'reps-200': [
      'die 200er-Wiederholungen',
      'deine 200er-Wiederholungen',
      'deinen 200er-Wiederholungen',
    ],
    'reps-400': [
      'die 400er-Wiederholungen',
      'deine 400er-Wiederholungen',
      'deinen 400er-Wiederholungen',
    ],
    'intervals-800': ['die 800er-Intervalle', 'deine 800er-Intervalle', 'deinen 800er-Intervallen'],
    'intervals-1000': [
      'die Kilometer-Intervalle',
      'deine Kilometer-Intervalle',
      'deinen Kilometer-Intervallen',
    ],
    'intervals-1000m': [
      'die 1000er-Intervalle',
      'deine 1000er-Intervalle',
      'deinen 1000er-Intervallen',
    ],
    'intervals-1200': [
      'die 1200er-Intervalle',
      'deine 1200er-Intervalle',
      'deinen 1200er-Intervallen',
    ],
    'intervals-3min': [
      'die Drei-Minuten-Intervalle',
      'deine Drei-Minuten-Intervalle',
      'deinen Drei-Minuten-Intervallen',
    ],
    pyramid: ['die Pyramide', 'deine Pyramide', 'deiner Pyramide'],
    'cruise-1k': [
      'die Schwellen-Kilometer',
      'deine Schwellen-Kilometer',
      'deinen Schwellen-Kilometern',
    ],
    'cruise-1mi': ['die Schwellen-Meilen', 'deine Schwellen-Meilen', 'deinen Schwellen-Meilen'],
    'cruise-2k': [
      'die Schwellenläufe über 2 km',
      'deine Schwellenläufe über 2 km',
      'deinen Schwellenläufen über 2 km',
    ],
    'cruise-1.5mi': [
      'die Schwellenläufe über 1,5 Meilen',
      'deine Schwellenläufe über 1,5 Meilen',
      'deinen Schwellenläufen über 1,5 Meilen',
    ],
    'tempo-continuous': [
      'der Tempodauerlauf am Stück',
      'deinen Tempodauerlauf am Stück',
      'deinem Tempodauerlauf am Stück',
    ],
    'tempo-split': [
      'der Tempodauerlauf in Blöcken',
      'deinen Tempodauerlauf in Blöcken',
      'deinem Tempodauerlauf in Blöcken',
    ],
    'threshold-speed': [
      'der Schwellenlauf mit Intervallen',
      'deinen Schwellenlauf mit Intervallen',
      'deinem Schwellenlauf mit Intervallen',
    ],
    progression: ['der progressive Lauf', 'deinen progressiven Lauf', 'deinem progressiven Lauf'],
    'marathon-pace': [
      'der Lauf im Marathontempo',
      'deinen Lauf im Marathontempo',
      'deinem Lauf im Marathontempo',
    ],
    'long-easy': ['der lange Lauf', 'deinen langen Lauf', 'deinem langen Lauf'],
    'long-progressive': [
      'der progressive lange Lauf',
      'deinen progressiven langen Lauf',
      'deinem progressiven langen Lauf',
    ],
    'long-fast-finish': [
      'der lange Lauf mit schnellem Ende',
      'deinen langen Lauf mit schnellem Ende',
      'deinem langen Lauf mit schnellem Ende',
    ],
    'long-mp-blocks': [
      'der lange Lauf mit Blöcken im Marathontempo',
      'deinen langen Lauf mit Blöcken im Marathontempo',
      'deinem langen Lauf mit Blöcken im Marathontempo',
    ],
    'time-trial-5k': [
      'der Testlauf über 5 km',
      'deinen Testlauf über 5 km',
      'deinem Testlauf über 5 km',
    ],
    sharpener: [
      'die kurze Einheit in der Wettkampfwoche',
      'deine kurze Einheit in der Wettkampfwoche',
      'deiner kurzen Einheit in der Wettkampfwoche',
    ],
    'run-walk': ['das Geh-Lauf-Training', 'dein Geh-Lauf-Training', 'deinem Geh-Lauf-Training'],
    'easy-walk': [
      'der lockere Spaziergang',
      'deinen lockeren Spaziergang',
      'deinem lockeren Spaziergang',
    ],
  };

  it.each(RUN_NAME_IDS)('%s', (id) => {
    expect(formsOf(runNoun(id))).toEqual(RUNS[id]);
  });

  it('refuses an unknown run', () => {
    expect(() => runNoun('tempo-9000' as RunNameId)).toThrow(InvalidRequestError);
  });

  const base = { id: 'x', date: '2026-12-19', effort: 5, why: [] } as const;
  const race: RaceSession = { ...base, kind: 'race', distanceM: 10_000, targetTimeS: 3000 };
  const tuneUp: TuneUpSession = { ...race, kind: 'tuneUp', distanceM: 5000, goal: false };

  it.each<[Session, ...Forms]>([
    [
      race,
      'der Wettkampf über 10 km',
      'deinen Wettkampf über 10 km',
      'deinem Wettkampf über 10 km',
    ],
    [{ ...race, distanceM: 42_195 }, 'der Marathon', 'deinen Marathon', 'deinem Marathon'],
    [
      { ...race, name: 'Rund um Wien' },
      'der Wettkampf „Rund um Wien“',
      'deinen Wettkampf „Rund um Wien“',
      'deinem Wettkampf „Rund um Wien“',
    ],
    [
      tuneUp,
      'der Vorbereitungswettkampf über 5 km',
      'deinen Vorbereitungswettkampf über 5 km',
      'deinem Vorbereitungswettkampf über 5 km',
    ],
    [
      { ...tuneUp, name: 'Parkrun' },
      'der Vorbereitungswettkampf „Parkrun“',
      'deinen Vorbereitungswettkampf „Parkrun“',
      'deinem Vorbereitungswettkampf „Parkrun“',
    ],
    [
      {
        id: 'x',
        date: '2026-12-19',
        why: [],
        kind: 'strength',
        type: 'lower',
        intensity: 'light',
        minutes: 30,
        slot: 'A',
      },
      'das Krafttraining',
      'dein Krafttraining',
      'deinem Krafttraining',
    ],
    [
      { ...base, kind: 'activity', type: 'hike', minutes: 60 },
      'die Wanderung',
      'deine Wanderung',
      'deiner Wanderung',
    ],
  ])('%j', (session, ...forms) => {
    expect(formsOf(sessionNoun(session, 'km'))).toEqual(forms);
  });

  it('has the distance in the unit of the runner', () => {
    expect(title(raceNoun({ distanceM: 15_000 }, 'mi'))).toBe('Wettkampf über 9,3 mi');
    expect(title(tuneUpNoun({ distanceM: 8047 }, 'mi'))).toBe('Vorbereitungswettkampf über 5 mi');
  });
});

describe('activities in a sentence', () => {
  const ACTIVITIES: Record<ActivityType, Forms> = {
    walk: ['der Spaziergang', 'deinen Spaziergang', 'deinem Spaziergang'],
    hike: ['die Wanderung', 'deine Wanderung', 'deiner Wanderung'],
    cycle: ['die Radfahrt', 'deine Radfahrt', 'deiner Radfahrt'],
    swim: ['die Schwimmeinheit', 'deine Schwimmeinheit', 'deiner Schwimmeinheit'],
    row: ['die Rudereinheit', 'deine Rudereinheit', 'deiner Rudereinheit'],
    elliptical: [
      'die Crosstrainer-Einheit',
      'deine Crosstrainer-Einheit',
      'deiner Crosstrainer-Einheit',
    ],
    stairs: ['das Treppentraining', 'dein Treppentraining', 'deinem Treppentraining'],
    crossCountrySki: ['der Skilanglauf', 'deinen Skilanglauf', 'deinem Skilanglauf'],
    downhillSki: ['der Skitag', 'deinen Skitag', 'deinem Skitag'],
    snowboard: ['der Snowboardtag', 'deinen Snowboardtag', 'deinem Snowboardtag'],
    strength: ['das Krafttraining', 'dein Krafttraining', 'deinem Krafttraining'],
    hiit: ['die HIIT-Einheit', 'deine HIIT-Einheit', 'deiner HIIT-Einheit'],
    yoga: ['die Yoga-Einheit', 'deine Yoga-Einheit', 'deiner Yoga-Einheit'],
    pilates: ['die Pilates-Einheit', 'deine Pilates-Einheit', 'deiner Pilates-Einheit'],
    dance: ['das Tanztraining', 'dein Tanztraining', 'deinem Tanztraining'],
    climbing: ['das Klettertraining', 'dein Klettertraining', 'deinem Klettertraining'],
    paddle: ['die Paddeltour', 'deine Paddeltour', 'deiner Paddeltour'],
    teamSport: ['das Teamspiel', 'dein Teamspiel', 'deinem Teamspiel'],
    racketSport: [
      'die Schlägersport-Einheit',
      'deine Schlägersport-Einheit',
      'deiner Schlägersport-Einheit',
    ],
    other: ['die Aktivität', 'deine Aktivität', 'deiner Aktivität'],
  };

  it.each(ACTIVITY_TYPES)('%s', (type) => {
    expect(formsOf(activityNounOf(type))).toEqual(ACTIVITIES[type]);
  });

  it('has a noun where the type is not known', () => {
    expect(inForm(activityNounOf(), 'your', 'dative')).toBe('deiner Aktivität');
  });
});

describe('strength in a sentence', () => {
  it.each<[StrengthKind['type'], string]>([
    ['lower', 'das Krafttraining für den Unterkörper'],
    ['upper', 'das Krafttraining für den Oberkörper'],
    ['full', 'das Krafttraining für den ganzen Körper'],
    ['core', 'das Krafttraining für den Rumpf'],
  ])('%s', (type, the) => {
    expect(inForm(strengthNoun(type), 'the', 'nominative')).toBe(the);
  });

  it.each<[StrengthKind['intensity'], string, string]>([
    ['light', 'leichtes Krafttraining für den Rumpf', 'leichtem Krafttraining für den Rumpf'],
    ['moderate', 'moderates Krafttraining für den Rumpf', 'moderatem Krafttraining für den Rumpf'],
    ['heavy', 'schweres Krafttraining für den Rumpf', 'schwerem Krafttraining für den Rumpf'],
  ])('%s', (intensity, nominative, dative) => {
    const noun = strengthNounWithIntensity({ type: 'core', intensity });
    expect(inForm(noun, 'none', 'nominative')).toBe(nominative);
    expect(inForm(noun, 'none', 'dative')).toBe(dative);
  });
});
