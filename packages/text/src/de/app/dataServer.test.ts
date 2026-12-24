import type { PlanRequest } from '@plansays/engine';
import { RUNNERS } from '../../../../engine/src/fixtures/runners.js';
import { textFor } from '../../text.js';

const { server } = textFor('de').data;
const { status } = server;
const context = { unit: 'km', today: '2026-12-16' } as const;
const race = RUNNERS.benchmark as Extract<PlanRequest, { kind: 'race' }>;
const named = { ...race, race: { ...race.race, name: 'Rund um Wien' } };
const base = RUNNERS.baseOpenEnded as PlanRequest;

it('says what a connected server does, and whose it is', () => {
  expect(server.note).toBe(
    'Synchronisiert wird beim Öffnen von Plan Says Run und nach jeder Änderung. Design, Sprache, Textgröße und Watch-Einstellungen bleiben auf diesem Telefon.',
  );
  expect(server.signedInAs('Ana')).toBe('Angemeldet als „Ana“');
});

describe('the sync status', () => {
  it.each([
    [0, 'Synchronisiert: gerade eben'],
    [1, 'Synchronisiert: vor 1 Minute'],
    [5, 'Synchronisiert: vor 5 Minuten'],
    [60, 'Synchronisiert: vor 1 Stunde'],
    [600, 'Synchronisiert: vor 10 Stunden'],
    [1440, 'Synchronisiert: vor 1 Tag'],
    [2880, 'Synchronisiert: vor 2 Tagen'],
  ])('synced %s minutes ago', (minutes, said) => {
    expect(status.synced(minutes)).toBe(said);
  });

  it.each([
    [
      0,
      'Keine Änderung wartet',
      'Der Server ist nicht erreichbar.',
      'Sobald auf deinem Server ein neueres Plan Says Run läuft, wird wieder synchronisiert.',
    ],
    [
      1,
      '1 Änderung wartet',
      'Der Server ist nicht erreichbar. Deine Änderungen sind auf diesem Telefon sicher.',
      '1 Änderung wartet, bis auf deinem Server ein neueres Plan Says Run läuft.',
    ],
    [
      2,
      '2 Änderungen warten',
      'Der Server ist nicht erreichbar. Deine Änderungen sind auf diesem Telefon sicher.',
      '2 Änderungen warten, bis auf deinem Server ein neueres Plan Says Run läuft.',
    ],
  ])('%s changes', (n, waiting, offline, sub) => {
    expect(status.waiting(n)).toBe(waiting);
    expect(status.offline(n)).toBe(offline);
    expect(status.updateServer(n)).toEqual({
      title: 'Aktualisiere deinen Plan-Says-Run-Server',
      sub,
    });
  });

  it('every other status', () => {
    expect(status).toMatchObject({
      upToDate: 'Aktuell',
      checkAgain: 'Prüfe unter „Heute“ eine Änderung erneut.',
      updateApp: {
        title: 'Aktualisiere Plan Says Run',
        sub: 'Dein Server braucht eine neuere App. Änderungen warten auf diesem Telefon.',
      },
      tooLarge: {
        title: 'Änderung zu groß',
        sub: 'Eine Änderung ist zu groß für deinen Server und lässt sich nicht synchronisieren.',
      },
      broken: {
        title: 'Keine Synchronisierung',
        sub: 'Beim Austausch mit deinem Server ist etwas schiefgelaufen. Deine Änderungen bleiben auf diesem Telefon.',
      },
      stopped: {
        title: 'Keine Synchronisierung',
        sub: 'Beim Synchronisieren ist etwas schiefgelaufen. Deine Änderungen bleiben auf diesem Telefon.',
      },
      disconnected: {
        title: 'Getrennt',
        sub: 'Der Schlüssel dieses Telefons wurde auf dem Server entfernt. Dein Training bleibt hier.',
      },
      choose: {
        title: 'Welches Training behalten?',
        sub: 'Das Training auf deinem Server wurde von einem anderen Gerät aus ersetzt oder aus einer Sicherung wiederhergestellt.',
      },
    });
  });

  it('what can be done about it', () => {
    expect(server.action).toEqual({
      syncNow: 'Synchronisieren',
      tryAgain: 'Erneut versuchen',
      connect: 'Verbinden',
      choose: 'Auswählen',
    });
  });
});

it('asks for the address of a server', () => {
  expect(server.connect).toMatchObject({
    title: 'Server verbinden',
    optional: 'Optional. Ohne Server wird dein Training auf diesem Telefon gespeichert.',
    note: 'Ein Server, den du selbst betreibst, speichert dein Training, damit auch dein KI-Assistent und ein Browser es nutzen können.',
    sub: 'Die Adresse deines eigenen Plan-Says-Run-Servers.',
    address: 'Serveradresse',
    addressHint:
      'Danach meldest du dich auf der Seite deines Servers an. Plan Says Run sieht dein Passwort nie.',
    connecting: 'Wird verbunden …',
    cancelFailed: 'Das Abbrechen hat nicht geklappt. Versuche es erneut.',
  });
});

it('says why a connect failed', () => {
  expect(server.connect.problem).toEqual({
    badAddress:
      'Gib die Adresse mit https:// am Anfang ein (http:// nur für localhost oder 127.0.0.1).',
    noServer:
      'Unter dieser Adresse hat kein Plan-Says-Run-Server geantwortet. Prüfe sie und versuche es erneut.',
    noSignIn: 'Die Anmeldung wurde nicht abgeschlossen. Versuche es erneut.',
    keyNotSaved:
      'Plan Says Run konnte die Anmeldung auf diesem Telefon nicht speichern. Versuche es erneut.',
    exportFailed:
      'Die Exportdatei ließ sich nicht speichern, deshalb wurde nichts geändert. Versuche es erneut.',
    notReplaced:
      'Das Training auf diesem Telefon ließ sich nicht ersetzen, deshalb wurde nichts geändert.',
    busy: 'Plan Says Run stellt gerade schon eine Verbindung her. Warte, bis das fertig ist.',
    unreadableHere:
      'Einige gespeicherte Dateien lassen sich gerade nicht lesen. Öffne Plan Says Run neu und versuche es erneut.',
    unknown: 'Das Verbinden hat nicht geklappt. Versuche es erneut.',
    offline: 'Dein Server ist nicht erreichbar. Prüfe deine Verbindung und versuche es erneut.',
    unauthorized: 'Dein Server hat die Anmeldung nicht akzeptiert. Verbinde ihn neu.',
    invalid: 'Dein Server hat eine Antwort geschickt, die Plan Says Run nicht lesen kann.',
    updateApp: 'Aktualisiere Plan Says Run, um diesen Server zu verbinden.',
    updateServer: 'Aktualisiere deinen Plan-Says-Run-Server und verbinde ihn dann neu.',
    tooLarge: 'Dein Training ist zu groß für diesen Server.',
    notEmpty: 'Das Training auf deinem Server hat sich inzwischen geändert. Versuche es erneut.',
  });
});

it('says what a disconnect does', () => {
  const { title, waiting, ...words } = server.disconnect;
  expect(title('run.example.com')).toBe('Verbindung zu „run.example.com“ trennen?');
  expect(words).toEqual({
    action: 'Verbindung trennen',
    disconnecting: 'Wird getrennt …',
    sub: 'Dein Training bleibt auf diesem Telefon, und Änderungen bleiben ab jetzt nur hier. Der Server behält seine Kopie.',
    note: 'Den Schlüssel dieses Telefons kannst du auf dem Server entfernen, auf der Seite deines Kontos.',
    failed: 'Das Trennen hat nicht geklappt. Versuche es erneut.',
  });
  expect([1, 2, 10].map(waiting)).toEqual([
    '1 Änderung ist noch nicht auf dem Server. Sie bleibt nur auf diesem Telefon.',
    '2 Änderungen sind noch nicht auf dem Server. Sie bleiben nur auf diesem Telefon.',
    '10 Änderungen sind noch nicht auf dem Server. Sie bleiben nur auf diesem Telefon.',
  ]);
});

describe('which training to keep', () => {
  const { has, ...words } = server.keepWhich;

  it('says what keeping each side replaces', () => {
    expect(words).toEqual({
      title: 'Welches Training behalten?',
      sub: 'Auf diesem Telefon und auf deinem Server ist Training gespeichert. Das eine ersetzt das andere.',
      side: {
        phone: {
          title: 'Das auf diesem Telefon',
          replaces: 'Ersetzt das Training auf dem Server.',
        },
        server: {
          title: 'Das auf dem Server',
          replaces: 'Ersetzt das Training auf diesem Telefon.',
        },
      },
      working: 'Moment …',
      note: 'Was du nicht behältst, wird vorher über das Teilen-Menü als Exportdatei gesichert.',
    });
  });

  it('says what each side has', () => {
    const plan = { request: named, unit: 'km' } as const;
    const date = '2027-04-11';
    expect(has({ plan, race: date, runs: 12 }, 180)).toBe(
      'Rund um Wien, Sonntag, 11. April 2027 · 12 Läufe · geändert vor 3 Stunden',
    );
    expect(has({ plan, race: date, runs: 1 }, 0)).toBe(
      'Rund um Wien, Sonntag, 11. April 2027 · 1 Lauf · geändert gerade eben',
    );
    expect(has({ plan: { request: base, unit: 'km' }, runs: 2 }, undefined)).toBe(
      'Grundlagenplan · 2 Läufe',
    );
    expect(has({ runs: 0 }, 5)).toBe('0 Läufe · geändert vor 5 Minuten');
    expect(has({ runs: 0 }, undefined)).toBe('0 Läufe');
  });
});

describe('a change to check again', () => {
  const { recheck } = server;

  it.each([
    [
      0,
      'Dein Plan hat sich seit der Änderung „Einheit eingetragen“ geändert, deshalb hat sie jetzt ein anderes Ergebnis.',
    ],
    [
      1,
      'Dein Plan hat sich seit der Änderung „Einheit eingetragen“ geändert, deshalb hat sie jetzt ein anderes Ergebnis. Dahinter wartet 1 weitere Änderung.',
    ],
    [
      2,
      'Dein Plan hat sich seit der Änderung „Einheit eingetragen“ geändert, deshalb hat sie jetzt ein anderes Ergebnis. Dahinter warten 2 weitere Änderungen.',
    ],
  ])('names it and the %s behind it', (behind, said) => {
    expect(recheck.title).toBe('Änderung erneut prüfen');
    expect(recheck.notice({ op: 'logSession' }, behind, context)).toBe(said);
  });

  it('says which plan a held start would put on the server', () => {
    const start = (request: PlanRequest) => recheck.start(request, 'km');
    expect(start(named)).toBe(
      'Damit startet ein neuer Plan: Rund um Wien. Er ersetzt den Plan auf deinem Server.',
    );
    expect(start(base)).toBe(
      'Damit startet ein neuer Plan: Grundlagenplan. Er ersetzt den Plan auf deinem Server.',
    );
    expect(start({ ...race, race: { ...race.race, distance: { customM: 8500 } } })).toBe(
      'Damit startet ein neuer Plan: Wettkampf über 8,5 km. Er ersetzt den Plan auf deinem Server.',
    );
  });

  it('says that it cannot be shown, applied or dropped', () => {
    expect(recheck.notShown).toBe(
      'Seit dieser Änderung wurde dein Plan auf einem anderen Gerät geändert. Was sie am Plan auf deinem Server ändern würde, lässt sich nicht anzeigen.',
    );
    expect(recheck.failed).toEqual({
      apply: 'Die Änderung ließ sich nicht übernehmen. Versuche es erneut.',
      drop: 'Die Änderung ließ sich nicht verwerfen. Versuche es erneut.',
    });
  });
});

describe('the web view of a server', () => {
  const { web } = server;

  it.each([
    [
      0,
      'Der Server ist nicht erreichbar.',
      'Auf deinem Server läuft ein neueres Plan Says Run.',
      'Du bist nicht mehr angemeldet, deshalb wird hier nichts mehr gespeichert.',
      'Dein Training wurde von einem anderen Gerät aus ersetzt, oder jemand anderes hat sich hier angemeldet. Deshalb wird hier nichts mehr gespeichert.',
    ],
    [
      1,
      'Der Server ist nicht erreichbar. 1 Änderung ist noch nicht gespeichert, also lass diese Seite geöffnet.',
      'Auf deinem Server läuft ein neueres Plan Says Run. 1 Änderung ist nicht gespeichert und geht beim Neuladen verloren.',
      'Du bist nicht mehr angemeldet, deshalb wird hier nichts mehr gespeichert. 1 Änderung ist nicht auf deinem Server angekommen.',
      'Dein Training wurde von einem anderen Gerät aus ersetzt, oder jemand anderes hat sich hier angemeldet. Deshalb wird hier nichts mehr gespeichert. 1 Änderung ist nicht auf deinem Server angekommen.',
    ],
    [
      2,
      'Der Server ist nicht erreichbar. 2 Änderungen sind noch nicht gespeichert, also lass diese Seite geöffnet.',
      'Auf deinem Server läuft ein neueres Plan Says Run. 2 Änderungen sind nicht gespeichert und gehen beim Neuladen verloren.',
      'Du bist nicht mehr angemeldet, deshalb wird hier nichts mehr gespeichert. 2 Änderungen sind nicht auf deinem Server angekommen.',
      'Dein Training wurde von einem anderen Gerät aus ersetzt, oder jemand anderes hat sich hier angemeldet. Deshalb wird hier nichts mehr gespeichert. 2 Änderungen sind nicht auf deinem Server angekommen.',
    ],
  ])('says what becomes of %s changes', (n, offline, updateApp, signedOut, replaced) => {
    expect(web.status.offline(n)).toBe(offline);
    expect(web.status.updateApp(n)).toEqual({ title: 'Lade diese Seite neu', sub: updateApp });
    expect(web.status.signedOut(n)).toEqual({ title: 'Abgemeldet', sub: signedOut });
    expect(web.status.replaced(n)).toEqual({ title: 'Training ersetzt', sub: replaced });
  });

  it('says where the training is, and what else can be wrong', () => {
    expect(web.note).toBe(
      'Dein Training liegt auf deinem Server. Dieser Browser merkt sich nur Design und Sprache.',
    );
    expect(web.account).toEqual({
      title: 'Kontoseite',
      sub: 'Passwort, Geräte, Assistenten, Kalenderlink und Abmelden',
    });
    expect(web.status.tooLarge).toEqual({
      title: 'Änderung zu groß',
      sub: 'Eine Änderung ist zu groß für deinen Server, und spätere Änderungen warten dahinter. Lade diese Seite neu, um ohne sie weiterzumachen.',
    });
    expect(web.status.broken).toEqual({
      title: 'Keine Synchronisierung',
      sub: 'Beim Austausch mit deinem Server ist etwas schiefgelaufen. Noch nicht gespeicherte Änderungen gehen verloren, wenn du diese Seite schließt.',
    });
    expect(web.status.stopped).toEqual({
      title: 'Keine Synchronisierung',
      sub: 'Beim Synchronisieren ist etwas schiefgelaufen. Noch nicht gespeicherte Änderungen gehen verloren, wenn du diese Seite schließt.',
    });
    expect(web.action).toEqual({ reload: 'Neu laden', signIn: 'Anmelden' });
  });
});
