import { pluralIn } from '../../plural.js';
import type { Text } from '../../text.js';

const plural = pluralIn('de');
const AGAIN = 'Plan Says Run versucht es erneut, wenn du die App das nächste Mal öffnest.';

export const GARMIN: Text['garmin'] = {
  row: {
    on: 'Ein',
    off: 'Aus',
    notUpdated: 'Wird nicht aktualisiert',
    notOnWatch: 'Läufe kommen nicht auf deiner Uhr an',
    notSaved: 'Auswahl ließ sich nicht speichern',
    notRemoved: 'Läufe ließen sich nicht entfernen',
  },
  service: 'intervals.icu',
  connecting: 'Wird verbunden…',
  steps: {
    link: {
      title: '1. Uhr bei intervals.icu verknüpfen',
      sub: 'Leg dort ein kostenloses Konto an. Setz unter „Settings“, „Connections“ bei Garmin, COROS oder Suunto den Haken bei „Upload planned workouts“ und erlaube den Zugriff.',
    },
    connect: {
      title: '2. intervals.icu verbinden',
      sub: 'Melde dich dort an und erlaube Plan Says Run, deine Läufe zu senden.',
    },
  },
  offer:
    'Deine geplanten Läufe gehen an intervals.icu, eine kostenlose Trainingsseite, die sie an Garmin, COROS oder Suunto weitergibt. Wenn dort noch keine Schwellenpace fürs Laufen steht, trägt Plan Says Run die aus deinem Plan ein. Suunto ist experimentell.',
  note: 'Deine geplanten Läufe gehen an intervals.icu, das sie an Garmin, COROS oder Suunto weitergibt. Sie werden aktualisiert, während Plan Says Run geöffnet ist. Garmin bekommt die Läufe der nächsten 7 Tage, heute eingeschlossen. Neue können ein paar Minuten brauchen. Suunto ist experimentell.',
  connectedAs: (name) => `Verbunden als ${name}`,
  connected: 'Verbunden',
  problem: {
    noCalendar:
      'Plan Says Run braucht deinen Kalender in intervals.icu, um deine Läufe zu senden. Verbinde es noch einmal und erlaube den Zugriff.',
    noSignIn: 'Die Anmeldung wurde nicht abgeschlossen. Versuche es noch einmal.',
    notSaved:
      'Die Verbindung ließ sich auf diesem Telefon nicht speichern. Versuche es noch einmal.',
    offline:
      'intervals.icu ist nicht erreichbar. Prüfe deine Internetverbindung und versuche es noch einmal.',
  },
  updating: 'Wird aktualisiert…',
  upToDate: 'Aktuell',
  sent: (runs) =>
    runs === 0
      ? 'Keine Läufe in den nächsten 14 Tagen'
      : plural(runs, { one: `${runs} Lauf gesendet`, other: `${runs} Läufe gesendet` }),
  checking: 'Es wird geprüft, ob sie auf deiner Uhr ankommen…',
  unknown: 'Plan Says Run kann nicht prüfen, ob sie auf deiner Uhr ankommen.',
  offline: { title: 'intervals.icu ist nicht erreichbar', sub: AGAIN },
  failed: { title: 'Läufe ließen sich nicht aktualisieren', sub: AGAIN },
  ended: {
    title: 'Zugriff beendet',
    sub: 'Deine Läufe werden nicht aktualisiert. Verbinde intervals.icu noch einmal, damit es weitergeht.',
  },
  unreadable: {
    title: 'Wird nicht aktualisiert',
    sub: 'Einige deiner gespeicherten Trainingsdaten ließen sich nicht lesen. Schließe Plan Says Run und öffne es wieder, oder starte einen neuen Plan.',
  },
  noWatch: {
    title: 'Keine Uhr verbunden',
    sub: 'Setz in intervals.icu unter „Settings“, „Connections“ bei Garmin, COROS oder Suunto den Haken bei „Upload planned workouts“ und erlaube den Zugriff.',
  },
  uploadOff: {
    title: 'Upload ist ausgeschaltet',
    sub: 'Setz in intervals.icu unter „Settings“, „Connections“ bei deiner Uhr den Haken bei „Upload planned workouts“.',
  },
  refused: (runs) => ({
    title: plural(runs, {
      one: `${runs} Lauf kam nicht auf deiner Uhr an`,
      other: `${runs} Läufe kamen nicht auf deiner Uhr an`,
    }),
    sub: 'Garmin, COROS oder Suunto hat das abgelehnt. Die anderen Läufe sind aktuell.',
  }),
  unsent: (runs) => ({
    title: plural(runs, {
      one: `${runs} Lauf ließ sich nicht senden`,
      other: `${runs} Läufe ließen sich nicht senden`,
    }),
    sub: `Die anderen Läufe sind aktuell. ${AGAIN}`,
  }),
  noThreshold: {
    title: 'Keine Schwellenpace',
    sub: 'Ohne eine Schwellenpace fürs Laufen in intervals.icu zeigt deine Uhr die Paces vielleicht nicht an. Du kannst sie dort in den Einstellungen eintragen.',
  },
  openSettings: 'Einstellungen von intervals.icu',
  connectAgain: 'Erneut verbinden',
  disconnect: {
    action: 'Verbindung trennen',
    title: 'Verbindung zu intervals.icu trennen?',
    note: 'Plan Says Run entfernt deine nächsten Läufe aus intervals.icu und damit auch aus Garmin, COROS oder Suunto. Andere Trainings bleiben.',
    ended:
      'Der Zugriff ist beendet, deshalb kann Plan Says Run deine nächsten Läufe nicht aus intervals.icu entfernen. Wenn sie entfernt werden sollen, verbinde es zuerst noch einmal. Wenn du die Verbindung jetzt trennst, kannst du sie dort selbst löschen.',
    anyway: 'Trotzdem trennen',
  },
  removal: {
    pending: 'Deine Läufe werden aus intervals.icu entfernt…',
    left: 'Läufe der nächsten 14 Tage sind vielleicht noch in intervals.icu. Du kannst sie dort löschen.',
    notKept:
      'Deine Auswahl ließ sich nicht speichern. Vielleicht ist intervals.icu wieder verbunden, wenn du Plan Says Run das nächste Mal öffnest. Trenne die Verbindung dann noch einmal.',
    failed: `Deine Läufe ließen sich nicht aus intervals.icu entfernen. ${AGAIN}`,
  },
  stopped: 'Deine Läufe kommen nicht auf deiner Uhr an. Tippe hier für den Grund.',
};
