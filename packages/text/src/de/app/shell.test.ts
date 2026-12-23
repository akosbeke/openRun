import { textFor } from '../../text.js';

const { shell } = textFor('de');

it('names the tabs and the handle of a sheet', () => {
  expect([shell.tabs, shell.dismiss]).toEqual(['Hauptmenü', 'Schließen']);
});

it('words the page shown in place of a broken one', () => {
  expect(shell.error).toEqual({
    title: 'Etwas ist schiefgelaufen',
    body: 'Plan Says Run kann diese Seite nicht anzeigen. Schließe die App und öffne sie wieder. Hilft das nicht, kannst du den gespeicherten Plan zurücksetzen. Er wird dann auf diesem Gerät gelöscht.',
    reset: 'Gespeicherten Plan zurücksetzen',
    notReset:
      'Das Zurücksetzen hat nicht geklappt. Es wurde nichts geändert. Schließe Plan Says Run und öffne es wieder.',
  });
});

it('words a slow start and a failed one', () => {
  expect(shell.start).toEqual({
    slow: 'Das dauert länger als sonst.',
    failed: 'Plan Says Run konnte nicht starten.',
    tryAgain: 'Erneut versuchen',
  });
});

it('words a broken page of the web view, which has nothing to reset', () => {
  expect(shell.errorOnServer).toEqual({
    body: 'Plan Says Run kann diese Seite nicht anzeigen. Lade sie neu, um es erneut zu versuchen.',
    reload: 'Neu laden',
  });
});
