import { textFor } from '../../text.js';

const { health } = textFor('de');

it('explains the access to Health', () => {
  expect(health.title).toBe('Apple Health');
  expect(health.access).toEqual({
    asked: 'Angefragt',
    allow: 'Erlauben',
    finishedRuns:
      'Plan Says Run liest deine beendeten Läufe aus Apple Health und trägt sie in deinen Plan ein.',
    pastRuns: 'Für „Aktivität“ liest Plan Says Run auch deine früheren Läufe.',
    whereToChange:
      'iOS verrät Apps nicht, ob du das erlaubt hast. Hier kannst du es prüfen oder ändern: iOS-Einstellungen › Apps › Health › Datenzugriff & Geräte › Plan Says Run.',
  });
});

it('asks for past runs, and says when there are none or they failed', () => {
  expect(health.history.ask).toEqual({
    title: 'Sieh dir deine früheren Läufe an',
    body: 'Plan Says Run liest jeden Lauf in Apple Health, aus jeder App und so weit zurück, wie es geht, und zeigt dir deine Summen und Rekorde. Gelesen werden nur Trainings, Distanz und Herzfrequenz. Sie bleiben auf diesem Telefon oder auf deinem eigenen Server. Nur wenn du den Kalender einschaltest oder auf deinem Server einen Kalenderlink erstellst, stehen Zeit und Distanz deiner Läufe auch in einem Kalender.',
    action: 'Meine Läufe lesen',
  });
  expect(health.history.noneFound).toBe(
    'In Apple Health wurden keine Läufe gefunden. Falls du Plan Says Run nicht erlaubt hast, Trainings zu lesen, kannst du das hier einschalten: iOS-Einstellungen › Apps › Health › Datenzugriff & Geräte › Plan Says Run.',
  );
  expect(health.history.failed).toBe(
    'Einige frühere Läufe ließen sich nicht lesen. Plan Says Run versucht es erneut, wenn du die App das nächste Mal öffnest.',
  );
});

it('says how far reading past runs has got', () => {
  const { reading } = health.history;
  expect(reading.label).toBe('Deine Läufe werden gelesen');
  expect(reading.status).toBe('Deine Läufe werden aus Apple Health gelesen');
  expect(reading.count(118, 262)).toBe('118/262');
  expect(reading.note(undefined)).toBe(
    'Die Läufe erscheinen nach und nach. Du kannst Plan Says Run weiter benutzen.',
  );
  expect(reading.note('2025-05-20')).toBe(
    'Gerade bei Mai 2025. Die Läufe erscheinen nach und nach. Du kannst Plan Says Run weiter benutzen.',
  );
});

it('says what the last import missed, and when', () => {
  expect(health.importFailed('runs', 8, 5)).toBe(
    'Deine Läufe ließen sich nicht importieren. Letzter Versuch: 08:05 Uhr.',
  );
  expect(health.importFailed('activities', 17, 30)).toBe(
    'Deine Aktivitäten ließen sich nicht importieren. Letzter Versuch: 17:30 Uhr.',
  );
});

it('words each notification', () => {
  const { notification } = health;
  expect(notification.effort('easy')).toEqual({
    title: 'Wie hat es sich angefühlt?',
    body: 'Trage ein, wie anstrengend dein lockerer Lauf war.',
  });
  expect(notification.effort('reps-400').body).toBe(
    'Trage ein, wie anstrengend deine 400er-Wiederholungen waren.',
  );
  expect(notification.treadmill('run-walk')).toEqual({
    title: 'Laufband-Lauf eintragen',
    body: 'Trage die Geschwindigkeiten für dein Geh-Lauf-Training ein.',
  });
  expect(notification.treadmill('easy').body).toBe(
    'Trage die Geschwindigkeiten für deinen lockeren Lauf ein.',
  );
  expect(notification.unlogged).toEqual({
    title: 'Dein Lauf ließ sich nicht eintragen',
    body: 'Plan Says Run konnte ihn nicht in deinen Plan einfügen. Trage ihn von Hand ein.',
  });
  expect(notification.paces).toEqual({
    up: {
      title: 'Neuer Pace-Vorschlag',
      body: 'Deine letzten Läufe sprechen für schnellere Paces. Sieh dir den Vorschlag an.',
    },
    down: {
      title: 'Neuer Pace-Vorschlag',
      body: 'Deine letzten Läufe sprechen für langsamere Paces. Sieh dir den Vorschlag an.',
    },
  });
});

it('explains to iOS what Health is read for', () => {
  expect(health.purpose).toBe(
    'Plan Says Run liest deine Läufe und anderen Trainings mit Herzfrequenz und Anstrengung, um sie einzutragen und deine Paces zu prüfen, und dein Geburtsdatum, um deine maximale Herzfrequenz zu schätzen.',
  );
});

it('says from when on runs may be missing', () => {
  const { title, body } = health.notification.missedRuns;
  expect([title, body('14:02', 'Sonntag, 13. Dezember')]).toEqual([
    'Prüfe deine Einträge',
    'Bis Sonntag, 13. Dezember, 14:02 Uhr, hat Plan Says Run vielleicht Läufe verpasst. Prüfe, ob welche fehlen.',
  ]);
});
