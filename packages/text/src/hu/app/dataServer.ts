import type { ConnectProblem, SyncedChange } from '../../codes.js';
import type { Shared } from '../../en/app/shared.js';
import type { ChangeContext } from '../../en/changes.js';
import type { Format } from '../../format.js';
import type { Text } from '../../text.js';
import { agoText } from './fragments.js';

const CONNECT_PROBLEMS: Record<Exclude<ConnectProblem, 'unreadableHere'>, string> = {
  badAddress:
    'A címet https:// előtaggal írd be (http:// csak a localhost vagy a 127.0.0.1 címhez jó).',
  noServer:
    'Ezen a címen nem válaszolt Plan Says Run-szerver. Ellenőrizd a címet, és próbáld újra.',
  noSignIn: 'A bejelentkezés nem fejeződött be. Próbáld újra.',
  keyNotSaved: 'A Plan Says Run nem tudta menteni a bejelentkezést ezen a telefonon. Próbáld újra.',
  exportFailed: 'Az exportfájlt nem sikerült menteni, ezért semmi nem változott. Próbáld újra.',
  notReplaced:
    'Az ezen a telefonon lévő edzésadatokat nem sikerült lecserélni, ezért semmi nem változott.',
  busy: 'A Plan Says Run már csatlakozik. Várd meg, amíg befejezi.',
  unknown: 'Nem sikerült csatlakozni. Próbáld újra.',
  // The answers of the server
  offline: 'A szervered nem érhető el. Ellenőrizd a kapcsolatot, és próbáld újra.',
  unauthorized: 'A szervered nem fogadta el a bejelentkezést. Csatlakozz újra.',
  invalid: 'A szervered olyan választ küldött, amelyet a Plan Says Run nem tud értelmezni.',
  updateApp: 'Frissítsd a Plan Says Runt, hogy csatlakozhass ehhez a szerverhez.',
  updateServer: 'Frissítsd a Plan Says Run-szerveredet, aztán csatlakozz újra.',
  tooLarge: 'Túl sok az edzésadatod ehhez a szerverhez.',
  notEmpty: 'A szervereden közben megváltoztak az edzésadatok. Próbáld újra.',
};

const NEWER_SERVER = 'A szervereden újabb Plan Says Run fut.';

// The runner's own server: connect, sync, disconnect, and the changes that need a choice
export function serverText(
  f: Format,
  { planName }: Shared,
  changeName: (change: SyncedChange, context: ChangeContext) => string,
  unreadableHere: string,
): Text['data']['server'] {
  const notArrived = (n: number) => (n === 0 ? '' : ` ${n} módosítás nem jutott el a szerveredre.`);

  return {
    note: 'A Plan Says Run megnyitásakor és minden módosítás után szinkronizál. A téma, a nyelv, a szövegméret és az Apple Watch beállításai ezen a telefonon maradnak.',
    signedInAs: (account) => `Bejelentkezve: ${account}`,

    // Settings shows a title beside the name of the row, so each is short
    status: {
      upToDate: 'Naprakész',
      synced: (minutes) => `Szinkronizálva: ${agoText(minutes)}`,
      waiting: (n) => (n === 0 ? 'Nem vár módosítás' : `${n} módosítás vár`),
      offline: (n) =>
        n === 0
          ? 'A szerver nem érhető el.'
          : 'A szerver nem érhető el. A módosításaid megvannak ezen a telefonon.',
      checkAgain: 'A Ma lapon vár egy módosítás, amelyet újra meg kell nézned.',
      updateServer: (n) => ({
        title: 'Frissítsd a szervert',
        sub:
          n === 0
            ? 'A szinkronizálás újraindul, amint a szervereden újabb Plan Says Run fut.'
            : `${n} módosítás vár, amíg a szervereden nem fut újabb Plan Says Run.`,
      }),
      updateApp: {
        title: 'Frissítsd a Plan Says Runt',
        sub: 'A szerveredhez újabb app kell. A módosítások addig ezen a telefonon várnak.',
      },
      tooLarge: {
        title: 'Túl nagy módosítás',
        sub: 'Egy módosítást nem lehet szinkronizálni, mert túl nagy a szerverednek.',
      },
      broken: {
        title: 'Szinkronizálási hiba',
        sub: 'Nem sikerült az adatcsere a szervereddel. A módosításaid ezen a telefonon maradnak.',
      },
      stopped: {
        title: 'Szinkronizálási hiba',
        sub: 'Hiba történt szinkronizálás közben. A módosításaid ezen a telefonon maradnak.',
      },
      disconnected: {
        title: 'Leválasztva',
        sub: 'Ennek a telefonnak a kulcsát törölték a szerveren. Az edzésadataid itt megmaradnak.',
      },
      choose: {
        title: 'Választanod kell',
        sub: 'A szervereden lévő edzésadatokat egy másik eszközön lecserélték, vagy biztonsági mentésből állították vissza. Döntsd el, melyikeket tartod meg.',
      },
    },
    action: {
      syncNow: 'Szinkronizálás',
      tryAgain: 'Újrapróbálás',
      connect: 'Csatlakozás',
      choose: 'Választás',
    },

    web: {
      note: 'Az edzésadataid a szervereden vannak. Ez a böngésző csak a témát és a nyelvet jegyzi meg.',
      account: {
        title: 'Fiókoldal',
        sub: 'Jelszó, eszközök, asszisztensek, naptárlink és kijelentkezés',
      },
      status: {
        offline: (n) =>
          n === 0
            ? 'A szerver nem érhető el.'
            : `A szerver nem érhető el. ${n} módosítás még nincs elmentve, ezért ne zárd be ezt az oldalt.`,
        updateApp: (n) => ({
          title: 'Töltsd újra az oldalt',
          sub:
            n === 0
              ? NEWER_SERVER
              : `${NEWER_SERVER} ${n} módosítás nincs elmentve, és elvész, ha újratöltöd az oldalt.`,
        }),
        tooLarge: {
          title: 'Túl nagy módosítás',
          sub: 'Egy módosítás túl nagy a szerverednek, és a későbbiek is várnak miatta. Töltsd újra az oldalt, ha ezek nélkül folytatnád.',
        },
        broken: {
          title: 'Szinkronizálási hiba',
          sub: 'Nem sikerült az adatcsere a szervereddel. Ha bezárod ezt az oldalt, a még nem mentett módosításaid elvesznek.',
        },
        stopped: {
          title: 'Szinkronizálási hiba',
          sub: 'Hiba történt szinkronizálás közben. Ha bezárod ezt az oldalt, a még nem mentett módosításaid elvesznek.',
        },
        signedOut: (n) => ({
          title: 'Kijelentkezve',
          sub: `Már nem vagy bejelentkezve, ezért itt többé semmit nem mentünk el.${notArrived(n)}`,
        }),
        replaced: (n) => ({
          title: 'Lecserélt edzésadatok',
          sub: `Az edzésadataidat egy másik eszközön lecserélték, vagy valaki más jelentkezett be itt, ezért itt többé semmit nem mentünk el.${notArrived(n)}`,
        }),
      },
      action: { reload: 'Újratöltés', signIn: 'Bejelentkezés' },
    },

    connect: {
      title: 'Csatlakozás szerverhez',
      optional: 'Nem kötelező. Szerver nélkül ez a telefon tárolja az edzésadataidat.',
      note: 'Ha saját szervert üzemeltetsz, az is tárolja az edzésadataidat, így az AI-asszisztensed és egy böngésző is használhatja őket.',
      sub: 'A saját Plan Says Run-szervered címe.',
      address: 'A szerver címe',
      addressHint:
        'Ezután a szervered saját oldalán jelentkezel be. A Plan Says Run soha nem látja a jelszavadat.',
      connecting: 'Csatlakozás…',
      problem: { ...CONNECT_PROBLEMS, unreadableHere },
      cancelFailed: 'Nem sikerült megszakítani. Próbáld újra.',
    },

    disconnect: {
      action: 'Leválasztás',
      disconnecting: 'Leválasztás…',
      title: (host) => `Leválasztod ezt a szervert: ${host}?`,
      sub: 'Az edzésadataid megmaradnak ezen a telefonon, és mostantól a módosításaidat is csak itt tároljuk. A szerver megtartja a saját másolatát.',
      waiting: (n) =>
        `${n} módosítás még nem jutott el a szerverre. ${n === 1 ? 'Ez csak ezen a telefonon marad meg.' : 'Ezek csak ezen a telefonon maradnak meg.'}`,
      note: 'Ennek a telefonnak a kulcsát a szerveren, a fiókod oldalán törölheted.',
      failed: 'Nem sikerült leválasztani. Próbáld újra.',
    },

    keepWhich: {
      title: 'Melyik edzésadatokat tartod meg?',
      sub: 'Ezen a telefonon és a szervereden is vannak edzésadatok. Amelyiket megtartod, az felülírja a másikat.',
      side: {
        phone: { title: 'A telefonon lévőket', replaces: 'Ezek felülírják a szerveren lévőket.' },
        server: { title: 'A szerveren lévőket', replaces: 'Ezek felülírják a telefonon lévőket.' },
      },
      has: ({ plan, race, runs }, changedMinutes) => {
        const named = [
          ...(plan ? [planName(plan.request, plan.unit)] : []),
          ...(race ? [f.date(race, 'long')] : []),
        ];
        return [
          ...(named.length > 0 ? [named.join(', ')] : []),
          `${runs} futás`,
          ...(changedMinutes === undefined ? [] : [`módosítva: ${agoText(changedMinutes)}`]),
        ].join(' · ');
      },
      working: 'Folyamatban…',
      note: 'Amelyiket nem tartod meg, azt előbb exportfájlba mentjük a megosztási menün keresztül.',
    },

    recheck: {
      title: 'Módosítás ellenőrzése',
      notice: (change, behind, context) => {
        const differs = `A terved megváltozott a következő módosítás óta: „${changeName(change, context)}”. Ennek a módosításnak most más az eredménye.`;
        return behind === 0 ? differs : `${differs} Mögötte ${behind} másik módosítás vár.`;
      },
      start: (request, unit) =>
        `Ezzel új terv indul: ${planName(request, unit)}. Ez a szervereden lévő terv helyébe lép.`,
      notShown:
        'A terved egy másik eszközön megváltozott, mióta ezt a módosítást megadtad. A szervereden lévő tervhez nem tudjuk megmutatni, mit változtatna.',
      failed: {
        apply: 'A módosítást nem sikerült végrehajtani. Próbáld újra.',
        drop: 'A módosítást nem sikerült elvetni. Próbáld újra.',
      },
    },
  };
}
