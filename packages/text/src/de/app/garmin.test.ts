import { textFor } from '../../text.js';

const { garmin } = textFor('de');

it('says before connecting what is sent, where, and that Suunto is experimental', () => {
  expect(garmin.offer).toBe(
    'Deine geplanten Läufe gehen an intervals.icu, eine kostenlose Trainingsseite, die sie an Garmin, COROS oder Suunto weitergibt. Wenn dort noch keine Schwellenpace fürs Laufen steht, trägt Plan Says Run die aus deinem Plan ein. Suunto ist experimentell.',
  );
});

it('counts the runs sent and the ones that did not arrive', () => {
  expect([0, 1, 6].map(garmin.sent)).toEqual([
    'Keine Läufe in den nächsten 14 Tagen',
    '1 Lauf gesendet',
    '6 Läufe gesendet',
  ]);
  expect([1, 2].map((n) => garmin.refused(n).title)).toEqual([
    '1 Lauf kam nicht auf deiner Uhr an',
    '2 Läufe kamen nicht auf deiner Uhr an',
  ]);
});

it('says what is wrong, and what may be left after disconnecting', () => {
  expect(garmin).toMatchObject({
    ended: { title: 'Zugriff beendet' },
    noWatch: {
      title: 'Keine Uhr verbunden',
      sub: 'Setz in intervals.icu unter „Settings“, „Connections“ bei Garmin, COROS oder Suunto den Haken bei „Upload planned workouts“ und erlaube den Zugriff.',
    },
    stopped: 'Deine Läufe kommen nicht auf deiner Uhr an. Tippe hier für den Grund.',
    removal: {
      left: 'Läufe der nächsten 14 Tage sind vielleicht noch in intervals.icu. Du kannst sie dort löschen.',
      failed:
        'Deine Läufe ließen sich nicht aus intervals.icu entfernen. Plan Says Run versucht es erneut, wenn du die App das nächste Mal öffnest.',
    },
  });
});
