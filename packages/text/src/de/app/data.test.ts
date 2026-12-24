import type { Problem } from '@plansays/engine';
import type { SyncedOperation } from '../../codes.js';
import { textFor } from '../../text.js';

const { data } = textFor('de');
const context = { unit: 'km', today: '2026-12-16' } as const;

it('names a change by its note', () => {
  expect(data.changeName({ note: { kind: 'goalTime', timeS: 3000 } }, context)).toBe(
    'Zielzeit: 50:00',
  );
});

it.each<[SyncedOperation, string]>([
  ['undo', 'Rückgängig gemacht'],
  ['dismissSuggestion', 'Vorschlag verworfen'],
  ['logSession', 'Einheit eingetragen'],
  ['startPlan', 'Neuer Plan'],
  ['lineUp', 'Nächster Plan'],
  ['removeLined', 'Nächster Plan entfernt'],
  ['dismissGoal', 'Zielauswahl ausgeblendet'],
  ['setRaceResult', 'Wettkampfergebnis'],
  ['advance', 'Nächster Plan gestartet'],
  ['setUnit', 'Maßeinheit'],
  ['setHr', 'Herzfrequenz-Einstellung'],
  ['setStartTime', 'Startzeit'],
  ['recordRuns', 'Lauf eingetragen'],
  ['deleteRuns', 'Läufe gelöscht'],
  ['linkRun', 'Lauf verknüpft'],
  ['unlinkRun', 'Verknüpfung gelöst'],
  ['recordActivities', 'Aktivität eingetragen'],
  ['deleteActivities', 'Aktivitäten gelöscht'],
  ['importRuns', 'Läufe importiert'],
])('names the operation %s', (op, said) => {
  expect(data.changeName({ op }, context)).toBe(said);
});

const moveRace: Problem = { code: 'move-race' };
const general: Problem = { code: 'general' };
it.each([
  ['notAllowed', 'Der Plan auf deinem Server lässt sie nicht zu.'],
  ['noLongerFits', 'Sie passt nicht mehr zu deinem jetzigen Plan.'],
  [general, 'Etwas ist schiefgelaufen, deshalb wurde sie auf diesem Telefon rückgängig gemacht.'],
  [moveRace, 'Ein Wettkampf lässt sich nicht verschieben.'],
] as const)('says why the server refused a change: %j', (reason, why) => {
  expect(data.notice.refused({ op: 'logSession' }, reason, context, 'iPhone')).toBe(
    `Die Änderung „Einheit eingetragen“ ließ sich im Plan auf deinem Server nicht vornehmen. ${why}`,
  );
  expect(data.notice.refused({ note: { kind: 'goalTime' } }, reason, context, 'iPhone')).toBe(
    `Die Änderung „Zielzeit entfernt“ ließ sich im Plan auf deinem Server nicht vornehmen. ${why}`,
  );
});

it('speaks of no phone when a change made in a browser is undone', () => {
  const said = data.notice.refused({ op: 'logSession' }, general, context, 'browser');
  expect(said).toContain('Etwas ist schiefgelaufen, deshalb wurde sie rückgängig gemacht.');
});

it.each([
  ['iPhone', undefined, 'Deine Daten wurden von diesem iPhone gelöscht.'],
  ['browser', undefined, 'Deine Daten wurden aus diesem Browser gelöscht.'],
  [
    'iPhone',
    'watch',
    'Deine Daten wurden von diesem iPhone gelöscht. Auf deiner Watch sind vielleicht noch Einheiten. Plan Says Run versucht weiter, sie zu entfernen.',
  ],
  [
    'iPhone',
    'calendar',
    'Deine Daten wurden von diesem iPhone gelöscht. Der Kalender mit deinen Einheiten ist vielleicht noch da, ebenso die Liste seiner Einträge in der App. Plan Says Run versucht weiter, beides zu entfernen.',
  ],
  [
    'iPhone',
    'watchAndCalendar',
    'Deine Daten wurden von diesem iPhone gelöscht. Auf deiner Watch sind vielleicht noch Einheiten. Der Kalender mit deinen Einheiten ist vielleicht noch auf diesem iPhone, ebenso die Liste seiner Einträge in der App. Plan Says Run versucht weiter, alles zu entfernen.',
  ],
] as const)('says the data is deleted from the %s (left: %s)', (device, left, said) => {
  expect(data.notice.deleted(device, left)).toBe(said);
});

it('says what could not be read, saved or deleted', () => {
  expect(data.notice).toMatchObject({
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
    logUnsaved: 'Dein Formverlauf ließ sich nicht speichern. Er wird aus deinem Plan neu erstellt.',
    startTimesUnreadable:
      'Deine gespeicherten Startzeiten ließen sich nicht lesen. Stell sie neu ein.',
    archiveFailed:
      'Dein beendeter Plan ließ sich nicht unter „Frühere Pläne“ speichern. Gib auf diesem Gerät Speicherplatz frei oder öffne die App neu, um es erneut zu versuchen.',
    resultUnarchived:
      'Dein Ergebnis ist in deinem Plan gespeichert, ließ sich aber nicht zu den früheren Plänen hinzufügen.',
    deleteFailed:
      'Deine Daten ließen sich nicht vollständig löschen. Öffne Plan Says Run neu, um es erneut zu versuchen.',
  });
});

it('says that the stored data is of another version', () => {
  const { older, newer } = data.otherVersion;
  expect(older.title).toBe('Diese Daten stammen aus einer früheren Version von Plan Says Run');
  expect(older.body('browser')).toBe(
    'Frühere Testversionen haben Pläne so gespeichert, dass diese Version sie nicht lesen kann. Lösche die Daten auf diesem Gerät und richte Plan Says Run neu ein.',
  );
  expect(older.body('iPhone')).toBe(
    'Frühere Testversionen haben Pläne so gespeichert, dass diese Version sie nicht lesen kann. Lösche die Daten auf diesem Gerät und richte Plan Says Run neu ein. Deine Läufe lassen sich wieder aus Health einlesen.',
  );
  expect(older.action).toBe('Löschen und neu einrichten');
  expect(newer).toEqual({
    title: 'Diese Daten stammen aus einer neueren Version von Plan Says Run',
    body: 'Aktualisiere Plan Says Run, um sie zu öffnen.',
  });
});
