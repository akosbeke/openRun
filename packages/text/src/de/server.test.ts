import { textFor } from '../text.js';
import type { Text } from '../text.js';

const { server } = textFor('de');

type Grants = Parameters<Text['server']['account']['access']>[0];
const NOTHING: Grants = {
  plan: 'none',
  runs: 'none',
  fitness: 'none',
  profile: 'none',
  strength: 'none',
};
const USED = '2026-12-09T09:05:42.000Z';

it('signs in and out', () => {
  expect(server.signIn).toEqual({
    title: 'Anmelden',
    action: 'Anmelden',
    wrong: 'Benutzername oder Passwort ist falsch.',
    tooManyTries: expect.any(Function) as unknown,
    disabled: 'Dieses Konto ist gesperrt. Wende dich an den Admin des Servers.',
  });
  expect(server.signIn.tooManyTries(15)).toBe(
    'Zu viele Versuche. Warte 15 Minuten und versuche es dann erneut.',
  );
  expect(server.signOut).toBe('Abmelden');
});

it('labels the fields', () => {
  const { field } = server;
  expect(field.username).toBe('Benutzername');
  expect(field.usernameHint).toBe(
    'Damit meldest du dich an. Er darf auf diesem Server noch nicht vergeben sein.',
  );
  expect(field.password).toBe('Passwort');
  expect(field.currentPassword).toBe('Aktuelles Passwort');
  expect(field.choosePassword(10)).toBe('Passwort (mindestens 10 Zeichen)');
  expect(field.newPassword(10)).toBe('Neues Passwort (mindestens 10 Zeichen)');
});

it.each([
  [{ code: 'noName' }, 'Wähle einen Benutzernamen.'],
  [{ code: 'nameTooLong', most: 64 }, 'Der Benutzername darf höchstens 64 Zeichen lang sein.'],
  [{ code: 'nameCharacters' }, 'Verwende Buchstaben, Ziffern und Leerzeichen.'],
  [{ code: 'nameTaken' }, 'Dieser Benutzername ist schon vergeben. Wähle einen anderen.'],
  [{ code: 'passwordTooShort', least: 10 }, 'Das Passwort muss mindestens 10 Zeichen lang sein.'],
  [{ code: 'wrongPassword' }, 'Das Passwort ist falsch.'],
  [{ code: 'wrongCurrentPassword' }, 'Das aktuelle Passwort ist falsch.'],
] as const)('says what is wrong with a name or a password: %o', (problem, said) => {
  expect(server.problem(problem)).toBe(said);
});

it('says why a page is not shown', () => {
  const { message } = server;
  expect(message.notFound).toEqual({
    title: 'Nicht gefunden',
    text: 'Dieser Link funktioniert nicht. Vielleicht wurde er schon benutzt, ist abgelaufen oder wurde falsch eingegeben.',
  });
  expect(message.refused).toEqual({
    title: 'Formular abgelehnt',
    text: 'Dieses Formular kam von einer anderen Website oder einer veralteten Seite. Geh zurück, lade die Seite neu und versuche es erneut.',
  });
  expect(message.busy).toEqual({
    title: 'Ausgelastet',
    text: 'Der Server ist gerade ausgelastet. Versuche es gleich noch einmal.',
  });
  expect(message.tooManyTries(15)).toEqual({
    title: 'Zu viele Versuche',
    text: 'Warte 15 Minuten und versuche es dann erneut.',
  });
  expect(message.tooManyTries(1).text).toBe('Warte 1 Minute und versuche es dann erneut.');
});

it('invites a runner', () => {
  expect(server.invite).toEqual({
    pageTitle: 'Einladung',
    title: 'Diesem Plan-Says-Run-Server beitreten',
    sub: 'Wähle einen Benutzernamen und ein Passwort.',
    action: 'Mein Konto erstellen',
  });
});

it('sets a new password from a link', () => {
  const { newPassword } = server;
  expect(newPassword.title).toBe('Neues Passwort');
  expect(newPassword.sub('Anna')).toBe('Wähle ein neues Passwort für das Konto „Anna“.');
  expect(newPassword.madeByAdmin).toBe(
    'Diesen Link hat der Admin dieses Plan-Says-Run-Servers erstellt.',
  );
  expect(newPassword.disconnects('Anna')).toBe(
    'Ein neues Passwort trennt alle Geräte und Assistenten, die mit dem Konto „Anna“ verbunden sind. Auch der Kalenderlink des Kontos wird entfernt.',
  );
  expect(newPassword.action).toBe('Passwort festlegen');
});

it('connects a device', () => {
  const { connect } = server;
  expect(connect.pageTitle).toBe('Verbinden');
  expect(connect.action).toBe('Verbinden');
  expect(connect.device.title).toBe('Gerät verbinden');
  expect(connect.device.asks('iPhone', 'Anna')).toBe(
    'Die Plan-Says-Run-App auf dem Gerät „iPhone“ möchte sich mit dem Konto „Anna“ verbinden. Sie kann dann dein Training auf diesem Server lesen und ändern.',
  );
  expect(connect.device.onlyIfYou).toBe(
    'Verbinde das Gerät nur, wenn du das Verbinden gerade selbst in der Plan-Says-Run-App gestartet hast.',
  );
});

it('connects an assistant', () => {
  const { assistant } = server.connect;
  expect(assistant.title).toBe('Assistenten verbinden');
  expect(assistant.asks('Claude')).toBe(
    '„Claude“ möchte dein Training lesen und ändern. Der Name kommt vom Assistenten und ist nicht geprüft.',
  );
  expect(assistant.unnamed).toBe('Assistent ohne Namen');
  expect(assistant.asksUnnamed).toBe(
    'Ein Assistent, der keinen Namen angegeben hat, möchte dein Training lesen und ändern.',
  );
  expect(assistant.goesBack('claude.ai')).toBe(
    'Nach dem Verbinden kommst du hierhin zurück: claude.ai.',
  );
  expect(assistant.mayUse).toBe('Worauf der Assistent zugreifen darf');
  expect(assistant.category).toEqual({
    plan: 'Plan',
    runs: 'Läufe',
    fitness: 'Form',
    profile: 'Profil',
    strength: 'Krafttraining',
  });
  expect(assistant.accessOption).toEqual({
    none: 'Kein Zugriff',
    see: 'Ansehen',
    change: 'Ansehen und ändern',
  });
});

it('says why nothing can be connected', () => {
  const { failed } = server.connect;
  expect(failed.title).toBe('Verbinden nicht möglich');
  expect(failed.badLink).toEqual({
    app: 'Dieser Link zum Verbinden ist ungültig. Starte das Verbinden in der App neu.',
    assistant: 'Dieser Link zum Verbinden ist ungültig. Starte das Verbinden im Assistenten neu.',
  });
  expect(failed.unknownAccess).toBe(
    'Der Assistent möchte einen Zugriff, den dieser Server nicht anbietet. Starte das Verbinden im Assistenten neu.',
  );
  expect(failed.tooManyAssistants(20)).toBe(
    'Du hast schon 20 Assistenten verbunden. Trenne zuerst einen auf der Seite deines Kontos.',
  );
});

it('shows the account', () => {
  const { account } = server;
  expect(account.title).toBe('Konto');
  expect(account.openApp).toBe('Plan Says Run öffnen');
  expect(account.admin).toBe('Verwaltung');
  expect(account.notice).toEqual({
    password: 'Dein Passwort ist geändert. Andere Browser sind abgemeldet.',
    revoked: 'Das Gerät ist getrennt.',
    assistant: 'Der Assistent ist getrennt.',
    calendar: 'Der Kalenderlink funktioniert nicht mehr.',
  });
  expect(account.devices).toBe('Geräte');
  expect(account.noDevices).toBe('Es sind keine Geräte verbunden.');
  expect(account.assistants).toBe('Assistenten');
  expect(account.noAssistants).toBe('Es sind keine Assistenten verbunden.');
  expect(account.changePassword).toEqual({
    title: 'Passwort ändern',
    action: 'Passwort ändern',
  });
});

it('shows a device with its last use', () => {
  expect(server.account.device('iPhone', USED)).toBe(
    'iPhone, zuletzt benutzt: 9. Dez. 2026, 09:05 Uhr (UTC)',
  );
  expect(server.account.device('iPhone', null)).toBe('iPhone, noch nie benutzt');
});

it('shows an assistant with what it may use', () => {
  const { access, assistant } = server.account;
  const grants: Grants = { ...NOTHING, plan: 'change', runs: 'see' };
  expect(access(grants)).toBe('Plan: ansehen und ändern · Läufe: ansehen');
  expect(access(NOTHING)).toBe('Kein Zugriff');
  expect(assistant('Claude', grants, '2026-12-01T18:30:00.000Z', USED)).toBe(
    'Claude. Plan: ansehen und ändern · Läufe: ansehen. Verbunden: 1. Dez. 2026, 18:30 Uhr (UTC), zuletzt benutzt: 9. Dez. 2026, 09:05 Uhr (UTC)',
  );
  expect(assistant('Claude', NOTHING, USED, null)).toBe(
    'Claude. Kein Zugriff. Verbunden: 9. Dez. 2026, 09:05 Uhr (UTC), noch nie benutzt',
  );
});

it('offers a calendar link', () => {
  const { calendar } = server.account;
  expect(calendar).toEqual({
    title: 'Kalenderlink',
    what: 'Mit einem Link kann deine Kalender-App deine Einheiten anzeigen. Änderungen erscheinen dort manchmal erst nach Stunden, in Google Kalender noch später.',
    who: 'Wer den Link hat, kann deine Einheiten sehen, und auch, wann und wie weit du gelaufen bist. Google Kalender funktioniert nur, wenn dieser Server aus dem Internet erreichbar ist.',
    notBoth:
      'Wenn der Kalender in der iPhone-App eingeschaltet ist, schalte ihn dort aus, bevor du einen Link nutzt, sonst siehst du jede Einheit doppelt.',
    make: 'Link erstellen',
    replace: 'Link ersetzen',
    remove: 'Link entfernen',
    copy: 'Kopieren',
    copied: 'Kopiert',
    once: 'Abonniere diese Adresse in deiner Kalender-App. Kopiere sie jetzt: Sie wird nur einmal angezeigt.',
    oldStops: 'Wenn du den Link ersetzt oder entfernst, funktioniert der alte sofort nicht mehr.',
    made: expect.any(Function) as unknown,
  });
  expect(calendar.made(USED)).toBe(
    'Du hast schon einen Link. Erstellt: 9. Dez. 2026, 09:05 Uhr (UTC).',
  );
});

it('deletes the account', () => {
  expect(server.account.delete).toEqual({
    title: 'Konto löschen',
    sub: 'Das löscht dein Training samt Verlauf, deine Geräte, deine Assistenten und deinen Kalenderlink von diesem Server.',
    action: 'Mein Konto löschen',
    notAdmin: 'Das Admin-Konto lässt sich nicht löschen.',
    done: {
      title: 'Konto gelöscht',
      text: 'Dein Konto und das Training darin sind gelöscht.',
    },
  });
});
