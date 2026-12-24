import type {
  Device,
  LeftByDelete,
  RefusalReason,
  SyncedChange,
  SyncedOperation,
} from '../../codes.js';
import type { Shared } from '../../en/app/shared.js';
import type { ChangeContext, ChangeText } from '../../en/changes.js';
import type { ProblemText } from '../../en/problems.js';
import type { Format } from '../../format.js';
import type { Text } from '../../text.js';
import { serverText } from './dataServer.js';
import { exportText, removeText, restoreText } from './dataTransfer.js';

const OPERATIONS: Record<SyncedOperation, string> = {
  undo: 'Rückgängig gemacht',
  dismissSuggestion: 'Vorschlag verworfen',
  logSession: 'Einheit eingetragen',
  startPlan: 'Neuer Plan',
  lineUp: 'Nächster Plan',
  removeLined: 'Nächster Plan entfernt',
  dismissGoal: 'Zielauswahl ausgeblendet',
  setRaceResult: 'Wettkampfergebnis',
  advance: 'Nächster Plan gestartet',
  setUnit: 'Maßeinheit',
  setHr: 'Herzfrequenz-Einstellung',
  setStartTime: 'Startzeit',
  recordRuns: 'Lauf eingetragen',
  deleteRuns: 'Läufe gelöscht',
  linkRun: 'Lauf verknüpft',
  unlinkRun: 'Verknüpfung gelöst',
  recordActivities: 'Aktivität eingetragen',
  deleteActivities: 'Aktivitäten gelöscht',
  importRuns: 'Läufe importiert',
};

const DELETED: Record<Device, string> = {
  iPhone: 'Deine Daten wurden von diesem iPhone gelöscht.',
  browser: 'Deine Daten wurden aus diesem Browser gelöscht.',
};

// After DELETED
const LEFT: Record<LeftByDelete, string> = {
  watch:
    'Auf deiner Watch sind vielleicht noch Einheiten. Plan Says Run versucht weiter, sie zu entfernen.',
  calendar:
    'Der Kalender mit deinen Einheiten ist vielleicht noch da, ebenso die Liste seiner Einträge in der App. Plan Says Run versucht weiter, beides zu entfernen.',
  watchAndCalendar:
    'Auf deiner Watch sind vielleicht noch Einheiten. Der Kalender mit deinen Einheiten ist vielleicht noch auf diesem iPhone, ebenso die Liste seiner Einträge in der App. Plan Says Run versucht weiter, alles zu entfernen.',
};

// A connect and a restore need everything stored here
const UNREADABLE_HERE =
  'Einige gespeicherte Dateien lassen sich gerade nicht lesen. Öffne Plan Says Run neu und versuche es erneut.';

const UNDONE: Record<Device, string> = {
  iPhone: 'Etwas ist schiefgelaufen, deshalb wurde sie auf diesem Telefon rückgängig gemacht.',
  browser: 'Etwas ist schiefgelaufen, deshalb wurde sie rückgängig gemacht.',
};

const OLD_DATA =
  'Frühere Testversionen haben Pläne so gespeichert, dass diese Version sie nicht lesen kann. Lösche die Daten auf diesem Gerät und richte Plan Says Run neu ein.';

// The runner's data: their server, export, restore and delete, and what could not be read or saved
export function dataText(
  f: Format,
  shared: Shared,
  change: ChangeText,
  problem: ProblemText,
): Text['data'] {
  const changeName = (made: SyncedChange, context: ChangeContext): string =>
    'note' in made ? change(made.note, context) : OPERATIONS[made.op];

  const refusal = (reason: RefusalReason, context: ChangeContext, device: Device): string => {
    if (reason === 'notAllowed') return 'Der Plan auf deinem Server lässt sie nicht zu.';
    if (reason === 'noLongerFits') return 'Sie passt nicht mehr zu deinem jetzigen Plan.';
    // The sentence of problem says that the plan is unchanged, but this change was made here
    if (reason.code === 'general') return UNDONE[device];
    return problem(reason, context.unit);
  };

  return {
    changeName,
    server: serverText(f, shared, changeName, UNREADABLE_HERE),
    exports: exportText,
    restore: restoreText(f, shared, UNREADABLE_HERE),
    remove: removeText,

    notice: {
      planUnreadable:
        'Dein gespeicherter Plan ließ sich nicht lesen. Starte einen neuen Plan, wenn du so weit bist.',
      unreadable:
        'Einige deiner gespeicherten Daten ließen sich nicht lesen. Es wurde nichts gelöscht, und Änderungen werden nicht gespeichert. Schließe Plan Says Run und öffne es wieder.',
      notSaving: {
        blocked:
          'Plan Says Run kann auf diesem Gerät gerade nicht speichern. Änderungen gehen verloren, wenn du Plan Says Run schließt. Gib etwas Speicherplatz frei und komm dann zurück.',
        changed:
          'Plan Says Run wurde in einem anderen Tab geändert. Lade die Seite neu, um den neuen Stand zu sehen. Was du hier änderst, lässt sich nicht speichern.',
      },
      unsaved:
        'Das Speichern auf diesem Gerät hat nicht geklappt. Diese Änderung geht verloren, wenn du die App schließt.',
      logUnsaved:
        'Dein Formverlauf ließ sich nicht speichern. Er wird aus deinem Plan neu erstellt.',
      startTimesUnreadable:
        'Deine gespeicherten Startzeiten ließen sich nicht lesen. Stell sie neu ein.',
      archiveFailed:
        'Dein beendeter Plan ließ sich nicht unter „Frühere Pläne“ speichern. Gib auf diesem Gerät Speicherplatz frei oder öffne die App neu, um es erneut zu versuchen.',
      resultUnarchived:
        'Dein Ergebnis ist in deinem Plan gespeichert, ließ sich aber nicht zu den früheren Plänen hinzufügen.',
      deleteFailed:
        'Deine Daten ließen sich nicht vollständig löschen. Öffne Plan Says Run neu, um es erneut zu versuchen.',
      deleted: (device, left) =>
        left === undefined ? DELETED[device] : `${DELETED[device]} ${LEFT[left]}`,
      refused: (made, reason, context, device) =>
        `Die Änderung „${changeName(made, context)}“ ließ sich im Plan auf deinem Server nicht vornehmen. ${refusal(reason, context, device)}`,
    },

    otherVersion: {
      older: {
        title: 'Diese Daten stammen aus einer früheren Version von Plan Says Run',
        body: (device) =>
          device === 'iPhone'
            ? `${OLD_DATA} Deine Läufe lassen sich wieder aus Health einlesen.`
            : OLD_DATA,
        action: 'Löschen und neu einrichten',
      },
      newer: {
        title: 'Diese Daten stammen aus einer neueren Version von Plan Says Run',
        body: 'Aktualisiere Plan Says Run, um sie zu öffnen.',
      },
    },
  };
}
