import type { DistanceUnit, Level, PlanKind, PlanRequest, StrengthPrefs } from '@plansays/engine';
import type { SetupStep, StartChoice } from '../../codes.js';
import type { Shared } from '../../en/app/shared.js';
import type { Format } from '../../format.js';
import { pluralIn } from '../../plural.js';
import type { Rich } from '../../rich.js';
import type { Text } from '../../text.js';
import { daysText, weeksText } from './fragments.js';
import { builtFromText } from './setupBuiltFrom.js';

type Choice = { readonly label: string; readonly detail: string };
type InUnit = Record<DistanceUnit, string>;

const STEPS: Text['setup']['step'] = {
  kind: {
    eyebrow: 'Neuer Plan',
    title: 'Was kommt als Nächstes?',
    why: 'Wähle, worum es in den nächsten Wochen gehen soll.',
  },
  race: {
    eyebrow: 'Der Wettkampf',
    title: 'Welcher Wettkampf?',
    why: 'Für wellige und hügelige Strecken bekommst du mehr Einheiten am Berg.',
  },
  base: {
    eyebrow: 'Grundlage aufbauen',
    title: 'Wie viel, wie lange?',
    why: 'Der Wochenumfang steigt bis zu deiner Obergrenze und bleibt dann dort.',
  },
  recovery: {
    eyebrow: 'Regenerieren',
    title: 'Welchen Wettkampf bist du gelaufen?',
    why: 'Nach längeren Wettkämpfen brauchst du mehr lockere Tage, bevor wieder harte Läufe kommen.',
  },
  you: {
    eyebrow: 'Über dich',
    title: 'Wie läufst du zurzeit?',
    why: 'Dein Niveau bestimmt, wie schnell sich der Plan steigert.',
  },
  week: {
    eyebrow: 'Deine Woche',
    title: 'Wann kannst du laufen?',
    why: 'Wir verteilen die Läufe auf deine Tage und halten Abstand zwischen harten Tagen.',
  },
  fitness: {
    eyebrow: 'Aktuelle Form',
    title: 'Hast du ein aktuelles Ergebnis?',
    why: 'Daraus berechnen wir deine Paces fürs Training. Nimm aus den letzten Monaten einen Wettkampf oder einen Lauf, bei dem du allein alles gegeben hast.',
  },
  runWalk: {
    eyebrow: 'Aktuelle Form',
    title: 'Wie lange kannst du ohne Pause laufen?',
    why: 'Danach richten sich deine ersten Geh-Lauf-Intervalle. Gehpausen gehören zum Plan.',
  },
  start: {
    eyebrow: 'Startdatum',
    title: 'Wann fängst du an?',
    why: 'Eine kurze erste Woche ist kein Problem. Der Plan zählt die Wochen ab deinem Startdatum.',
  },
  strength: {
    eyebrow: 'Krafttraining',
    title: 'Krafttraining neben dem Laufen?',
    why: 'Für Krafttage bekommst du eine einfache Checkliste. Das Beintraining liegt dort, wo es zu deinen Läufen passt.',
  },
  style: {
    eyebrow: 'Trainingsstil',
    title: 'Wie soll sich das Training anfühlen?',
    why: 'Wir empfehlen einen Stil anhand deines Niveaus und deiner früheren Verletzungen. Ändere ihn, wenn er nicht zu dir passt.',
  },
  preview: { eyebrow: 'Dein nächster Plan', title: 'Dein Plan' },
};

const KINDS: Record<PlanKind, Choice> = {
  race: {
    label: 'Für einen Wettkampf trainieren',
    detail: 'Mit einem Datum und einer Distanz als Ziel.',
  },
  runWalk: {
    label: 'Mit dem Laufen anfangen',
    detail: 'Laufen und Gehen im Wechsel, bis du 30 Minuten durchlaufen kannst.',
  },
  base: {
    label: 'Grundlage aufbauen',
    detail: 'Überwiegend lockere Läufe, kein Wettkampf. Gut zwischen zwei Zielen.',
  },
  recovery: { label: 'Regenerieren', detail: 'Ruhige, lockere Wochen nach einem Wettkampf.' },
};

const COURSES: Record<Extract<PlanRequest, { kind: 'race' }>['race']['elevation'], string> = {
  flat: 'Flach',
  rolling: 'Wellig',
  hilly: 'Hügelig',
};

const inBoth = (text: string): InUnit => ({ km: text, mi: text });

// No word for the runner, which would need a gender
const LEVELS: Record<Level, { label: string; detail: InUnit }> = {
  1: {
    label: 'Neu dabei',
    detail: {
      km: 'Du fängst gerade an oder läufst weniger als 15 km pro Woche.',
      mi: 'Du fängst gerade an oder läufst weniger als 10 Meilen pro Woche.',
    },
  },
  2: {
    label: 'Wieder dabei',
    detail: inBoth('Du bist früher schon gelaufen und baust gerade wieder auf.'),
  },
  3: {
    label: 'Regelmäßig',
    detail: {
      km: 'Du läufst in den meisten Wochen und schaffst 5 km ohne Mühe.',
      mi: 'Du läufst in den meisten Wochen und schaffst 3 Meilen ohne Mühe.',
    },
  },
  4: {
    label: 'Fortgeschritten',
    detail: {
      km: 'Du läufst regelmäßig 10 km oder mehr und machst auch strukturierte Einheiten.',
      mi: 'Du läufst regelmäßig 6 Meilen oder mehr und machst auch strukturierte Einheiten.',
    },
  },
  5: {
    label: 'Ambitioniert',
    detail: inBoth(
      'Du trainierst für Wettkämpfe, in den meisten Wochen mit Intervallen und Tempodauerläufen.',
    ),
  },
};

// Answers to "Krafttraining neben dem Laufen?"
const STRENGTH_MODES: Record<'off' | 'checklist' | 'openGym', Choice> = {
  off: { label: 'Nein', detail: 'Nur Laufen.' },
  checklist: {
    label: 'Mit Checkliste',
    detail: 'Eine kurze Liste für Krafttage. Abhaken und fertig.',
  },
  openGym: { label: 'Mit openGym', detail: 'Sätze und Gewichte aus deinem openGym.' },
};

const FOCUSES: Record<StrengthPrefs['focus'], Choice> = {
  running: {
    label: 'Kraft fürs Laufen',
    detail: 'Beine, Rumpf, Hüfte und Füße. Kein Oberkörper.',
  },
  overall: { label: 'Allgemeine Kraft', detail: 'Beine, Oberkörper und Rumpf.' },
};

const EQUIPMENT: Record<StrengthPrefs['equipment'], Choice> = {
  gym: { label: 'Fitnessstudio', detail: 'Langhanteln, Geräte und Kabelzüge.' },
  dumbbells: {
    label: 'Kurzhanteln zu Hause',
    detail: 'Kurzhanteln oder Kettlebells und eine Bank oder ein Stuhl.',
  },
  none: {
    label: 'Ohne Geräte',
    detail: 'Dein eigenes Körpergewicht, eine Wand und eine Stufe.',
  },
};

const LEG_DAYS: Record<StrengthPrefs['legDay'], Choice> = {
  withHardRuns: {
    label: 'An Tagen mit harten Läufen',
    detail: 'Harte Tage hart, lockere Tage locker. Am nächsten Ruhetag erholst du dich von beidem.',
  },
  separate: {
    label: 'An eigenen Tagen',
    detail:
      'An lockeren Tagen oder Ruhetagen. Moderate und schwere Einheiten liegen mindestens zwei Tage vor einem harten Lauf.',
  },
};

// Links from the preview to the answer that stops the plan
const CHANGE: Record<Exclude<SetupStep, 'kind' | 'preview'>, string> = {
  race: 'Wettkampf ändern',
  base: 'Grundlagenplan ändern',
  recovery: 'Gelaufenen Wettkampf ändern',
  you: 'Niveau ändern',
  week: 'Deine Woche ändern',
  fitness: 'Angaben zur Form ändern',
  runWalk: 'Angaben zur Form ändern',
  start: 'Startdatum ändern',
  strength: 'Krafttraining ändern',
  style: 'Trainingsstil ändern',
};

const optional = (label: string): Rich<'optional'> => [
  `${label} `,
  { mark: 'optional', text: '(optional)' },
];

const plural = pluralIn('de');

// The questions a new plan is made from, and its preview
export function setupText(f: Format, { nearDayTitle }: Shared): Text['setup'] {
  const START_CHOICES: Record<StartChoice, string> = {
    today: nearDayTitle.today,
    tomorrow: nearDayTitle.tomorrow,
    nextMonday: 'Nächsten Montag',
    earliest: 'Frühester sinnvoller Start',
  };

  return {
    step: STEPS,
    nextPlan: {
      eyebrow: 'Nächster Plan',
      startTitle: 'Start deines nächsten Plans',
      startWhy: 'Er beginnt, wenn dein aktueller Plan vorbei ist.',
    },
    progress: (step, steps) => `Schritt ${step} von ${steps}`,
    recommended: 'Empfohlen',

    kind: KINDS,

    race: {
      name: optional('Name'),
      date: 'Datum',
      distance: 'Distanz',
      customDistance: 'Andere',
      distanceIn: { km: 'Distanz in km', mi: 'Distanz in Meilen' },
      course: 'Strecke',
      courseOption: COURSES,
      goalTime: optional('Zielzeit'),
    },

    base: {
      ceiling: { km: 'Obergrenze pro Woche, km', mi: 'Obergrenze pro Woche, Meilen' },
      lowerCeiling: 'Niedrigere Obergrenze',
      higherCeiling: 'Höhere Obergrenze',
      length: 'Dauer',
      weeks: weeksText,
      openEnded: {
        label: 'Ohne Enddatum',
        detail: 'Läuft weiter, bis du einen anderen Plan startest.',
      },
    },

    recovery: { distance: 'Distanz', date: 'Wettkampfdatum' },

    you: {
      level: 'Niveau',
      levelOption: LEVELS,
      injuryQuestion: 'Hattest du in den letzten 12 Monaten eine Laufverletzung?',
      injuryWhy: 'Wenn ja, steigern wir den Umfang vorsichtiger und lassen mehr Tage locker.',
      injuries: 'Verletzungen in den letzten 12 Monaten',
      no: 'Nein',
      yes: 'Ja',
      injuryNotes: optional('Was ist passiert?'),
    },

    fitness: {
      noResult: 'Kein Ergebnis',
      noRecentTime: {
        label: 'Keine aktuelle Zeit',
        detail:
          'Wir schätzen deine Form anhand deines Niveaus und prüfen sie früh im Plan mit einem Testlauf.',
      },
      longerRace: optional('Längerer Wettkampf'),
      addLongerRace: 'Längeren Wettkampf hinzufügen (optional)',
      weeklyDistance: { km: 'km/Woche, letzte 4 Wochen', mi: 'Meilen/Woche, letzte 4 Wochen' },
      longestRun: { km: 'Längster Lauf, km', mi: 'Längster Lauf, Meilen' },
      timeHint: 'Gib die Zeit so ein: 52:00 oder 1:45:30.',
      futureDate: 'Dieses Datum liegt in der Zukunft.',
    },

    runWalk: {
      minutes: 'Minuten in lockerem Tempo',
      fewerMinutes: 'Weniger Minuten',
      moreMinutes: 'Mehr Minuten',
      commonAnswers: 'Häufige Antworten',
      notYet: {
        label: 'Noch nicht',
        detail: 'Wir fangen mit kurzen Laufabschnitten an, dazwischen gehst du.',
      },
      canRun: (n) => plural(n, { one: `${n} Minute`, other: `${n} Minuten` }),
    },

    start: {
      date: 'Startdatum',
      choice: START_CHOICES,
      planLength: weeksText,
      noStartFits: [
        'Zu diesem Wettkampf passt kein Startdatum. ',
        { mark: 'link', text: 'Wettkampfdatum ändern' },
      ],
    },

    strength: {
      mode: 'Krafttraining',
      modeOption: STRENGTH_MODES,
      later: 'Später',
      focus: 'Schwerpunkt',
      focusOption: FOCUSES,
      equipment: 'Ausstattung',
      equipmentOption: EQUIPMENT,
      sessionLength: 'Dauer einer Einheit',
      sessionsPerWeek: 'Einheiten pro Woche',
      fewerSessions: 'Weniger Einheiten',
      moreSessions: 'Mehr Einheiten',
      days: 'Mögliche Krafttage',
      tooFewDays: (sessions, picked) =>
        `Für ${sessions} Einheiten brauchst du ${sessions} Tage, du hast aber nur ${daysText(picked)} ausgewählt. Nimm einen Tag dazu oder mach seltener Krafttraining.`,
      legDay: 'Wann ist Beintag?',
      legDayOption: LEG_DAYS,
    },

    preview: {
      create: 'Plan erstellen',
      dates: f.dateRange,
      planLength: weeksText,
      openEnded: 'ohne Enddatum',
      warnings: 'Hinweise',
      leftOut: (session, date) =>
        `${session}, ${f.date(date, 'weekdayShort')}: Diese Einheit fällt weg, weil dein nächster Plan dann schon läuft. Wenn du sie behalten willst, verschiebe sie zuerst auf einen früheren Tag.`,
      builtFrom: 'Deine Angaben',
      change: CHANGE,
    },

    builtFrom: builtFromText(f),

    problem: { general: 'Aus diesen Angaben lässt sich kein Plan erstellen.' },
    // Beside a start date
    startProblem: {
      'plan-too-short': ({ params }) =>
        `Dieser Start liegt zu nah am Wettkampftag. Der Wettkampf braucht mindestens ${params.minWeeks} Wochen Training. Wähle ein späteres Wettkampfdatum.`,
      'race-before-start':
        'Der Wettkampf ist an diesem Tag oder schon davor. Wähle ein späteres Wettkampfdatum.',
    },
    nextPlanProblem: {
      'plan-too-short':
        'Dieser Wettkampf kommt zu früh. Nach deinem aktuellen Plan bleibt dafür nicht genug Zeit. Wähle einen späteren Wettkampf.',
      'plan-too-long':
        'Dieser Wettkampf ist zu weit weg, um direkt nach deinem aktuellen Plan dafür zu trainieren. Wähle einen früheren Wettkampf oder richte den Plan später ein, wenn du nur noch locker läufst.',
    },
  };
}
