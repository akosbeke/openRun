import { distanceMetres } from '@plansays/engine';
import type { PlanKind, SkipReason, Style } from '@plansays/engine';
import type { NearDay, Place, ResultForm, StepGroup } from '../../codes.js';
import type { Shared } from '../../en/app/shared.js';
import type { Format, Measure } from '../../format.js';
import { DISTANCE_LABELS, DISTANCE_TITLES } from '../distances.js';
import { distanceNames } from '../names.js';
import { ACTIVITY_TAB, ALL_ACTIVITIES, PREVIEW } from './fragments.js';

const PLACE_NAMES: Record<Place, string> = {
  today: 'Ma',
  plan: 'Terv',
  weeks: 'Összes hét',
  yourPlans: 'Terveid',
  paces: 'Tempók és zónák',
  changes: 'Módosítások',
  activity: ACTIVITY_TAB.title,
  allActivities: ALL_ACTIVITIES,
  records: 'Rekordok',
  fitness: 'Edzettség',
  settings: 'Beállítások',
  calendar: 'Naptár',
  garmin: 'Garmin, COROS és Suunto',
  server: 'Saját szerver',
  data: 'Saját adatok',
  developer: 'Fejlesztőknek',
  run: 'Futás',
  workout: 'Edzés',
  pastPlan: 'Korábbi terv',
};

const BACK_TO: Record<Place, string> = {
  today: 'Vissza a mai naphoz',
  plan: 'Vissza a tervhez',
  weeks: 'Vissza az összes héthez',
  yourPlans: 'Vissza a terveidhez',
  paces: 'Vissza a tempókhoz és zónákhoz',
  changes: 'Vissza a módosításokhoz',
  activity: `Vissza ${ACTIVITY_TAB.to}`,
  allActivities: 'Vissza az összes tevékenységhez',
  records: 'Vissza a rekordokhoz',
  fitness: 'Vissza az edzettséghez',
  settings: 'Vissza a beállításokhoz',
  calendar: 'Vissza a naptárhoz',
  garmin: 'Vissza a Garmin, COROS és Suunto oldalhoz',
  server: 'Vissza a saját szerverhez',
  data: 'Vissza a saját adatokhoz',
  developer: 'Vissza a fejlesztői oldalhoz',
  run: 'Vissza a futáshoz',
  workout: 'Vissza az edzéshez',
  pastPlan: 'Vissza a korábbi tervhez',
};

const NEAR_DAY_TITLES: Record<NearDay, string> = {
  yesterday: 'Tegnap',
  today: 'Ma',
  tomorrow: 'Holnap',
};

const SKIP_REASON_TITLES: Record<SkipReason, string> = {
  ill: 'Betegség',
  injured: 'Sérülés',
  noTime: 'Időhiány',
  tiredOrSore: 'Fáradtság, izomláz',
  other: 'Egyéb',
};

const STEP_GROUPS: Record<StepGroup, string> = {
  warmup: 'Bemelegítés',
  main: 'Fő rész',
  cooldown: 'Levezetés',
};

const PLANS_BY_KIND: Record<Exclude<PlanKind, 'race'>, string> = {
  runWalk: 'Futás-séta terv',
  base: 'Alapozó terv',
  recovery: 'Regeneráló terv',
};

// The fields of a race result
const RESULT_FIELDS: Record<ResultForm, { distance: string; time: string; date: string }> = {
  result: { distance: 'Az eredmény távja', time: 'Idő', date: 'Dátum' },
  longer: {
    distance: 'A hosszabb verseny távja',
    time: 'A hosszabb verseny ideje',
    date: 'A hosszabb verseny dátuma',
  },
};

type StyleChoice = { readonly label: string; readonly detail: string };

const VOLUMES: Record<Style['volume'], StyleChoice> = {
  steady: { label: 'Egyenletes', detail: 'Nagyjából annyi marad, amennyit most futsz.' },
  progressive: {
    label: 'Növekvő',
    detail: 'A verseny felé haladva nő, közben könnyített hetekkel.',
  },
};

const DIFFICULTIES: Record<Style['difficulty'], StyleChoice> = {
  comfortable: { label: 'Kényelmes', detail: 'Kíméletesebb edzések, több könnyű futás.' },
  balanced: { label: 'Kiegyensúlyozott', detail: 'Hetente nagyjából egy kemény edzés.' },
  challenging: { label: 'Kemény', detail: 'Minden második héten két kemény edzés.' },
};

// Text that several areas of the app use
export function sharedText(f: Format): Shared {
  const { raceName } = distanceNames(f);
  const word = (text: string): Measure => [{ text, num: false }];
  const counted = (n: number, unit: string): Measure => [
    { text: String(n), num: true },
    ...word(unit),
  ];

  return {
    // Buttons
    back: 'Vissza',
    cancel: 'Mégse',
    close: 'Bezárás',
    continue: 'Tovább',
    done: 'Kész',
    notNow: 'Most nem',
    previewChange: PREVIEW,
    remove: 'Törlés',
    save: 'Mentés',

    place: PLACE_NAMES,
    backTo: BACK_TO,

    nearDayTitle: NEAR_DAY_TITLES,
    // With a capital, which a weekday has only at the start
    weekdayTitle: (date) => {
      const name = f.date(date, 'dayName');
      return `${name.charAt(0).toUpperCase()}${name.slice(1)}`;
    },
    skipReasonTitle: SKIP_REASON_TITLES,
    distanceLabel: DISTANCE_LABELS,
    distanceTitle: DISTANCE_TITLES,

    unplannedRun: 'Futás',
    stepGroup: STEP_GROUPS,
    resultField: RESULT_FIELDS,

    style: {
      volume: 'Heti táv',
      volumeOption: VOLUMES,
      difficulty: 'Nehézség',
      difficultyOption: DIFFICULTIES,
    },

    runDays: {
      perWeek: 'Heti futások száma',
      fewer: 'Kevesebb futás',
      more: 'Több futás',
      available: 'Lehetséges futónapok',
      longRun: 'A hosszú futás napja',
      tooFew: (runs, picked) =>
        `${runs} futáshoz ${runs} nap kell, de csak ${picked} napot választottál. Adj hozzá egy napot, vagy fuss ritkábban.`,
    },

    goalTimeHint: 'Ezt szeretnéd futni a versenyen. A tempóid nem változnak tőle.',
    distanceHint: `Így írd be a távot: 5 vagy ${f.trimmed(7.5, 1)}.`,
    raceTimeHint: 'Így írd be az időt: 22:30 vagy 1:05:00.',
    pickMonday: 'Válassz egy mai vagy későbbi hétfőt a terveden belül.',

    // The words that say when stand after the number: "12 hét múlva", "10 napja"
    raceCountdown: (days) => {
      const label = 'Verseny';
      if (days === 0) return { label, value: word('Ma') };
      if (days < 0) return { label, value: counted(-days, 'napja') };
      const weeks = Math.floor(days / 7);
      const rest = days % 7;
      if (rest === 0) return { label, value: counted(weeks, 'hét múlva') };
      return {
        label,
        value: [...(weeks > 0 ? counted(weeks, 'hét') : []), ...counted(rest, 'nap múlva')],
      };
    },

    planName: (request, unit) => {
      if (request.kind !== 'race') return PLANS_BY_KIND[request.kind];
      const { name, distance } = request.race;
      return name || raceName({ distanceM: distanceMetres(distance) }, unit);
    },
  };
}
