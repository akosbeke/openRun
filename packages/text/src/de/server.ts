import { accessList } from '../accessList.js';
import type { Access, AccessCategory, AccountProblem } from '../codes.js';
import type { Format } from '../format.js';
import { pluralIn } from '../plural.js';
import type { Text } from '../text.js';

const CATEGORIES: Record<AccessCategory, string> = {
  plan: 'Plan',
  runs: 'Läufe',
  fitness: 'Form',
  profile: 'Profil',
  strength: 'Krafttraining',
};

const ACCESS_OPTIONS: Record<Access, string> = {
  none: 'Kein Zugriff',
  see: 'Ansehen',
  change: 'Ansehen und ändern',
};

function problemText(problem: AccountProblem): string {
  switch (problem.code) {
    case 'noName':
      return 'Wähle einen Benutzernamen.';
    case 'nameTooLong':
      return `Der Benutzername darf höchstens ${problem.most} Zeichen lang sein.`;
    case 'nameCharacters':
      return 'Verwende Buchstaben, Ziffern und Leerzeichen.';
    case 'nameTaken':
      return 'Dieser Benutzername ist schon vergeben. Wähle einen anderen.';
    case 'passwordTooShort':
      return `Das Passwort muss mindestens ${problem.least} Zeichen lang sein.`;
    case 'wrongPassword':
      return 'Das Passwort ist falsch.';
    case 'wrongCurrentPassword':
      return 'Das aktuelle Passwort ist falsch.';
  }
}

const RESTART_IN_ASSISTANT = 'Starte das Verbinden im Assistenten neu.';

const plural = pluralIn('de');

// The pages of the runner's own server. The name of an account, a device or an assistant stands in
// quotes or at the start of its line
export function serverPages(f: Format): Text['server'] {
  const wait = (minutes: number) =>
    plural(minutes, {
      one: `Warte ${minutes} Minute und versuche es dann erneut.`,
      other: `Warte ${minutes} Minuten und versuche es dann erneut.`,
    });
  const time = (at: string) =>
    `${f.date(at.slice(0, 10), 'shortYear')}, ${f.timeOfDay(Number(at.slice(11, 13)), Number(at.slice(14, 16)))} Uhr (UTC)`;
  const lastUse = (at: string | null) =>
    at === null ? 'noch nie benutzt' : `zuletzt benutzt: ${time(at)}`;
  const access = accessList({
    category: CATEGORIES,
    access: { see: 'ansehen', change: 'ansehen und ändern' },
    nothing: ACCESS_OPTIONS.none,
  });

  return {
    signIn: {
      title: 'Anmelden',
      action: 'Anmelden',
      wrong: 'Benutzername oder Passwort ist falsch.',
      tooManyTries: (minutes) => `Zu viele Versuche. ${wait(minutes)}`,
      disabled: 'Dieses Konto ist gesperrt. Wende dich an den Admin des Servers.',
    },
    signOut: 'Abmelden',

    field: {
      username: 'Benutzername',
      usernameHint: 'Damit meldest du dich an. Er darf auf diesem Server noch nicht vergeben sein.',
      password: 'Passwort',
      currentPassword: 'Aktuelles Passwort',
      choosePassword: (least) => `Passwort (mindestens ${least} Zeichen)`,
      newPassword: (least) => `Neues Passwort (mindestens ${least} Zeichen)`,
    },
    problem: problemText,

    message: {
      notFound: {
        title: 'Nicht gefunden',
        text: 'Dieser Link funktioniert nicht. Vielleicht wurde er schon benutzt, ist abgelaufen oder wurde falsch eingegeben.',
      },
      refused: {
        title: 'Formular abgelehnt',
        text: 'Dieses Formular kam von einer anderen Website oder einer veralteten Seite. Geh zurück, lade die Seite neu und versuche es erneut.',
      },
      busy: {
        title: 'Ausgelastet',
        text: 'Der Server ist gerade ausgelastet. Versuche es gleich noch einmal.',
      },
      tooManyTries: (minutes) => ({ title: 'Zu viele Versuche', text: wait(minutes) }),
    },

    invite: {
      pageTitle: 'Einladung',
      title: 'Diesem Plan-Says-Run-Server beitreten',
      sub: 'Wähle einen Benutzernamen und ein Passwort.',
      action: 'Mein Konto erstellen',
    },
    newPassword: {
      title: 'Neues Passwort',
      sub: (account) => `Wähle ein neues Passwort für das Konto „${account}“.`,
      madeByAdmin: 'Diesen Link hat der Admin dieses Plan-Says-Run-Servers erstellt.',
      disconnects: (account) =>
        `Ein neues Passwort trennt alle Geräte und Assistenten, die mit dem Konto „${account}“ verbunden sind. Auch der Kalenderlink des Kontos wird entfernt.`,
      action: 'Passwort festlegen',
    },

    connect: {
      pageTitle: 'Verbinden',
      action: 'Verbinden',
      device: {
        title: 'Gerät verbinden',
        asks: (device, account) =>
          `Die Plan-Says-Run-App auf dem Gerät „${device}“ möchte sich mit dem Konto „${account}“ verbinden. Sie kann dann dein Training auf diesem Server lesen und ändern.`,
        onlyIfYou:
          'Verbinde das Gerät nur, wenn du das Verbinden gerade selbst in der Plan-Says-Run-App gestartet hast.',
      },
      assistant: {
        title: 'Assistenten verbinden',
        asks: (assistant) =>
          `„${assistant}“ möchte dein Training lesen und ändern. Der Name kommt vom Assistenten und ist nicht geprüft.`,
        unnamed: 'Assistent ohne Namen',
        asksUnnamed:
          'Ein Assistent, der keinen Namen angegeben hat, möchte dein Training lesen und ändern.',
        goesBack: (host) => `Nach dem Verbinden kommst du hierhin zurück: ${host}.`,
        mayUse: 'Worauf der Assistent zugreifen darf',
        category: CATEGORIES,
        accessOption: ACCESS_OPTIONS,
      },
      failed: {
        title: 'Verbinden nicht möglich',
        badLink: {
          app: 'Dieser Link zum Verbinden ist ungültig. Starte das Verbinden in der App neu.',
          assistant: `Dieser Link zum Verbinden ist ungültig. ${RESTART_IN_ASSISTANT}`,
        },
        unknownAccess: `Der Assistent möchte einen Zugriff, den dieser Server nicht anbietet. ${RESTART_IN_ASSISTANT}`,
        tooManyAssistants: (most) =>
          `Du hast schon ${most} Assistenten verbunden. Trenne zuerst einen auf der Seite deines Kontos.`,
      },
    },

    account: {
      title: 'Konto',
      openApp: 'Plan Says Run öffnen',
      admin: 'Verwaltung',
      notice: {
        password: 'Dein Passwort ist geändert. Andere Browser sind abgemeldet.',
        revoked: 'Das Gerät ist getrennt.',
        assistant: 'Der Assistent ist getrennt.',
        calendar: 'Der Kalenderlink funktioniert nicht mehr.',
      },
      devices: 'Geräte',
      device: (name, usedAt) => `${name}, ${lastUse(usedAt)}`,
      noDevices: 'Es sind keine Geräte verbunden.',
      assistants: 'Assistenten',
      assistant: (name, grants, connectedAt, usedAt) =>
        `${name}. ${access(grants)}. Verbunden: ${time(connectedAt)}, ${lastUse(usedAt)}`,
      access,
      noAssistants: 'Es sind keine Assistenten verbunden.',
      calendar: {
        title: 'Kalenderlink',
        what: 'Mit einem Link kann deine Kalender-App deine Einheiten anzeigen. Änderungen erscheinen dort manchmal erst nach Stunden, in Google Kalender noch später.',
        who: 'Wer den Link hat, kann deine Einheiten sehen, und auch, wann und wie weit du gelaufen bist. Google Kalender funktioniert nur, wenn dieser Server aus dem Internet erreichbar ist.',
        notBoth:
          'Wenn der Kalender in der iPhone-App eingeschaltet ist, schalte ihn dort aus, bevor du einen Link nutzt, sonst siehst du jede Einheit doppelt.',
        make: 'Link erstellen',
        once: 'Abonniere diese Adresse in deiner Kalender-App. Kopiere sie jetzt: Sie wird nur einmal angezeigt.',
        copy: 'Kopieren',
        copied: 'Kopiert',
        made: (at) => `Du hast schon einen Link. Erstellt: ${time(at)}.`,
        replace: 'Link ersetzen',
        oldStops:
          'Wenn du den Link ersetzt oder entfernst, funktioniert der alte sofort nicht mehr.',
        remove: 'Link entfernen',
      },
      changePassword: { title: 'Passwort ändern', action: 'Passwort ändern' },
      delete: {
        title: 'Konto löschen',
        sub: 'Das löscht dein Training samt Verlauf, deine Geräte, deine Assistenten und deinen Kalenderlink von diesem Server.',
        action: 'Mein Konto löschen',
        notAdmin: 'Das Admin-Konto lässt sich nicht löschen.',
        done: {
          title: 'Konto gelöscht',
          text: 'Dein Konto und das Training darin sind gelöscht.',
        },
      },
    },
  };
}
