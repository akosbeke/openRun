import type { ProblemDate } from '@plansays/engine';
import type { ProblemText } from '../en/problems.js';
import type { Format } from '../format.js';
import { goalPaceLimits, limitTexts, repSpeedLimits } from '../limits.js';
import { pluralIn } from '../plural.js';
import { capital } from './grammar.js';

// All neuter: "… ist ungültig. Wähle ein anderes."
const DATES: Record<ProblemDate, string> = {
  date: 'Dieses Datum',
  start: 'Das Startdatum',
  planStart: 'Das Startdatum',
  race: 'Das Wettkampfdatum',
  result: 'Das Datum des Ergebnisses',
  run: 'Das Datum des Laufs',
};

const DO = { shorten: 'kürzen', ease: 'leichter machen' } as const;

const REPEATED = {
  days: 'die Lauftage',
  style: 'der Trainingsstil',
  unit: 'die Maßeinheiten',
} as const;

// Also said where nothing was refused
export const NO_WEEK_LEFT =
  'In deinem Plan ist keine volle Woche mehr übrig, die sich ändern ließe.';
export const RUN_GONE = 'Diesen Lauf gibt es nicht mehr.';
export const PICK_MONDAY = 'Wähle einen Montag in deinem Plan, frühestens heute.';

// A limit of the engine is never 1, so only counts of the runner's have a singular
const plural = pluralIn('de');

// "eine Woche", "zwei Wochen", "10 Tage", as in "mindestens ___ vor deinem Wettkampf"
function timeSpan(days: number): string {
  if (days === 7) return 'eine Woche';
  if (days === 14) return 'zwei Wochen';
  return days % 7 === 0 ? `${days / 7} Wochen` : `${days} Tage`;
}

// What a runner can do about a refused change, or why it was refused
export function problemText(f: Format): ProblemText {
  const { atMost, atLeast, heat, altitude } = limitTexts(f);

  return (problem, unit) => {
    switch (problem.code) {
      case 'general':
        return 'Diese Änderung ist nicht möglich. Dein Plan bleibt unverändert.';

      case 'bad-date':
        return `${DATES[problem.params.date]} ist ungültig. Wähle ein anderes.`;
      case 'date-year':
        return `${DATES[problem.params.date]} liegt zu weit in der Zukunft. Wähle ein Datum spätestens im Jahr ${problem.params.maxYear}.`;
      case 'date-past':
        return `${DATES[problem.params.date]} liegt in der Vergangenheit. Wähle ein Datum ab heute.`;
      case 'date-outside-plan':
        return `${DATES[problem.params.date]} liegt außerhalb deines Plans. Wähle ein Datum innerhalb des Plans.`;

      case 'plan-too-short': {
        const { minWeeks, availableWeeks } = problem.params;
        const left =
          availableWeeks === 0
            ? 'ist aber keine volle Woche Zeit'
            : plural(availableWeeks, {
                one: `ist aber nur ${availableWeeks} Woche Zeit`,
                other: `sind aber nur ${availableWeeks} Wochen Zeit`,
              });
        return `Dieser Wettkampf braucht mindestens ${minWeeks} Wochen Training, bis dahin ${left}.`;
      }
      case 'plan-too-long':
        return `Der Wettkampf ist noch zu weit weg. Sinnvoll ist ein Start frühestens am ${f.date(problem.params.start, 'long')}.`;
      case 'race-before-start':
        return 'Das Wettkampfdatum muss nach dem Startdatum liegen.';
      case 'recovery-before-race':
        return 'Das Startdatum darf nicht vor dem Wettkampf liegen, von dem du dich erholst.';
      case 'race-distance-range':
        return `Gib eine Wettkampfdistanz bis ${atMost(problem.params.maxM, unit)} ein.`;
      // The least distance depends on fitness, so it is not named
      case 'race-time-unknown':
        return 'Plan Says Run kann für diese Wettkampfdistanz keine Zeit vorhersagen. Gib eine andere Distanz ein.';
      case 'goal-pace': {
        const { fast, slow } = goalPaceLimits(problem.params, unit);
        return `Gib eine Zielzeit ein, die eine Pace zwischen ${f.raceTime(fast)} und ${f.raceTime(slow)} ${f.paceUnit(unit)} ergibt.`;
      }
      case 'name-too-long':
        return `Der Name des Wettkampfs darf höchstens ${problem.params.maxChars} Zeichen lang sein.`;
      case 'notes-too-long':
        return `Deine Notizen zu Verletzungen dürfen höchstens ${problem.params.maxChars} Zeichen lang sein.`;
      case 'weekly-volume-max':
        return `Gib einen Wochenumfang bis ${atMost(problem.params.maxKm * 1000, unit)} ein.`;
      case 'longest-run-max':
        return `Gib für den längsten Lauf höchstens ${atMost(problem.params.maxKm * 1000, unit)} ein.`;
      case 'runs-exceed-days':
        return 'Du hast mehr Läufe pro Woche als Tage zum Laufen. Nimm einen Tag dazu oder lauf seltener.';
      case 'race-min-runs':
        return `Ein Wettkampfplan braucht mindestens ${problem.params.min} Läufe pro Woche.`;
      case 'long-run-day':
        return 'Dein langer Lauf muss an einem der Tage sein, an denen du laufen kannst.';
      case 'strength-exceeds-days':
        return 'Du hast mehr Krafteinheiten pro Woche als Tage dafür. Nimm einen Tag dazu oder mach seltener Krafttraining.';
      case 'no-layout':
        return plural(problem.params.runs, {
          one: `${problem.params.runs} Lauf pro Woche passt nicht auf die Tage, an denen du laufen kannst. Wähle andere Tage oder lauf seltener.`,
          other: `${problem.params.runs} Läufe pro Woche passen nicht auf die Tage, an denen du laufen kannst. Wähle andere Tage oder lauf seltener.`,
        });

      case 'result-distance':
        return `Gib für das Ergebnis eine Distanz bis ${atMost(problem.params.maxM, unit)} ein.`;
      case 'result-time':
        return `Gib für das Ergebnis eine Zeit bis ${problem.params.maxS / 3600} Stunden ein.`;
      case 'result-unrealistic':
        return 'Aus dieser Distanz und Zeit kann Plan Says Run keine Paces berechnen. Prüfe beide Angaben.';
      case 'result-after-race':
        return 'Das Ergebnis darf nicht aus der Zeit nach deinem Wettkampftag sein.';
      case 'result-is-goal-race':
        return 'Das ist das Ergebnis deines Hauptwettkampfs. Trage es auf der Seite des Wettkampfs ein.';
      case 'no-paces':
        return 'Ein Geh-Lauf-Plan hat keine Paces, die sich aktualisieren lassen.';
      case 'no-week-left':
        return problem.params.after === 'today'
          ? NO_WEEK_LEFT
          : 'Nach diesem Ergebnis ist in deinem Plan keine Woche mehr übrig, es gibt also nichts zu aktualisieren.';

      case 'session-not-in-plan':
      case 'log-session-gone':
        return 'Diese Einheit ist nicht mehr in deinem Plan.';
      case 'session-past':
        return 'Diese Einheit liegt in der Vergangenheit.';
      case 'start-time-logged':
        return 'Die Startzeit einer eingetragenen Einheit lässt sich nicht ändern.';
      case 'move-after-plan':
        return `Wähle einen Tag bis zum ${f.date(problem.params.until, 'short')}, dann endet dieser Plan.`;
      case 'move-race':
        return 'Ein Wettkampf lässt sich nicht verschieben.';
      case 'move-tune-up':
        return 'Ein Testwettkampf lässt sich nicht verschieben.';
      case 'move-activity':
        return 'Eine geplante Aktivität lässt sich nicht verschieben. Entferne sie und füge sie neu hinzu.';
      case 'move-logged':
        return 'Eine eingetragene Einheit lässt sich nicht verschieben.';
      case 'move-same-day':
        return 'Diese Einheit ist schon an diesem Tag. Wähle einen anderen Tag.';
      case 'move-other-week':
        return 'Eine Einheit lässt sich nur in ihre eigene Woche, die Woche davor oder die Woche danach verschieben.';
      case 'move-race-week':
        return 'Dein Wettkampf ist früh in dieser Woche, daher passt keine andere Einheit hinein.';
      case 'move-past-race':
        return 'Wähle einen Tag vor deinem Wettkampf.';
      case 'move-on-tune-up':
        return 'An diesem Tag ist ein Testwettkampf. Wähle einen anderen Tag.';
      case 'move-on-logged':
        return 'An diesem Tag ist schon eine Einheit eingetragen. Wähle einen anderen Tag.';

      case 'only-run':
        return `${capital(DO[problem.params.action])} kannst du nur Läufe.`;
      case 'time-trial':
        return `Einen Testlauf kannst du nicht ${DO[problem.params.action]}.`;
      case 'session-logged':
        return `Eine eingetragene Einheit kannst du nicht ${DO[problem.params.action]}.`;
      case 'cannot-shorten':
        return 'Diese Einheit lässt sich nicht kürzen.';
      case 'shorten-not-positive':
        return 'Gib eine Zahl über 0 ein.';
      case 'shorten-no-distance':
        return 'Diese Einheit hat keine Distanz, die sich kürzen lässt.';
      case 'shorten-not-shorter':
        return 'Gib weniger ein, als die Einheit jetzt hat.';
      case 'shorten-min-time':
        return `Gib mindestens ${problem.params.minutes} Minuten ein.`;
      case 'shorten-min-distance':
        return `Gib mindestens ${atLeast(problem.params.metres, unit)} ein.`;
      case 'shorten-min-run-walk':
        return 'So kurz kann dieses Geh-Lauf-Training nicht werden. Gib eine längere Zeit ein.';

      case 'trip-end-before-start':
        return 'Deine Zeit unterwegs kann nicht vor ihrem Beginn enden.';
      case 'trip-too-long':
        return `Du kannst höchstens ${problem.params.days} Tage unterwegs sein. Wenn du länger weg bist, starte einen neuen Plan.`;
      case 'trip-on-race':
      case 'trip-on-tune-up':
        return 'Der Wettkampftag darf nicht in die Zeit fallen, in der du unterwegs bist.';
      case 'ease-days':
        return `Wähle zwischen ${problem.params.min} und ${problem.params.max} Tagen.`;
      case 'ease-back-kind':
        return 'Langsam wieder einsteigen geht nur bei einem Wettkampfplan oder einem Grundlagenplan.';
      case 'ease-back-too-soon':
        return `Langsam wieder einsteigen kannst du erst nach mindestens ${problem.params.days} Tagen Pause.`;
      case 'no-suggestion':
        return 'Diesen Vorschlag gibt es nicht mehr.';

      case 'heat-range': {
        const { minC, maxC } = problem.params;
        const { least, most } = heat(minC, maxC, unit);
        return `Gib eine Temperatur zwischen ${least} und ${most} ein.`;
      }
      case 'no-hot-day':
        return 'Dieser Tag ist nicht als heiß markiert.';
      case 'second-hot-day':
        return `Am ${f.date(problem.params.date, 'short')} gibt es im Plan schon einen heißen Tag.`;
      case 'stay-too-long':
        return `Ein Aufenthalt kann höchstens ${problem.params.days} Tage dauern.`;
      case 'altitude-range': {
        const { minM, maxM } = problem.params;
        const { least, most } = altitude(minM, maxM, unit);
        return `Gib eine Höhe zwischen ${least} und ${most} ein.`;
      }
      case 'altitude-overlap':
        return 'Dieser Aufenthalt überschneidet sich mit einem anderen Höhenaufenthalt.';

      case 'not-monday':
      case 'start-before-log':
        return PICK_MONDAY;
      case 'changes-nothing':
        return 'Ändere mindestens eine Sache.';
      case 'no-effect':
        return 'Diese Änderung wirkt sich nicht auf die übrigen Wochen deines Plans aus.';
      case 'days-moved-runs':
        return 'Du hast mehr Läufe aus dieser Woche verschoben, als sie dann hätte. Verschiebe zuerst einen zurück oder beginne die Änderung eine Woche später.';
      case 'repeated-week': {
        const { what } = problem.params;
        return what === 'style'
          ? `In deinem Plan wird eine Woche wiederholt, deshalb lässt sich ${REPEATED[what]} nicht ändern.`
          : `In deinem Plan wird eine Woche wiederholt, deshalb lassen sich ${REPEATED[what]} nicht ändern.`;
      }

      case 'no-goal-race':
        return problem.params.for === 'goalTime'
          ? 'Eine Zielzeit gibt es nur in einem Plan mit Hauptwettkampf.'
          : 'Einen Testwettkampf gibt es nur in einem Plan mit Hauptwettkampf.';
      case 'no-goal-time':
        return 'Dein Plan hat keine Zielzeit, die sich entfernen lässt.';
      case 'tune-up-near-race':
        return `Wähle ein Datum, das mindestens ${timeSpan(problem.params.days)} vor deinem Wettkampf liegt.`;
      case 'tune-up-on-activity':
        return 'Für diesen Tag hast du eine Aktivität geplant. Wähle ein anderes Datum.';
      case 'tune-up-in-taper':
        return 'Wähle ein Datum vor dem Beginn deines Taperings.';
      case 'tune-up-near-another':
        return `Wähle ein Datum, das mindestens ${timeSpan(problem.params.days)} von deinem anderen Testwettkampf entfernt ist.`;
      case 'tune-up-on-log':
        return 'An diesem Tag bist du schon gelaufen. Wähle ein anderes Datum.';
      case 'tune-up-after-hard-day':
        return 'Direkt davor hast du einen harten Tag eingetragen. Wähle ein anderes Datum.';
      case 'tune-up-too-short':
      case 'tune-up-not-shorter':
        return `Wähle eine Distanz von mindestens ${atLeast(problem.params.minM, unit)}, die kürzer ist als dein Wettkampf.`;
      case 'tune-up-name':
        return `Gib dem Wettkampf einen Namen mit ${problem.params.minChars} bis ${problem.params.maxChars} Zeichen.`;
      case 'tune-up-no-fitness':
        return 'In deinem Plan fehlt ein Formwert, aus dem sich eine Wettkampfzeit vorhersagen lässt.';

      case 'activity-minutes':
        return `Gib eine Zeit zwischen ${problem.params.min} und ${problem.params.max} Minuten ein.`;
      case 'activity-on-race-day':
        return 'An diesem Tag ist ein Wettkampf. Wähle ein anderes Datum.';
      case 'activity-day-full':
        return `An diesem Tag sind schon ${problem.params.max} Aktivitäten. Wähle ein anderes Datum.`;
      case 'activity-after-plan':
        return 'Dieses Datum liegt nach dem Ende deines Plans. Wähle ein früheres Datum.';
      case 'only-activity':
        return 'Entfernen kannst du nur geplante Aktivitäten.';

      case 'birth-date':
        return 'Prüfe das Geburtsdatum.';
      case 'max-hr-range':
        return `Die maximale Herzfrequenz muss zwischen ${problem.params.min} und ${problem.params.max} liegen.`;
      case 'rest-hr-range':
        return `Der Ruhepuls muss zwischen ${problem.params.min} und ${problem.params.max} liegen.`;
      case 'zone-limit-range':
        return `Gib eine Zahl zwischen ${problem.params.min} und ${problem.params.max} ein.`;
      case 'zones-order':
        return 'Jede Zone muss höher enden als die davor.';
      case 'zones-above-max':
        return 'Zone 4 muss unter deiner maximalen Herzfrequenz enden.';

      case 'link-no-run':
        return RUN_GONE;
      case 'link-run-taken':
        return 'Dieser Lauf ist schon mit einer Einheit verknüpft.';
      case 'link-run-copy':
        return 'Das ist eine Kopie eines Laufs, der schon mit einer Einheit verknüpft ist.';
      case 'link-not-a-run':
        return 'Diese Einheit ist kein Lauf mehr in deinem Plan.';
      case 'link-session-taken':
        return 'Diese Einheit hast du ausgelassen, oder sie hat schon einen aufgezeichneten Lauf.';
      case 'link-session-waiting':
        return 'Bei dieser Einheit fehlen noch die Geschwindigkeiten vom Laufband.';
      case 'link-other-week':
        return 'Ein Lauf lässt sich nur mit einer Einheit derselben Woche, der Woche davor oder der Woche danach verknüpfen.';
      case 'link-speeds-missing':
        return 'Trage die Geschwindigkeiten vom Laufband ein, um diesen Lauf zu verknüpfen.';
      case 'link-speeds-not-asked':
        return 'Diese Einheit braucht keine Geschwindigkeiten vom Laufband.';
      case 'run-not-linked':
        return 'Dieser Lauf ist mit keiner Einheit deines Plans verknüpft.';

      case 'log-other-date':
        return 'Ein Lauf wird am Datum seiner Einheit eingetragen.';
      case 'log-after-today':
        return 'Dieser Lauf kommt erst noch. Eintragen kannst du ihn ab dem Tag, an dem er geplant ist.';
      case 'skip-reason-missing':
        return 'Wähle einen Grund für das Auslassen.';
      case 'effort-missing':
        return 'Wie anstrengend war dieser Lauf? Trage einen Wert ein.';
      case 'effort-range':
        return `Wähle eine Anstrengung von ${problem.params.min} bis ${problem.params.max}.`;
      case 'rep-speeds-missing':
        return 'Trage die Geschwindigkeit jeder Wiederholung ein.';
      case 'rep-speeds-not-asked':
        return 'Dieser Lauf braucht keine Geschwindigkeiten für Wiederholungen.';
      case 'rep-speeds-too-many':
      case 'rep-speeds-count':
        return plural(problem.params.count, {
          one: `Trage ${problem.params.count} Geschwindigkeit ein, für die eine Wiederholung.`,
          other: `Trage ${problem.params.count} Geschwindigkeiten ein, eine für jede Wiederholung.`,
        });
      case 'rep-speed-range': {
        const { least, most } = repSpeedLimits(problem.params, unit);
        return `Gib für die Wiederholungen Geschwindigkeiten zwischen ${f.trimmed(least, 1)} und ${f.measure(f.trimmed(most, 1), f.speedUnit(unit))} ein.`;
      }
      case 'rep-speed-step':
        return `Die Geschwindigkeit der Wiederholungen lässt sich in Schritten von ${f.measure(f.trimmed(problem.params.step, 1), f.speedUnit(problem.params.unit))} eingeben.`;

      case 'lined-start':
        return 'Wähle ein Startdatum nach dem heutigen Tag.';
      case 'next-moved-session':
        return 'Du hast eine Einheit aus den Wochen verschoben, die dein nächster Plan ersetzt. Verschiebe sie zuerst zurück.';
      case 'undo-loses-run':
        return 'Diese Änderung lässt sich nicht rückgängig machen, ohne dass einer deiner Läufe verloren geht.';
      case 'change-not-found':
        return 'Diese Änderung ist nicht mehr unter Änderungen zu finden.';
    }
  };
}
