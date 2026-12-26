import { distanceMetres } from '@plansays/engine';
import type { PlanKind, SkipReason, Style } from '@plansays/engine';
import type { NearDay, Place, ResultForm, StepGroup } from '../../codes.js';
import type { Shared } from '../../en/app/shared.js';
import type { Format, Measure } from '../../format.js';
import { pluralIn } from '../../plural.js';
import type { PluralForms } from '../../plural.js';
import { DISTANCE_LABELS, DISTANCE_TITLES } from '../distances.js';
import { distanceNames } from '../names.js';
import { PICK_MONDAY } from '../problems.js';
import { daysText } from './fragments.js';

const PLACE_NAMES: Record<Place, string> = {
  today: 'Heute',
  plan: 'Plan',
  weeks: 'Alle Wochen',
  yourPlans: 'Deine Pläne',
  paces: 'Paces und Zonen',
  changes: 'Änderungen',
  activity: 'Aktivität',
  allActivities: 'Alle Aktivitäten',
  records: 'Rekorde',
  fitness: 'Form',
  settings: 'Einstellungen',
  calendar: 'Kalender',
  garmin: 'Garmin, COROS und Suunto',
  server: 'Dein Server',
  data: 'Deine Daten',
  developer: 'Für Entwickler',
  run: 'Lauf',
  workout: 'Einheit',
  pastPlan: 'Früherer Plan',
};

const BACK_TO: Record<Place, string> = {
  today: 'Zurück zu Heute',
  plan: 'Zurück zum Plan',
  weeks: 'Zurück zu allen Wochen',
  yourPlans: 'Zurück zu deinen Plänen',
  paces: 'Zurück zu Paces und Zonen',
  changes: 'Zurück zu den Änderungen',
  activity: 'Zurück zu Aktivität',
  allActivities: 'Zurück zu allen Aktivitäten',
  records: 'Zurück zu den Rekorden',
  fitness: 'Zurück zur Form',
  settings: 'Zurück zu den Einstellungen',
  calendar: 'Zurück zum Kalender',
  garmin: 'Zurück zu Garmin, COROS und Suunto',
  server: 'Zurück zu deinem Server',
  data: 'Zurück zu deinen Daten',
  developer: 'Zurück zur Seite für Entwickler',
  run: 'Zurück zum Lauf',
  workout: 'Zurück zur Einheit',
  pastPlan: 'Zurück zum früheren Plan',
};

const NEAR_DAY_TITLES: Record<NearDay, string> = {
  yesterday: 'Gestern',
  today: 'Heute',
  tomorrow: 'Morgen',
};

const SKIP_REASON_TITLES: Record<SkipReason, string> = {
  ill: 'Krank',
  injured: 'Verletzt',
  noTime: 'Keine Zeit',
  tiredOrSore: 'Müde, Muskelkater',
  other: 'Sonstiges',
};

const STEP_GROUPS: Record<StepGroup, string> = {
  warmup: 'Einlaufen',
  main: 'Hauptteil',
  cooldown: 'Auslaufen',
};

const PLANS_BY_KIND: Record<Exclude<PlanKind, 'race'>, string> = {
  runWalk: 'Geh-Lauf-Plan',
  base: 'Grundlagenplan',
  recovery: 'Regenerationsplan',
};

// The fields of a race result. The longer one has "Längerer Wettkampf" above it
const RESULT_FIELDS: Record<ResultForm, { distance: string; time: string; date: string }> = {
  result: { distance: 'Gelaufene Distanz', time: 'Zeit', date: 'Datum' },
  longer: { distance: 'Längere Distanz', time: 'Zeit dafür', date: 'Datum dafür' },
};

type StyleChoice = { readonly label: string; readonly detail: string };

const VOLUMES: Record<Style['volume'], StyleChoice> = {
  steady: { label: 'Gleichmäßig', detail: 'Bleibt nahe an dem, was du jetzt läufst.' },
  progressive: {
    label: 'Steigend',
    detail: 'Steigt zum Wettkampftag hin an, mit leichteren Wochen dazwischen.',
  },
};

const DIFFICULTIES: Record<Style['difficulty'], StyleChoice> = {
  comfortable: { label: 'Angenehm', detail: 'Sanftere Einheiten, mehr lockeres Laufen.' },
  balanced: { label: 'Ausgewogen', detail: 'Etwa eine harte Einheit pro Woche.' },
  challenging: { label: 'Fordernd', detail: 'Jede zweite Woche zwei harte Einheiten.' },
};

const plural = pluralIn('de');

// Text that several areas of the app use
export function sharedText(f: Format): Shared {
  const { raceName } = distanceNames(f);
  const word = (text: string): Measure => [{ text, num: false }];
  const counted = (n: number, forms: PluralForms): Measure => [
    { text: String(n), num: true },
    ...word(plural(n, forms)),
  ];
  // In the dative, after "in" and "vor"
  const days = (n: number) => counted(n, { one: 'Tag', other: 'Tagen' });
  const weeks = (n: number) => counted(n, { one: 'Woche', other: 'Wochen' });

  return {
    // Buttons
    back: 'Zurück',
    cancel: 'Abbrechen',
    close: 'Schließen',
    continue: 'Weiter',
    done: 'Fertig',
    notNow: 'Nicht jetzt',
    previewChange: 'Vorschau anzeigen',
    remove: 'Entfernen',
    save: 'Speichern',

    place: PLACE_NAMES,
    backTo: BACK_TO,

    nearDayTitle: NEAR_DAY_TITLES,
    weekdayTitle: (date) => f.date(date, 'dayName'),
    skipReasonTitle: SKIP_REASON_TITLES,
    distanceLabel: DISTANCE_LABELS,
    distanceTitle: DISTANCE_TITLES,

    unplannedRun: 'Lauf',
    stepGroup: STEP_GROUPS,
    resultField: RESULT_FIELDS,

    style: {
      volume: 'Wochenumfang',
      volumeOption: VOLUMES,
      difficulty: 'Schwierigkeit',
      difficultyOption: DIFFICULTIES,
    },

    runDays: {
      perWeek: 'Läufe pro Woche',
      fewer: 'Weniger Läufe',
      more: 'Mehr Läufe',
      available: 'Mögliche Lauftage',
      longRun: 'Tag des langen Laufs',
      tooFew: (runs, picked) =>
        `Für ${runs} Läufe brauchst du ${runs} Tage, du hast aber nur ${daysText(picked)} ausgewählt. Nimm einen Tag dazu oder lauf seltener.`,
    },

    goalTimeHint: 'Das willst du am Wettkampftag laufen. Deine Paces ändern sich dadurch nicht.',
    distanceHint: `Gib die Distanz so ein: 5 oder ${f.trimmed(7.5, 1)}.`,
    raceTimeHint: 'Gib die Zeit so ein: 22:30 oder 1:05:00.',
    pickMonday: PICK_MONDAY,

    raceCountdown: (daysLeft) => {
      if (daysLeft === 0) return { label: 'Wettkampf', value: word('Heute') };
      if (daysLeft < 0) return { label: 'Wettkampf', value: [...word('vor'), ...days(-daysLeft)] };
      const full = Math.floor(daysLeft / 7);
      const rest = daysLeft % 7;
      return {
        label: 'Wettkampf in',
        value: [...(full > 0 ? weeks(full) : []), ...(rest > 0 ? days(rest) : [])],
      };
    },

    planName: (request, unit) => {
      if (request.kind !== 'race') return PLANS_BY_KIND[request.kind];
      const { name, distance } = request.race;
      return name || raceName({ distanceM: distanceMetres(distance) }, unit);
    },
  };
}
