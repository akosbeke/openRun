import { accessList } from '../accessList.js';
import type { Access, AccessCategory, AccountProblem } from '../codes.js';
import type { Format } from '../format.js';
import type { Text } from '../text.js';

const CATEGORIES: Record<AccessCategory, string> = {
  plan: 'Terv',
  runs: 'Futások',
  fitness: 'Edzettség',
  profile: 'Profil',
  strength: 'Erősítés',
};

const ACCESS_OPTIONS: Record<Access, string> = {
  none: 'Nincs hozzáférés',
  see: 'Megtekintés',
  change: 'Megtekintés és módosítás',
};

function problemText(problem: AccountProblem): string {
  switch (problem.code) {
    case 'noName':
      return 'Válassz felhasználónevet.';
    case 'nameTooLong':
      return `A felhasználónév legfeljebb ${problem.most} karakter lehet.`;
    case 'nameCharacters':
      return 'Betűket, számjegyeket és szóközöket használj.';
    case 'nameTaken':
      return 'Ez a felhasználónév már foglalt. Válassz másikat.';
    case 'passwordTooShort':
      return `A jelszó legalább ${problem.least} karakter legyen.`;
    case 'wrongPassword':
      return 'Hibás jelszó.';
    case 'wrongCurrentPassword':
      return 'A jelenlegi jelszó hibás.';
  }
}

const RESTART_IN_ASSISTANT = 'Kezdd újra a csatlakozást az asszisztensben.';

// The pages of the runner's own server. An account, a device or an assistant gets no ending
export function serverPages(f: Format): Text['server'] {
  const wait = (minutes: number) => `Várj ${minutes} percet, aztán próbáld újra.`;
  const time = (at: string) =>
    `${f.date(at.slice(0, 10), 'shortYear')} ${f.timeOfDay(Number(at.slice(11, 13)), Number(at.slice(14, 16)))} (UTC)`;
  const lastUse = (at: string | null) =>
    at === null ? 'még nem volt használva' : `utoljára használva: ${time(at)}`;
  const access = accessList({
    category: CATEGORIES,
    access: { see: 'megtekintés', change: 'megtekintés és módosítás' },
    nothing: 'Semmihez nem fér hozzá',
  });

  return {
    signIn: {
      title: 'Bejelentkezés',
      action: 'Bejelentkezés',
      wrong: 'Hibás felhasználónév vagy jelszó.',
      tooManyTries: (minutes) => `Túl sok próbálkozás. ${wait(minutes)}`,
      disabled: 'Ez a fiók le van tiltva. Fordulj a szerver adminjához.',
    },
    signOut: 'Kijelentkezés',

    field: {
      username: 'Felhasználónév',
      usernameHint: 'Ezzel jelentkezel be. Nem egyezhet meg egy másik futó felhasználónevével.',
      password: 'Jelszó',
      currentPassword: 'Jelenlegi jelszó',
      choosePassword: (least) => `Jelszó (legalább ${least} karakter)`,
      newPassword: (least) => `Új jelszó (legalább ${least} karakter)`,
    },
    problem: problemText,

    message: {
      notFound: {
        title: 'Nem található',
        text: 'Ez a link nem működik: lehet, hogy már felhasználták, lejárt, vagy hibásan írták be.',
      },
      refused: {
        title: 'Elutasított űrlap',
        text: 'Ez az űrlap egy másik webhelyről vagy egy régi oldalról érkezett. Lépj vissza, töltsd be újra az oldalt, és próbáld újra.',
      },
      busy: {
        title: 'Túlterhelt szerver',
        text: 'A szerver most túlterhelt. Próbáld újra pár pillanat múlva.',
      },
      tooManyTries: (minutes) => ({ title: 'Túl sok próbálkozás', text: wait(minutes) }),
    },

    invite: {
      pageTitle: 'Csatlakozás',
      title: 'Csatlakozás ehhez a Plan Says Run-szerverhez',
      sub: 'Válassz felhasználónevet és jelszót.',
      action: 'Fiók létrehozása',
    },
    newPassword: {
      title: 'Új jelszó',
      sub: (account) => `Válassz új jelszót ehhez a fiókhoz: ${account}.`,
      madeByAdmin: 'Ezt a linket ennek a Plan Says Run-szervernek az adminja készítette.',
      disconnects: (account) =>
        `Az új jelszó beállításakor minden eszközt és asszisztenst leválasztunk erről a fiókról: ${account}. A fiók naptárlinkjét is töröljük.`,
      action: 'Jelszó beállítása',
    },

    connect: {
      pageTitle: 'Csatlakoztatás',
      action: 'Csatlakoztatás',
      device: {
        title: 'Eszköz csatlakoztatása',
        asks: (device, account) =>
          `A Plan Says Run app csatlakozni szeretne ehhez a fiókhoz: ${account}. Az eszköz neve: „${device}”. Az app olvasni és módosítani tudja majd az edzésadataidat ezen a szerveren.`,
        onlyIfYou:
          'Csak akkor csatlakoztasd, ha épp most te indítottad el a csatlakozást a Plan Says Run appban.',
      },
      assistant: {
        title: 'Asszisztens csatlakoztatása',
        asks: (assistant) =>
          `Ez az asszisztens olvasni és módosítani szeretné az edzésadataidat: „${assistant}”. A nevet az asszisztens adta meg, és nincs ellenőrizve.`,
        unnamed: 'Névtelen asszisztens',
        asksUnnamed:
          'Egy asszisztens olvasni és módosítani szeretné az edzésadataidat. Nevet nem adott meg.',
        goesBack: (host) => `A csatlakoztatás után ide jutsz vissza: ${host}.`,
        mayUse: 'Mihez férhet hozzá?',
        category: CATEGORIES,
        accessOption: ACCESS_OPTIONS,
      },
      failed: {
        title: 'Nem lehet csatlakozni',
        badLink: {
          app: 'Ez a csatlakozási link érvénytelen. Kezdd újra a csatlakozást az appban.',
          assistant: `Ez a csatlakozási link érvénytelen. ${RESTART_IN_ASSISTANT}`,
        },
        unknownAccess: `Az asszisztens olyan hozzáférést kér, amelyet ez a szerver nem kínál. ${RESTART_IN_ASSISTANT}`,
        tooManyAssistants: (most) =>
          `Már ${most} asszisztens van csatlakoztatva. Előbb válassz le egyet a fiókod oldalán.`,
      },
    },

    account: {
      title: 'Fiók',
      openApp: 'A Plan Says Run megnyitása',
      admin: 'Adminisztráció',
      notice: {
        password: 'Megváltozott a jelszavad. A többi böngészőből kijelentkeztettünk.',
        revoked: 'Az eszközt leválasztottuk.',
        assistant: 'Az asszisztenst leválasztottuk.',
        calendar: 'A naptárlink már nem működik.',
      },
      devices: 'Eszközök',
      device: (name, usedAt) => `${name}, ${lastUse(usedAt)}`,
      noDevices: 'Nincs csatlakoztatott eszköz.',
      assistants: 'Asszisztensek',
      assistant: (name, grants, connectedAt, usedAt) =>
        `${name}. ${access(grants)}. Csatlakoztatva: ${time(connectedAt)}, ${lastUse(usedAt)}`,
      access,
      noAssistants: 'Nincs csatlakoztatott asszisztens.',
      calendar: {
        title: 'Naptárlink',
        what: 'Egy linkkel a naptárappod is meg tudja mutatni az edzéseidet. A változások néha csak órák múlva jelennek meg benne, a Google Naptárban még később.',
        who: 'Aki ismeri a linket, láthatja az edzéseidet, és azt is, hogy mikor és mennyit futottál. A Google Naptár csak akkor működik, ha ez a szerver elérhető az internetről.',
        notBoth:
          'Ha az iPhone-appban be van kapcsolva a naptár, kapcsold ki, mielőtt linket használsz, különben minden edzést kétszer látsz.',
        make: 'Link létrehozása',
        once: 'Iratkozz fel erre a címre a naptárappodban. Másold ki most, mert csak egyszer jelenik meg.',
        copy: 'Másolás',
        copied: 'Másolva',
        made: (at) => `Már van linked. Létrehozva: ${time(at)}.`,
        replace: 'Link cseréje',
        oldStops: 'Ha lecseréled vagy törlöd a linket, a régi azonnal érvényét veszti.',
        remove: 'Link törlése',
      },
      changePassword: { title: 'Jelszó módosítása', action: 'Jelszó módosítása' },
      delete: {
        title: 'Fiók törlése',
        sub: 'Ezzel törlöd erről a szerverről az edzésadataidat az előzményeikkel együtt, valamint az eszközeidet, az asszisztenseidet és a naptárlinkedet.',
        action: 'Fiókom törlése',
        notAdmin: 'Az admin fiókját nem lehet törölni.',
        done: {
          title: 'Fiók törölve',
          text: 'A fiókodat és a hozzá tartozó edzésadatokat töröltük.',
        },
      },
    },
  };
}
