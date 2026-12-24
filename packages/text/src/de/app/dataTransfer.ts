import type { LostData, RestoreProblem } from '../../codes.js';
import type { Shared } from '../../en/app/shared.js';
import type { Format } from '../../format.js';
import { lostNames } from '../../lostData.js';
import { pluralIn } from '../../plural.js';
import { planLine } from '../../restoredPlan.js';
import type { Text } from '../../text.js';

type RestoreText = Text['data']['restore'];

export const exportText: Text['data']['exports'] = {
  note: 'Die Dateien enthalten deine Herzfrequenz und deinen Trainingsverlauf. Sie landen nur dort, wo du sie speicherst.',
  json: { title: 'Alles exportieren', format: 'JSON' },
  csv: { title: 'Läufe exportieren', format: 'CSV' },
  current: 'Jetzigen Stand exportieren',
  preparing: 'Wird vorbereitet …',
  problem: {
    gaps: 'Einige Daten ließen sich nicht lesen und fehlen in der Datei.',
    failed:
      'Die Datei ließ sich nicht erstellen. Versuche es erneut und gib etwas Speicherplatz frei, wenn es weiter nicht klappt.',
  },
};

const RESTORE_PROBLEMS: Record<Exclude<RestoreProblem, 'unreadableHere'>, string> = {
  notExport: 'Das ist kein Export von Plan Says Run.',
  older:
    'Diese Datei stammt aus einer früheren Testversion von Plan Says Run und lässt sich nicht wiederherstellen.',
  newer:
    'Diese Datei stammt aus einer neueren Version von Plan Says Run. Aktualisiere zuerst die App.',
  failed: 'Das Wiederherstellen hat nicht geklappt. Es wurde nichts geändert.',
  tooBig:
    'Diese Datei ist zu groß für den Speicher dieses Browsers. Stelle sie auf einem iPhone wieder her.',
};

const plural = pluralIn('de');

const aRaceResult = () => 'ein Wettkampfergebnis';

// In the order they are listed
const LOST: Record<LostData, (n: number) => string> = {
  run: (n) => plural(n, { one: `${n} Lauf`, other: `${n} Läufe` }),
  activity: (n) => plural(n, { one: `${n} Aktivität`, other: `${n} Aktivitäten` }),
  track: (n) => plural(n, { one: `Details zu ${n} Lauf`, other: `Details zu ${n} Läufen` }),
  pastPlan: (n) => plural(n, { one: `${n} früherer Plan`, other: `${n} frühere Pläne` }),
  history: (n) => plural(n, { one: `${n} Änderung`, other: `${n} Änderungen` }),
  log: (n) => plural(n, { one: `${n} Eintrag`, other: `${n} Einträge` }),
  nextPlan: () => 'der nächste Plan',
  linedUp: () => 'der vorgemerkte Plan',
  raceResult: aRaceResult,
  racePlanId: aRaceResult,
  fitness: () => 'der Formverlauf',
  startTimes: () => 'die Startzeiten',
  unit: () => 'die Maßeinheit',
  theme: () => 'das Design',
  language: () => 'die Sprache',
  heartRate: () => 'die Herzfrequenz-Einstellungen',
  runs: () => 'die Läufe',
  activities: () => 'die Aktivitäten',
  pastPlans: () => 'die früheren Pläne',
};

export function restoreText(f: Format, { planName }: Shared, unreadableHere: string): RestoreText {
  const plan = planLine(f, planName);
  const added = (n: number) => `${n} hinzugefügt`;

  return {
    title: 'Aus einer Datei wiederherstellen',
    disconnectFirst:
      'Trenne die Verbindung zu deinem Server, um aus einer Datei wiederherzustellen.',
    reading: 'Wird gelesen …',
    restoring: 'Wird wiederhergestellt …',
    confirm: 'Wiederherstellen',
    problem: { ...RESTORE_PROBLEMS, unreadableHere },

    saved: (date) => `Gespeichert: ${f.date(date, 'long')}`,
    label: {
      plan: 'Dein Plan',
      pastPlans: 'Frühere Pläne',
      runs: 'Läufe',
      activities: 'Aktivitäten',
      startTimes: 'Startzeiten',
      unlogged: 'Seit dem Speichern dieser Datei',
      lost: 'Nicht lesbar',
    },
    plan,
    toPastPlans: (line, unit) => `Kommt zu den früheren Plänen: ${plan(line, unit)}`,
    noPlan: (why, planHere) => {
      const what =
        why === 'none'
          ? 'Diese Datei enthält keinen Plan.'
          : 'Der Plan in dieser Datei lässt sich nicht lesen.';
      return planHere ? `${what} Dein Plan hier bleibt.` : what;
    },
    pastPlans: added,
    runs: (n, here) => (here > 0 ? `${added(n)} · ${here} schon hier` : added(n)),
    activities: (n, listUnreadable) => {
      if (!listUnreadable) return added(n);
      return n > 0
        ? `Die Liste hier lässt sich nicht lesen und wird ersetzt · ${added(n)}`
        : 'Die Liste hier lässt sich nicht lesen';
    },
    startTimes: (n) =>
      plural(n, {
        one: `${n} Startzeit hier wird gelöscht oder geändert`,
        other: `${n} Startzeiten hier werden gelöscht oder geändert`,
      }),
    unlogged: (n) =>
      plural(n, {
        one: `${n} Lauf bleibt unter „Aktivität“, ist aber nicht im Plan eingetragen`,
        other: `${n} Läufe bleiben unter „Aktivität“, sind aber nicht im Plan eingetragen`,
      }),
    lost: (counts) => lostNames(LOST, counts),
    incomplete: 'Beim Speichern dieser Datei fehlten schon einige Daten.',
  };
}

export const removeText: Text['data']['remove'] = {
  title: 'Meine Daten löschen',
  confirm: 'Alles löschen',
  deleting: 'Wird gelöscht …',
  unreadable:
    'Einige deiner Daten ließen sich nicht lesen, sind aber noch da. Bevor du sie löschst, schließe Plan Says Run und öffne es wieder.',
  from: {
    iPhone: 'Wird von diesem iPhone gelöscht',
    browser: 'Wird aus diesem Browser gelöscht',
  },
  what: 'Deine Pläne, deine Läufe, dein Formverlauf und deine Einstellungen',
  fromWatch: 'Wird von deiner Watch entfernt',
  watchWhat: 'Die Einheiten, die Plan Says Run geplant hat',
  calendarWhat: 'Die Einheiten, die Plan Says Run in seinen Kalender eingetragen hat',
  kept: 'Wird nicht gelöscht',
  keptWhat: {
    iPhone: 'Läufe in Apple Health, von dir exportierte Dateien und iPhone-Backups',
    browser: 'Von dir exportierte Dateien',
  },
  disconnects: (host) =>
    `Das trennt auch die Verbindung zu „${host}“. Der Server behält seine Kopie.`,
  final: 'Das lässt sich nicht rückgängig machen.',
  failed: 'Deine Daten ließen sich nicht löschen. Es wurde nichts geändert.',
};
