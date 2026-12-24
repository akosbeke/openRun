import type { Problem, ProblemCode } from '@plansays/engine';
import { germanFormat } from './format.js';
import { problemText } from './problems.js';

type ParamsOf<C extends ProblemCode> =
  Extract<Problem, { code: C }> extends { params: infer P } ? P : undefined;
type Case<P> = readonly [params: P, km: string, mi?: string];

const NONE = undefined;

// Every code: what a runner reads in km, and in miles where it differs
const SENTENCES: { readonly [C in ProblemCode]: readonly Case<ParamsOf<C>>[] } = {
  general: [[NONE, 'Diese Änderung ist nicht möglich. Dein Plan bleibt unverändert.']],

  'bad-date': [
    [{ date: 'date', why: 'format' }, 'Dieses Datum ist ungültig. Wähle ein anderes.'],
    [{ date: 'start', why: 'format' }, 'Das Startdatum ist ungültig. Wähle ein anderes.'],
    [{ date: 'planStart', why: 'calendar' }, 'Das Startdatum ist ungültig. Wähle ein anderes.'],
    [{ date: 'race', why: 'format' }, 'Das Wettkampfdatum ist ungültig. Wähle ein anderes.'],
    [
      { date: 'result', why: 'calendar' },
      'Das Datum des Ergebnisses ist ungültig. Wähle ein anderes.',
    ],
    [{ date: 'run', why: 'format' }, 'Das Datum des Laufs ist ungültig. Wähle ein anderes.'],
  ],
  'date-year': [
    [
      { date: 'race', maxYear: 9000 },
      'Das Wettkampfdatum liegt zu weit in der Zukunft. Wähle ein Datum spätestens im Jahr 9000.',
    ],
  ],
  'date-past': [
    [{ date: 'start' }, 'Das Startdatum liegt in der Vergangenheit. Wähle ein Datum ab heute.'],
  ],
  'date-outside-plan': [
    [
      { date: 'date' },
      'Dieses Datum liegt außerhalb deines Plans. Wähle ein Datum innerhalb des Plans.',
    ],
  ],

  'plan-too-short': [
    [
      { minWeeks: 4, availableWeeks: 2 },
      'Dieser Wettkampf braucht mindestens 4 Wochen Training, bis dahin sind aber nur 2 Wochen Zeit.',
    ],
    [
      { minWeeks: 6, availableWeeks: 1 },
      'Dieser Wettkampf braucht mindestens 6 Wochen Training, bis dahin ist aber nur 1 Woche Zeit.',
    ],
    [
      { minWeeks: 4, availableWeeks: 0 },
      'Dieser Wettkampf braucht mindestens 4 Wochen Training, bis dahin ist aber keine volle Woche Zeit.',
    ],
  ],
  'plan-too-long': [
    [
      { start: '2027-11-01' },
      'Der Wettkampf ist noch zu weit weg. Sinnvoll ist ein Start frühestens am Montag, 1. November 2027.',
    ],
  ],
  'race-before-start': [[NONE, 'Das Wettkampfdatum muss nach dem Startdatum liegen.']],
  'recovery-before-race': [
    [NONE, 'Das Startdatum darf nicht vor dem Wettkampf liegen, von dem du dich erholst.'],
  ],
  'race-distance-range': [
    [
      { maxM: 50_000 },
      'Gib eine Wettkampfdistanz bis 50 km ein.',
      'Gib eine Wettkampfdistanz bis 31 mi ein.',
    ],
  ],
  'race-time-unknown': [
    [
      NONE,
      'Plan Says Run kann für diese Wettkampfdistanz keine Zeit vorhersagen. Gib eine andere Distanz ein.',
    ],
  ],
  'goal-pace': [
    [
      { fastSPerKm: 150, slowSPerKm: 900 },
      'Gib eine Zielzeit ein, die eine Pace zwischen 2:30 und 15:00 /km ergibt.',
      'Gib eine Zielzeit ein, die eine Pace zwischen 4:02 und 24:08 /mi ergibt.',
    ],
  ],
  'name-too-long': [
    [{ maxChars: 500 }, 'Der Name des Wettkampfs darf höchstens 500 Zeichen lang sein.'],
  ],
  'notes-too-long': [
    [{ maxChars: 500 }, 'Deine Notizen zu Verletzungen dürfen höchstens 500 Zeichen lang sein.'],
  ],
  'weekly-volume-max': [
    [
      { maxKm: 300 },
      'Gib einen Wochenumfang bis 300 km ein.',
      'Gib einen Wochenumfang bis 186 mi ein.',
    ],
  ],
  'longest-run-max': [
    [
      { maxKm: 100 },
      'Gib für den längsten Lauf höchstens 100 km ein.',
      'Gib für den längsten Lauf höchstens 62 mi ein.',
    ],
  ],
  'runs-exceed-days': [
    [
      NONE,
      'Du hast mehr Läufe pro Woche als Tage zum Laufen. Nimm einen Tag dazu oder lauf seltener.',
    ],
  ],
  'race-min-runs': [[{ min: 2 }, 'Ein Wettkampfplan braucht mindestens 2 Läufe pro Woche.']],
  'long-run-day': [
    [NONE, 'Dein langer Lauf muss an einem der Tage sein, an denen du laufen kannst.'],
  ],
  'strength-exceeds-days': [
    [
      NONE,
      'Du hast mehr Krafteinheiten pro Woche als Tage dafür. Nimm einen Tag dazu oder mach seltener Krafttraining.',
    ],
  ],
  'no-layout': [
    [
      { runs: 4 },
      '4 Läufe pro Woche passen nicht auf die Tage, an denen du laufen kannst. Wähle andere Tage oder lauf seltener.',
    ],
    [
      { runs: 1 },
      '1 Lauf pro Woche passt nicht auf die Tage, an denen du laufen kannst. Wähle andere Tage oder lauf seltener.',
    ],
  ],

  'result-distance': [
    [
      { maxM: 100_000 },
      'Gib für das Ergebnis eine Distanz bis 100 km ein.',
      'Gib für das Ergebnis eine Distanz bis 62 mi ein.',
    ],
  ],
  'result-time': [[{ maxS: 172_800 }, 'Gib für das Ergebnis eine Zeit bis 48 Stunden ein.']],
  'result-unrealistic': [
    [
      NONE,
      'Aus dieser Distanz und Zeit kann Plan Says Run keine Paces berechnen. Prüfe beide Angaben.',
    ],
  ],
  'result-after-race': [
    [NONE, 'Das Ergebnis darf nicht aus der Zeit nach deinem Wettkampftag sein.'],
  ],
  'result-is-goal-race': [
    [
      NONE,
      'Das ist das Ergebnis deines Hauptwettkampfs. Trage es auf der Seite des Wettkampfs ein.',
    ],
  ],
  'no-paces': [[NONE, 'Ein Geh-Lauf-Plan hat keine Paces, die sich aktualisieren lassen.']],
  'no-week-left': [
    [{ after: 'today' }, 'In deinem Plan ist keine volle Woche mehr übrig, die sich ändern ließe.'],
    [
      { after: 'result' },
      'Nach diesem Ergebnis ist in deinem Plan keine Woche mehr übrig, es gibt also nichts zu aktualisieren.',
    ],
  ],

  'session-not-in-plan': [[NONE, 'Diese Einheit ist nicht mehr in deinem Plan.']],
  'session-past': [[NONE, 'Diese Einheit liegt in der Vergangenheit.']],
  'move-after-plan': [
    [{ until: '2026-11-22' }, 'Wähle einen Tag bis zum 22. Nov., dann endet dieser Plan.'],
    [{ until: '2027-05-02' }, 'Wähle einen Tag bis zum 2. Mai, dann endet dieser Plan.'],
  ],
  'move-race': [[NONE, 'Ein Wettkampf lässt sich nicht verschieben.']],
  'move-tune-up': [[NONE, 'Ein Testwettkampf lässt sich nicht verschieben.']],
  'move-activity': [
    [
      NONE,
      'Eine geplante Aktivität lässt sich nicht verschieben. Entferne sie und füge sie neu hinzu.',
    ],
  ],
  'move-logged': [[NONE, 'Eine eingetragene Einheit lässt sich nicht verschieben.']],
  'start-time-logged': [
    [NONE, 'Die Startzeit einer eingetragenen Einheit lässt sich nicht ändern.'],
  ],
  'move-same-day': [[NONE, 'Diese Einheit ist schon an diesem Tag. Wähle einen anderen Tag.']],
  'move-other-week': [
    [
      NONE,
      'Eine Einheit lässt sich nur in ihre eigene Woche, die Woche davor oder die Woche danach verschieben.',
    ],
  ],
  'move-race-week': [
    [NONE, 'Dein Wettkampf ist früh in dieser Woche, daher passt keine andere Einheit hinein.'],
  ],
  'move-past-race': [[NONE, 'Wähle einen Tag vor deinem Wettkampf.']],
  'move-on-tune-up': [[NONE, 'An diesem Tag ist ein Testwettkampf. Wähle einen anderen Tag.']],
  'move-on-logged': [
    [NONE, 'An diesem Tag ist schon eine Einheit eingetragen. Wähle einen anderen Tag.'],
  ],

  'only-run': [
    [{ action: 'shorten' }, 'Kürzen kannst du nur Läufe.'],
    [{ action: 'ease' }, 'Leichter machen kannst du nur Läufe.'],
  ],
  'time-trial': [
    [{ action: 'shorten' }, 'Einen Testlauf kannst du nicht kürzen.'],
    [{ action: 'ease' }, 'Einen Testlauf kannst du nicht leichter machen.'],
  ],
  'session-logged': [
    [{ action: 'shorten' }, 'Eine eingetragene Einheit kannst du nicht kürzen.'],
    [{ action: 'ease' }, 'Eine eingetragene Einheit kannst du nicht leichter machen.'],
  ],
  'cannot-shorten': [[NONE, 'Diese Einheit lässt sich nicht kürzen.']],
  'shorten-not-positive': [[NONE, 'Gib eine Zahl über 0 ein.']],
  'shorten-no-distance': [[NONE, 'Diese Einheit hat keine Distanz, die sich kürzen lässt.']],
  'shorten-not-shorter': [[NONE, 'Gib weniger ein, als die Einheit jetzt hat.']],
  'shorten-min-time': [[{ minutes: 15 }, 'Gib mindestens 15 Minuten ein.']],
  'shorten-min-distance': [
    [{ metres: 3401 }, 'Gib mindestens 3,5 km ein.', 'Gib mindestens 2,2 mi ein.'],
  ],
  'shorten-min-run-walk': [
    [NONE, 'So kurz kann dieses Geh-Lauf-Training nicht werden. Gib eine längere Zeit ein.'],
  ],

  'trip-end-before-start': [[NONE, 'Deine Zeit unterwegs kann nicht vor ihrem Beginn enden.']],
  'trip-too-long': [
    [
      { days: 28 },
      'Du kannst höchstens 28 Tage unterwegs sein. Wenn du länger weg bist, starte einen neuen Plan.',
    ],
  ],
  'trip-on-race': [
    [NONE, 'Der Wettkampftag darf nicht in die Zeit fallen, in der du unterwegs bist.'],
  ],
  'trip-on-tune-up': [
    [NONE, 'Der Wettkampftag darf nicht in die Zeit fallen, in der du unterwegs bist.'],
  ],
  'ease-days': [[{ min: 3, max: 14 }, 'Wähle zwischen 3 und 14 Tagen.']],
  'ease-back-kind': [
    [NONE, 'Langsam wieder einsteigen geht nur bei einem Wettkampfplan oder einem Grundlagenplan.'],
  ],
  'ease-back-too-soon': [
    [{ days: 7 }, 'Langsam wieder einsteigen kannst du erst nach mindestens 7 Tagen Pause.'],
  ],
  'no-suggestion': [[NONE, 'Diesen Vorschlag gibt es nicht mehr.']],

  'heat-range': [
    [
      { minC: 16, maxC: 50 },
      'Gib eine Temperatur zwischen 16 °C und 50 °C ein.',
      'Gib eine Temperatur zwischen 60 °F und 122 °F ein.',
    ],
  ],
  'no-hot-day': [[NONE, 'Dieser Tag ist nicht als heiß markiert.']],
  'second-hot-day': [
    [{ date: '2026-12-21' }, 'Am 21. Dez. gibt es im Plan schon einen heißen Tag.'],
  ],
  'stay-too-long': [[{ days: 28 }, 'Ein Aufenthalt kann höchstens 28 Tage dauern.']],
  'altitude-range': [
    [
      { minM: 1001, maxM: 5000 },
      'Gib eine Höhe zwischen 1.001 und 5.000 m ein.',
      'Gib eine Höhe zwischen 3.283 und 16.405 ft ein.',
    ],
  ],
  'altitude-overlap': [
    [NONE, 'Dieser Aufenthalt überschneidet sich mit einem anderen Höhenaufenthalt.'],
  ],

  'not-monday': [[NONE, 'Wähle einen Montag in deinem Plan, frühestens heute.']],
  'start-before-log': [[NONE, 'Wähle einen Montag in deinem Plan, frühestens heute.']],
  'changes-nothing': [[NONE, 'Ändere mindestens eine Sache.']],
  'no-effect': [[NONE, 'Diese Änderung wirkt sich nicht auf die übrigen Wochen deines Plans aus.']],
  'days-moved-runs': [
    [
      NONE,
      'Du hast mehr Läufe aus dieser Woche verschoben, als sie dann hätte. Verschiebe zuerst einen zurück oder beginne die Änderung eine Woche später.',
    ],
  ],
  'repeated-week': [
    [
      { what: 'days' },
      'In deinem Plan wird eine Woche wiederholt, deshalb lassen sich die Lauftage nicht ändern.',
    ],
    [
      { what: 'style' },
      'In deinem Plan wird eine Woche wiederholt, deshalb lässt sich der Trainingsstil nicht ändern.',
    ],
    [
      { what: 'unit' },
      'In deinem Plan wird eine Woche wiederholt, deshalb lassen sich die Maßeinheiten nicht ändern.',
    ],
  ],

  'no-goal-race': [
    [{ for: 'goalTime' }, 'Eine Zielzeit gibt es nur in einem Plan mit Hauptwettkampf.'],
    [{ for: 'tuneUp' }, 'Einen Testwettkampf gibt es nur in einem Plan mit Hauptwettkampf.'],
  ],
  'no-goal-time': [[NONE, 'Dein Plan hat keine Zielzeit, die sich entfernen lässt.']],
  'tune-up-near-race': [
    [{ days: 14 }, 'Wähle ein Datum, das mindestens zwei Wochen vor deinem Wettkampf liegt.'],
    [{ days: 21 }, 'Wähle ein Datum, das mindestens 3 Wochen vor deinem Wettkampf liegt.'],
    [{ days: 10 }, 'Wähle ein Datum, das mindestens 10 Tage vor deinem Wettkampf liegt.'],
  ],
  'tune-up-on-activity': [
    [NONE, 'Für diesen Tag hast du eine Aktivität geplant. Wähle ein anderes Datum.'],
  ],
  'tune-up-in-taper': [[NONE, 'Wähle ein Datum vor dem Beginn deines Taperings.']],
  'tune-up-near-another': [
    [
      { days: 7 },
      'Wähle ein Datum, das mindestens eine Woche von deinem anderen Testwettkampf entfernt ist.',
    ],
  ],
  'tune-up-on-log': [[NONE, 'An diesem Tag bist du schon gelaufen. Wähle ein anderes Datum.']],
  'tune-up-after-hard-day': [
    [NONE, 'Direkt davor hast du einen harten Tag eingetragen. Wähle ein anderes Datum.'],
  ],
  'tune-up-too-short': [
    [
      { minM: 1000 },
      'Wähle eine Distanz von mindestens 1 km, die kürzer ist als dein Wettkampf.',
      'Wähle eine Distanz von mindestens 0,7 mi, die kürzer ist als dein Wettkampf.',
    ],
  ],
  'tune-up-not-shorter': [
    [
      { minM: 1000, raceM: 10_000 },
      'Wähle eine Distanz von mindestens 1 km, die kürzer ist als dein Wettkampf.',
      'Wähle eine Distanz von mindestens 0,7 mi, die kürzer ist als dein Wettkampf.',
    ],
  ],
  'tune-up-name': [
    [{ minChars: 1, maxChars: 60 }, 'Gib dem Wettkampf einen Namen mit 1 bis 60 Zeichen.'],
  ],
  'tune-up-no-fitness': [
    [NONE, 'In deinem Plan fehlt ein Formwert, aus dem sich eine Wettkampfzeit vorhersagen lässt.'],
  ],

  'activity-minutes': [[{ min: 10, max: 1440 }, 'Gib eine Zeit zwischen 10 und 1440 Minuten ein.']],
  'activity-on-race-day': [[NONE, 'An diesem Tag ist ein Wettkampf. Wähle ein anderes Datum.']],
  'activity-day-full': [
    [{ max: 2 }, 'An diesem Tag sind schon 2 Aktivitäten. Wähle ein anderes Datum.'],
  ],
  'activity-after-plan': [
    [NONE, 'Dieses Datum liegt nach dem Ende deines Plans. Wähle ein früheres Datum.'],
  ],
  'only-activity': [[NONE, 'Entfernen kannst du nur geplante Aktivitäten.']],

  'birth-date': [[NONE, 'Prüfe das Geburtsdatum.']],
  'max-hr-range': [
    [{ min: 100, max: 230 }, 'Die maximale Herzfrequenz muss zwischen 100 und 230 liegen.'],
  ],
  'rest-hr-range': [[{ min: 30, max: 100 }, 'Der Ruhepuls muss zwischen 30 und 100 liegen.']],
  'zone-limit-range': [[{ min: 60, max: 230 }, 'Gib eine Zahl zwischen 60 und 230 ein.']],
  'zones-order': [[NONE, 'Jede Zone muss höher enden als die davor.']],
  'zones-above-max': [[NONE, 'Zone 4 muss unter deiner maximalen Herzfrequenz enden.']],

  'link-no-run': [[NONE, 'Diesen Lauf gibt es nicht mehr.']],
  'link-run-taken': [[NONE, 'Dieser Lauf ist schon mit einer Einheit verknüpft.']],
  'link-run-copy': [
    [NONE, 'Das ist eine Kopie eines Laufs, der schon mit einer Einheit verknüpft ist.'],
  ],
  'link-not-a-run': [[NONE, 'Diese Einheit ist kein Lauf mehr in deinem Plan.']],
  'link-session-taken': [
    [NONE, 'Diese Einheit hast du ausgelassen, oder sie hat schon einen aufgezeichneten Lauf.'],
  ],
  'link-session-waiting': [
    [NONE, 'Bei dieser Einheit fehlen noch die Geschwindigkeiten vom Laufband.'],
  ],
  'link-other-week': [
    [
      NONE,
      'Ein Lauf lässt sich nur mit einer Einheit derselben Woche, der Woche davor oder der Woche danach verknüpfen.',
    ],
  ],
  'link-speeds-missing': [
    [NONE, 'Trage die Geschwindigkeiten vom Laufband ein, um diesen Lauf zu verknüpfen.'],
  ],
  'link-speeds-not-asked': [[NONE, 'Diese Einheit braucht keine Geschwindigkeiten vom Laufband.']],
  'run-not-linked': [[NONE, 'Dieser Lauf ist mit keiner Einheit deines Plans verknüpft.']],

  'log-session-gone': [[NONE, 'Diese Einheit ist nicht mehr in deinem Plan.']],
  'log-other-date': [[NONE, 'Ein Lauf wird am Datum seiner Einheit eingetragen.']],
  'log-after-today': [
    [
      NONE,
      'Dieser Lauf kommt erst noch. Eintragen kannst du ihn ab dem Tag, an dem er geplant ist.',
    ],
  ],
  'skip-reason-missing': [[NONE, 'Wähle einen Grund für das Auslassen.']],
  'effort-missing': [[NONE, 'Wie anstrengend war dieser Lauf? Trage einen Wert ein.']],
  'effort-range': [[{ min: 1, max: 10 }, 'Wähle eine Anstrengung von 1 bis 10.']],
  'rep-speeds-missing': [[NONE, 'Trage die Geschwindigkeit jeder Wiederholung ein.']],
  'rep-speeds-not-asked': [
    [NONE, 'Dieser Lauf braucht keine Geschwindigkeiten für Wiederholungen.'],
  ],
  'rep-speeds-too-many': [
    [{ count: 1 }, 'Trage 1 Geschwindigkeit ein, für die eine Wiederholung.'],
    [{ count: 3 }, 'Trage 3 Geschwindigkeiten ein, eine für jede Wiederholung.'],
  ],
  'rep-speeds-count': [
    [{ count: 1 }, 'Trage 1 Geschwindigkeit ein, für die eine Wiederholung.'],
    [{ count: 3 }, 'Trage 3 Geschwindigkeiten ein, eine für jede Wiederholung.'],
  ],
  'rep-speed-range': [
    [
      { minKph: 3, maxKph: 25 },
      'Gib für die Wiederholungen Geschwindigkeiten zwischen 3 und 25 km/h ein.',
      'Gib für die Wiederholungen Geschwindigkeiten zwischen 1,9 und 15,5 mph ein.',
    ],
  ],
  'rep-speed-step': [
    [
      { step: 0.1, unit: 'km' },
      'Die Geschwindigkeit der Wiederholungen lässt sich in Schritten von 0,1 km/h eingeben.',
    ],
    [
      { step: 0.1, unit: 'mi' },
      'Die Geschwindigkeit der Wiederholungen lässt sich in Schritten von 0,1 mph eingeben.',
    ],
  ],

  'lined-start': [[NONE, 'Wähle ein Startdatum nach dem heutigen Tag.']],
  'next-moved-session': [
    [
      NONE,
      'Du hast eine Einheit aus den Wochen verschoben, die dein nächster Plan ersetzt. Verschiebe sie zuerst zurück.',
    ],
  ],
  'undo-loses-run': [
    [
      NONE,
      'Diese Änderung lässt sich nicht rückgängig machen, ohne dass einer deiner Läufe verloren geht.',
    ],
  ],
  'change-not-found': [[NONE, 'Diese Änderung ist nicht mehr unter Änderungen zu finden.']],
};

const rows = Object.entries(SENTENCES).flatMap(([code, cases]) =>
  (cases as readonly Case<unknown>[]).map(([params, km, mi]) => ({
    problem: (params === undefined ? { code } : { code, params }) as Problem,
    km,
    mi: mi ?? km,
  })),
);

describe('German problems', () => {
  const say = problemText(germanFormat());

  it.each(rows)('$problem.code: $km', ({ problem, km, mi }) => {
    expect(say(problem, 'km')).toBe(km);
    expect(say(problem, 'mi')).toBe(mi);
  });
});
