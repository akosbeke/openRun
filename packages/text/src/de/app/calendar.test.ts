import { textFor } from '../../text.js';

const { calendar } = textFor('de');

it('explains to iOS what the calendar access is for', () => {
  expect(calendar.purpose).toBe(
    'Plan Says Run trägt deine Einheiten in einen eigenen Kalender ein und hält sie aktuell. Dafür ist voller Zugriff nötig, weil iOS eine App sonst ihre eigenen Einträge nicht ändern lässt.',
  );
});

it('names the switch and says what it does', () => {
  expect(calendar).toMatchObject({
    switch: 'Einheiten im Kalender',
    row: {
      on: 'Ein',
      off: 'Aus',
      notUpdated: 'Wird nicht aktualisiert',
      notRemoved: 'Einheiten ließen sich nicht entfernen',
      notSaved: 'Auswahl ließ sich nicht speichern',
    },
    off: 'Plan Says Run legt für deine Einheiten einen eigenen Kalender an und lässt deine anderen Kalender unverändert. Der Kalender kommt in einen Kalender-Account, zum Beispiel iCloud, und enthält auch deine beendeten Läufe mit Zeit und Distanz.',
    on: 'Plan Says Run hält deine Einheiten in einem eigenen Kalender aktuell. Beim Ausschalten werden sie entfernt und auch der Kalender, wenn du darin keine eigenen Termine hast.',
  });
});

it('says why the calendar is not updated, is gone or is left, and what to do', () => {
  expect(calendar).toMatchObject({
    denied:
      'Ohne vollen Zugriff kann Plan Says Run den Kalender nicht aktualisieren. Erlaube den Zugriff hier: iOS-Einstellungen › Apps › Plan Says Run › Kalender.',
    restricted:
      'Plan Says Run kann den Kalender nicht aktualisieren, weil der Zugriff auf Kalender auf diesem iPhone gesperrt ist. Das kann an der Bildschirmzeit liegen oder daran, dass jemand anderes das iPhone verwaltet.',
    noAccount:
      'In keinem Account auf diesem iPhone lässt sich ein neuer Kalender anlegen. Prüfe in den iOS-Einstellungen, ob der iCloud-Kalender eingeschaltet ist.',
    failed:
      'Der Kalender ließ sich nicht aktualisieren. Plan Says Run versucht es erneut, wenn du die App das nächste Mal öffnest.',
    unreadable: {
      plan: 'Dein gespeicherter Plan ließ sich nicht lesen, deshalb wird der Kalender nicht aktualisiert. Starte einen neuen Plan, dann wird er wieder aktualisiert.',
      startTimes:
        'Deine gespeicherten Startzeiten ließen sich nicht lesen, deshalb wird der Kalender nicht aktualisiert. Stell sie in deinem Plan neu ein, dann wird er wieder aktualisiert.',
      records:
        'Einige deiner gespeicherten Trainingsdaten ließen sich nicht lesen, deshalb wird der Kalender nicht aktualisiert. Schließe Plan Says Run und öffne es wieder. Wenn das nicht hilft, kann es helfen, eine exportierte Datei wiederherzustellen.',
    },
    gone: 'Plan Says Run findet seinen Kalender nicht, deshalb werden deine Einheiten dort nicht aktualisiert. Wenn du ihn gelöscht hast und wieder haben möchtest, schalte das aus und wieder ein.',
    removeFailed: {
      denied:
        'Deine Einheiten ließen sich nicht aus dem Kalender entfernen. Plan Says Run versucht es erneut. Prüfe, ob die App vollen Zugriff hat: iOS-Einstellungen › Apps › Plan Says Run › Kalender.',
      restricted:
        'Deine Einheiten ließen sich nicht aus dem Kalender entfernen, weil der Zugriff auf Kalender auf diesem iPhone gesperrt ist. Das kann an der Bildschirmzeit liegen oder daran, dass jemand anderes das iPhone verwaltet. Plan Says Run versucht es erneut.',
      failed:
        'Deine Einheiten ließen sich nicht aus dem Kalender entfernen. Plan Says Run versucht es erneut, wenn du die App das nächste Mal öffnest.',
    },
    notKept: {
      on: 'Deine Auswahl ließ sich nicht speichern, deshalb bleibt das aus. Versuche später noch einmal, es einzuschalten.',
      off: 'Deine Auswahl ließ sich nicht speichern. Vielleicht ist der Kalender wieder da, wenn du Plan Says Run das nächste Mal öffnest. Schalte ihn dann noch einmal aus.',
    },
  });
});

it('says on Today that the calendar is not updated and how to read why', () => {
  expect(calendar.notUpdated).toBe(
    'Der Kalender wird nicht aktualisiert. Tippe hier für den Grund.',
  );
});

it('says not to use it beside the server’s calendar link', () => {
  expect(calendar.orServerLink).toBe(
    'Nutze entweder diesen Kalender oder den Kalenderlink deines Servers, nicht beides, sonst siehst du jede Einheit doppelt.',
  );
});
