import { textFor } from '../../text.js';

it('words the demo note, its group in Settings and their sheets', () => {
  expect(textFor('de').demo).toEqual({
    note: {
      title: 'Das ist eine Demo',
      text: 'Du siehst ein Beispiel mit erfundenen Daten. Deine Änderungen bleiben in diesem Browser und gehen verloren, wenn du seine Daten löschst.',
      hide: 'Ausblenden',
    },
    group: {
      label: 'Demo',
      own: 'Dein Plan liegt nur in diesem Browser. Für eine Kopie exportiere ihn unter „Deine Daten“.',
      noPlan:
        'Was du eingibst, bleibt in diesem Browser und geht verloren, wenn du seine Daten löschst.',
      needsPhone: 'Läufe von der Watch und aus Health übernimmt nur die iPhone-App.',
    },
    start: {
      action: 'Eigenen Plan starten',
      title: 'Mit eigenem Plan starten?',
      body: 'Damit werden das Beispiel und alles, was du daran geändert hast, entfernt.',
      confirm: 'Meinen Plan starten',
    },
    reset: {
      action: 'Beispiel zurücksetzen',
      title: 'Beispiel zurücksetzen?',
      body: {
        example: 'Das Beispiel beginnt von vorn. Deine Änderungen daran werden entfernt.',
        own: 'Dein Plan und alles, was du eingegeben hast, werden gelöscht, und das Beispiel ist wieder da. Das lässt sich nicht rückgängig machen.',
        noPlan: 'Alles, was du eingegeben hast, wird gelöscht, und das Beispiel ist wieder da.',
      },
      confirm: 'Zurücksetzen',
    },
    failed:
      'Die Daten in diesem Browser ließen sich nicht löschen. Es wurde nichts gelöscht. Versuche es erneut.',
  });
});
