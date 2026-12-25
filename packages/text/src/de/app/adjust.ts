import type { DistanceUnit, Trip } from '@plansays/engine';
import type { PlanText } from '../../en/app/plan.js';
import type { Format } from '../../format.js';
import { leastDistance } from '../../limits.js';
import type { Text } from '../../text.js';
import { distanceNames } from '../names.js';
import { NO_WEEK_LEFT } from '../problems.js';
import { proposalText } from './adjustProposal.js';
import { suggestionText } from './adjustSuggestion.js';

type RangeM = { readonly leastM: number; readonly mostM: number };
type RangeS = { readonly leastS: number; readonly mostS: number };

const RUNNING: Record<Trip['running'], string> = {
  none: 'Nein, ich mache Pause',
  easy: 'Ja, nur lockere Läufe',
};

// The sheets that change the plan or log a run, the preview of a change, and the suggestions
export function adjustText(f: Format, plan: PlanText): Text['adjust'] {
  const { sessionName } = distanceNames(f);

  const distances = ({ leastM, mostM }: RangeM, unit: DistanceUnit) =>
    `${f.measure(f.trimmed(leastDistance(leastM, unit), 1), unit)} und ${f.distance(mostM, unit)}`;
  const times = ({ leastS, mostS }: RangeS) =>
    `${Math.ceil(leastS / 60)} und ${f.minutes(Math.round(mostS / 60))}`;

  return {
    proposal: proposalText(f, plan),
    suggestion: suggestionText(f),

    title: 'Plan anpassen',
    note: 'Du siehst jede Änderung, bevor sie übernommen wird.',
    group: {
      life: 'Wenn etwas dazwischenkommt',
      add: 'Etwas hinzufügen',
      change: 'Den Plan ändern',
    },
    option: {
      away: { title: 'Unterwegs', sub: 'Pause oder lockere Läufe, danach sanfter Wiedereinstieg' },
      altitude: { title: 'Höhenaufenthalt', sub: 'Langsamere Paces in der Höhe' },
      ease: { title: 'Nicht ganz fit', sub: 'Leichtere Einheiten für 3–14 Tage' },
      tuneUp: {
        title: 'Testwettkampf hinzufügen',
        row: 'Testwettkampf',
        sub: 'Davor Tapering, danach Erholung',
        noRace: 'Nur für Pläne mit Hauptwettkampf.',
      },
      activity: {
        title: plan.today.addActivity,
        row: 'Aktivität',
        sub: 'Eine Wanderung, eine Radfahrt, ein Skitag',
      },
      raceTime: {
        title: 'Wettkampfzeit aktualisieren',
        row: 'Wettkampfzeit',
        sub: 'Deine Paces richten sich danach',
      },
      goalTime: {
        title: 'Zielzeit',
        sub: 'Für den Wettkampftag. Deine Paces bleiben gleich',
      },
      days: {
        title: 'Lauftage ändern',
        row: 'Lauftage',
        sub: 'Tage, langer Lauf, Läufe pro Woche',
      },
      style: { title: 'Umfang und Schwierigkeit', sub: 'Von gleichmäßig bis fordernd' },
    },

    sessionTitle: 'Diese Einheit ändern',
    sessionOption: {
      move: {
        title: 'Auf einen anderen Tag verschieben',
        sub: 'Bis zu eine Woche früher oder später',
        noFreeDay: 'Kein freier Tag zum Verschieben',
      },
      shorten: {
        title: 'Kürzen',
        sub: 'Gleiche Einheit, weniger Zeit',
        timeTrial: 'Ein Testlauf lässt sich nicht kürzen',
        shortest: 'Kürzer geht es nicht',
      },
      heat: {
        title: 'Heißer Tag',
        sub: 'Langsamere Paces wegen der Hitze',
        off: {
          logged: 'Schon eingetragen',
          past: 'Schon vorbei',
          noPaces: 'Ohne Pace-Vorgaben',
        },
      },
      startTime: { title: 'Startzeit', notSet: 'Nicht festgelegt' },
    },
    sessionRecorded: 'Schon aufgezeichnet',

    preview: 'Vorschau',
    from: 'Von',
    to: 'Bis',
    starting: 'Beginn',
    date: 'Datum',
    noWeekLeft: NO_WEEK_LEFT,
    dateProblem: {
      'date-past': 'Wähle ein Datum ab heute.',
      'date-outside-plan': 'Wähle ein Datum innerhalb deines Plans.',
    },
    startProblem: {
      past: 'Wähle ein Startdatum ab heute.',
      // A short date would end in a second full stop
      beforePlan: (planStart) => `Dein Plan beginnt am ${f.date(planStart, 'dayMonth')}.`,
      afterPlan: 'Dein Plan endet vor diesem Datum.',
    },
    startMonday: (date, when) => {
      const day = f.date(date, 'weekdayShort');
      if (when === 'today') return `${day} (heute)`;
      // "(nächste Woche)" after it is cut in the field on a narrow phone
      return when === 'nextWeek' ? `Nächsten ${day}` : day;
    },

    away: {
      runningQuestion: 'Läufst du, während du unterwegs bist?',
      running: RUNNING,
    },

    altitude: {
      elevation: { m: 'Höhe in m', ft: 'Höhe in ft' },
      hint: (noPacesAbove, unit) =>
        `Über ${f.elevation(noPacesAbove, unit)} läufst du nach Intensität und Puls.`,
    },

    ease: {
      length: 'Dauer',
      fewerDays: 'Weniger Tage',
      moreDays: 'Mehr Tage',
      illHint: 'Wenn du krank bist, mach lieber ganz Pause. Wähle dafür „Unterwegs“.',
    },

    activity: {
      type: 'Aktivität',
      minutes: 'Zeit in Minuten',
      effortHint: 'Optional. „Hart“ heißt, dass du es am nächsten Tag noch spürst.',
      note: 'Ein langer oder harter Lauf direkt davor oder danach wird verschoben oder gekürzt. Du siehst die Änderung vorher.',
    },

    tuneUp: {
      name: 'Name',
      distance: plan.session.figure.distance,
      other: 'Andere',
      otherDistance: { km: 'Andere Distanz in km', mi: 'Andere Distanz in Meilen' },
      goalTime: 'Zielzeit',
      goalTimeHint: 'Lass das Feld leer, um mit deiner Prognose zu rechnen.',
    },

    raceResult: 'Dein Wettkampfergebnis',

    goalTime: { time: plan.session.figure.time, clear: 'Zielzeit entfernen' },

    unit: {
      title: { km: 'Auch den Plan in Kilometern?', mi: 'Auch den Plan in Meilen?' },
      body: {
        km: 'Die Läufe werden auf runde Kilometer umgeplant, deshalb ändert sich der Wochenumfang ein wenig.',
        mi: 'Die Läufe werden auf runde Meilen umgeplant, deshalb ändert sich der Wochenumfang ein wenig.',
      },
    },

    move: {
      day: (sessions, unit) =>
        sessions.length === 0
          ? plan.rest.title
          : sessions.map((s) => sessionName(s, unit)).join(', '),
    },

    shorten: {
      length: { km: 'Länge in km', mi: 'Länge in Meilen' },
      minutes: 'Dauer in Minuten',
      between: (range, unit) =>
        `Zwischen ${'leastM' in range ? distances(range, unit) : times(range)}`,
      enterBetween: (range, unit) => `Gib eine Länge zwischen ${distances(range, unit)} ein.`,
    },

    heat: {
      title: (date, today) =>
        date === today ? 'Hitze heute' : `Hitze am ${f.date(date, 'short')}`,
      temperature: { C: 'Temperatur in °C', F: 'Temperatur in °F' },
      hint: (from, noPacesFrom, unit) =>
        `Ab ${f.temperature(from, unit)} werden die Paces langsamer. Ab ${f.temperature(noPacesFrom, unit)} läufst du nach Intensität und Puls.`,
      clear: 'Doch nicht heiß',
    },

    startTime: { time: 'Uhrzeit', remove: 'Uhrzeit entfernen' },

    log: {
      outcome: 'Gelaufen?',
      where: 'Wo du gelaufen bist',
      ranAt: {
        treadmill: plan.session.page.where.treadmill,
        outdoors: plan.session.page.where.outdoor,
      },
      addPaces: 'Paces der Wiederholungen eintragen',
      addPacesHint: 'Sie zählen für deine Pace-Vorschläge.',
      rep: (n) => `${n}. Wiederholung`,
      faster: 'Schneller',
      slower: 'Langsamer',
      effort: 'Anstrengung',
      reason: 'Grund',
    },

    replace: {
      title: 'Neuen Plan starten?',
      body: 'Dein aktueller Plan bleibt unter „Frühere Pläne“ erhalten, als abgebrochen.',
      confirm: 'Neuen Plan starten',
    },
  };
}
