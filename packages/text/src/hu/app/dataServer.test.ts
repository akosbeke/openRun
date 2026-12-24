import type { PlanRequest } from '@plansays/engine';
import { RUNNERS } from '../../../../engine/src/fixtures/runners.js';
import { textFor } from '../../text.js';

const { server } = textFor('hu').data;
const { status } = server;
const context = { unit: 'km', today: '2026-12-16' } as const;
const race = RUNNERS.benchmark as Extract<PlanRequest, { kind: 'race' }>;
const named = { ...race, race: { ...race.race, name: 'Balaton Félmaraton' } };
const base = RUNNERS.baseOpenEnded as PlanRequest;

it('says what a connected server does, and whose it is', () => {
  expect(server.note).toBe(
    'A Plan Says Run megnyitásakor és minden módosítás után szinkronizál. A téma, a nyelv, a szövegméret és az Apple Watch beállításai ezen a telefonon maradnak.',
  );
  expect(server.signedInAs('Ana')).toBe('Bejelentkezve: Ana');
});

describe('the sync status', () => {
  it.each([
    [0, 'Szinkronizálva: az imént'],
    [1, 'Szinkronizálva: 1 perce'],
    [5, 'Szinkronizálva: 5 perce'],
    [60, 'Szinkronizálva: 1 órája'],
    [600, 'Szinkronizálva: 10 órája'],
    [2880, 'Szinkronizálva: 2 napja'],
  ])('synced %s minutes ago', (minutes, said) => {
    expect(status.synced(minutes)).toBe(said);
  });

  it.each([
    [
      0,
      'Nem vár módosítás',
      'A szerver nem érhető el.',
      'A szinkronizálás újraindul, amint a szervereden újabb Plan Says Run fut.',
    ],
    [
      1,
      '1 módosítás vár',
      'A szerver nem érhető el. A módosításaid megvannak ezen a telefonon.',
      '1 módosítás vár, amíg a szervereden nem fut újabb Plan Says Run.',
    ],
    [
      2,
      '2 módosítás vár',
      'A szerver nem érhető el. A módosításaid megvannak ezen a telefonon.',
      '2 módosítás vár, amíg a szervereden nem fut újabb Plan Says Run.',
    ],
  ])('%s changes', (n, waiting, offline, sub) => {
    expect(status.waiting(n)).toBe(waiting);
    expect(status.offline(n)).toBe(offline);
    expect(status.updateServer(n)).toEqual({ title: 'Frissítsd a szervert', sub });
  });

  it('every other status', () => {
    expect(status).toMatchObject({
      upToDate: 'Naprakész',
      checkAgain: 'A Ma lapon vár egy módosítás, amelyet újra meg kell nézned.',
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
    });
  });

  it('what can be done about it', () => {
    expect(server.action).toEqual({
      syncNow: 'Szinkronizálás',
      tryAgain: 'Újrapróbálás',
      connect: 'Csatlakozás',
      choose: 'Választás',
    });
  });
});

it('asks for the address of a server', () => {
  expect(server.connect).toMatchObject({
    title: 'Csatlakozás szerverhez',
    optional: 'Nem kötelező. Szerver nélkül ez a telefon tárolja az edzésadataidat.',
    note: 'Ha saját szervert üzemeltetsz, az is tárolja az edzésadataidat, így az AI-asszisztensed és egy böngésző is használhatja őket.',
    sub: 'A saját Plan Says Run-szervered címe.',
    address: 'A szerver címe',
    addressHint:
      'Ezután a szervered saját oldalán jelentkezel be. A Plan Says Run soha nem látja a jelszavadat.',
    connecting: 'Csatlakozás…',
    cancelFailed: 'Nem sikerült megszakítani. Próbáld újra.',
  });
});

it('says why a connect failed', () => {
  expect(server.connect.problem).toEqual({
    badAddress:
      'A címet https:// előtaggal írd be (http:// csak a localhost vagy a 127.0.0.1 címhez jó).',
    noServer:
      'Ezen a címen nem válaszolt Plan Says Run-szerver. Ellenőrizd a címet, és próbáld újra.',
    noSignIn: 'A bejelentkezés nem fejeződött be. Próbáld újra.',
    keyNotSaved:
      'A Plan Says Run nem tudta menteni a bejelentkezést ezen a telefonon. Próbáld újra.',
    exportFailed: 'Az exportfájlt nem sikerült menteni, ezért semmi nem változott. Próbáld újra.',
    notReplaced:
      'Az ezen a telefonon lévő edzésadatokat nem sikerült lecserélni, ezért semmi nem változott.',
    busy: 'A Plan Says Run már csatlakozik. Várd meg, amíg befejezi.',
    unreadableHere:
      'Néhány mentett fájlt most nem lehet beolvasni. Nyisd meg újra a Plan Says Runt, és próbáld újra.',
    unknown: 'Nem sikerült csatlakozni. Próbáld újra.',
    offline: 'A szervered nem érhető el. Ellenőrizd a kapcsolatot, és próbáld újra.',
    unauthorized: 'A szervered nem fogadta el a bejelentkezést. Csatlakozz újra.',
    invalid: 'A szervered olyan választ küldött, amelyet a Plan Says Run nem tud értelmezni.',
    updateApp: 'Frissítsd a Plan Says Runt, hogy csatlakozhass ehhez a szerverhez.',
    updateServer: 'Frissítsd a Plan Says Run-szerveredet, aztán csatlakozz újra.',
    tooLarge: 'Túl sok az edzésadatod ehhez a szerverhez.',
    notEmpty: 'A szervereden közben megváltoztak az edzésadatok. Próbáld újra.',
  });
});

it('says what a disconnect does', () => {
  const { title, waiting, ...words } = server.disconnect;
  expect(title('run.example.com')).toBe('Leválasztod ezt a szervert: run.example.com?');
  expect(words).toEqual({
    action: 'Leválasztás',
    disconnecting: 'Leválasztás…',
    sub: 'Az edzésadataid megmaradnak ezen a telefonon, és mostantól a módosításaidat is csak itt tároljuk. A szerver megtartja a saját másolatát.',
    note: 'Ennek a telefonnak a kulcsát a szerveren, a fiókod oldalán törölheted.',
    failed: 'Nem sikerült leválasztani. Próbáld újra.',
  });
  expect([1, 2, 10].map(waiting)).toEqual([
    '1 módosítás még nem jutott el a szerverre. Ez csak ezen a telefonon marad meg.',
    '2 módosítás még nem jutott el a szerverre. Ezek csak ezen a telefonon maradnak meg.',
    '10 módosítás még nem jutott el a szerverre. Ezek csak ezen a telefonon maradnak meg.',
  ]);
});

describe('which training to keep', () => {
  const { has, ...words } = server.keepWhich;

  it('says what keeping each side replaces', () => {
    expect(words).toEqual({
      title: 'Melyik edzésadatokat tartod meg?',
      sub: 'Ezen a telefonon és a szervereden is vannak edzésadatok. Amelyiket megtartod, az felülírja a másikat.',
      side: {
        phone: { title: 'A telefonon lévőket', replaces: 'Ezek felülírják a szerveren lévőket.' },
        server: { title: 'A szerveren lévőket', replaces: 'Ezek felülírják a telefonon lévőket.' },
      },
      working: 'Folyamatban…',
      note: 'Amelyiket nem tartod meg, azt előbb exportfájlba mentjük a megosztási menün keresztül.',
    });
  });

  it('says what each side has', () => {
    const plan = { request: named, unit: 'km' } as const;
    const date = '2027-04-11';
    expect(has({ plan, race: date, runs: 12 }, 180)).toBe(
      'Balaton Félmaraton, 2027. ápr. 11., vasárnap · 12 futás · módosítva: 3 órája',
    );
    expect(has({ plan, race: date, runs: 1 }, 0)).toBe(
      'Balaton Félmaraton, 2027. ápr. 11., vasárnap · 1 futás · módosítva: az imént',
    );
    expect(has({ plan: { request: base, unit: 'km' }, runs: 2 }, undefined)).toBe(
      'Alapozó terv · 2 futás',
    );
    expect(has({ runs: 0 }, 5)).toBe('0 futás · módosítva: 5 perce');
    expect(has({ runs: 0 }, undefined)).toBe('0 futás');
  });
});

describe('a change to check again', () => {
  const { recheck } = server;

  it.each([
    [
      0,
      'A terved megváltozott a következő módosítás óta: „Edzés naplózása”. Ennek a módosításnak most más az eredménye.',
    ],
    [
      1,
      'A terved megváltozott a következő módosítás óta: „Edzés naplózása”. Ennek a módosításnak most más az eredménye. Mögötte 1 másik módosítás vár.',
    ],
    [
      2,
      'A terved megváltozott a következő módosítás óta: „Edzés naplózása”. Ennek a módosításnak most más az eredménye. Mögötte 2 másik módosítás vár.',
    ],
  ])('names it and the %s behind it', (behind, said) => {
    expect(recheck.title).toBe('Módosítás ellenőrzése');
    expect(recheck.notice({ op: 'logSession' }, behind, context)).toBe(said);
  });

  it('says which plan a held start would put on the server', () => {
    const start = (request: PlanRequest) => recheck.start(request, 'km');
    expect(start(named)).toBe(
      'Ezzel új terv indul: Balaton Félmaraton. Ez a szervereden lévő terv helyébe lép.',
    );
    expect(start(base)).toBe(
      'Ezzel új terv indul: Alapozó terv. Ez a szervereden lévő terv helyébe lép.',
    );
    expect(start({ ...race, race: { ...race.race, distance: { customM: 8500 } } })).toBe(
      'Ezzel új terv indul: 8,5 km-es verseny. Ez a szervereden lévő terv helyébe lép.',
    );
  });

  it('says that it cannot be shown, applied or dropped', () => {
    expect(recheck.notShown).toBe(
      'A terved egy másik eszközön megváltozott, mióta ezt a módosítást megadtad. A szervereden lévő tervhez nem tudjuk megmutatni, mit változtatna.',
    );
    expect(recheck.failed).toEqual({
      apply: 'A módosítást nem sikerült végrehajtani. Próbáld újra.',
      drop: 'A módosítást nem sikerült elvetni. Próbáld újra.',
    });
  });
});

describe('the web view of a server', () => {
  const { web } = server;

  it.each([
    [
      0,
      'A szerver nem érhető el.',
      'A szervereden újabb Plan Says Run fut.',
      'Már nem vagy bejelentkezve, ezért itt többé semmit nem mentünk el.',
      'Az edzésadataidat egy másik eszközön lecserélték, vagy valaki más jelentkezett be itt, ezért itt többé semmit nem mentünk el.',
    ],
    [
      1,
      'A szerver nem érhető el. 1 módosítás még nincs elmentve, ezért ne zárd be ezt az oldalt.',
      'A szervereden újabb Plan Says Run fut. 1 módosítás nincs elmentve, és elvész, ha újratöltöd az oldalt.',
      'Már nem vagy bejelentkezve, ezért itt többé semmit nem mentünk el. 1 módosítás nem jutott el a szerveredre.',
      'Az edzésadataidat egy másik eszközön lecserélték, vagy valaki más jelentkezett be itt, ezért itt többé semmit nem mentünk el. 1 módosítás nem jutott el a szerveredre.',
    ],
    [
      2,
      'A szerver nem érhető el. 2 módosítás még nincs elmentve, ezért ne zárd be ezt az oldalt.',
      'A szervereden újabb Plan Says Run fut. 2 módosítás nincs elmentve, és elvész, ha újratöltöd az oldalt.',
      'Már nem vagy bejelentkezve, ezért itt többé semmit nem mentünk el. 2 módosítás nem jutott el a szerveredre.',
      'Az edzésadataidat egy másik eszközön lecserélték, vagy valaki más jelentkezett be itt, ezért itt többé semmit nem mentünk el. 2 módosítás nem jutott el a szerveredre.',
    ],
  ])('says what becomes of %s changes', (n, offline, updateApp, signedOut, replaced) => {
    expect(web.status.offline(n)).toBe(offline);
    expect(web.status.updateApp(n)).toEqual({ title: 'Töltsd újra az oldalt', sub: updateApp });
    expect(web.status.signedOut(n)).toEqual({ title: 'Kijelentkezve', sub: signedOut });
    expect(web.status.replaced(n)).toEqual({ title: 'Lecserélt edzésadatok', sub: replaced });
  });

  it('says where the training is, and what else can be wrong', () => {
    expect(web.note).toBe(
      'Az edzésadataid a szervereden vannak. Ez a böngésző csak a témát és a nyelvet jegyzi meg.',
    );
    expect(web.account).toEqual({
      title: 'Fiókoldal',
      sub: 'Jelszó, eszközök, asszisztensek, naptárlink és kijelentkezés',
    });
    expect(web.status.tooLarge).toEqual({
      title: 'Túl nagy módosítás',
      sub: 'Egy módosítás túl nagy a szerverednek, és a későbbiek is várnak miatta. Töltsd újra az oldalt, ha ezek nélkül folytatnád.',
    });
    expect(web.status.broken).toEqual({
      title: 'Szinkronizálási hiba',
      sub: 'Nem sikerült az adatcsere a szervereddel. Ha bezárod ezt az oldalt, a még nem mentett módosításaid elvesznek.',
    });
    expect(web.status.stopped).toEqual({
      title: 'Szinkronizálási hiba',
      sub: 'Hiba történt szinkronizálás közben. Ha bezárod ezt az oldalt, a még nem mentett módosításaid elvesznek.',
    });
    expect(web.action).toEqual({ reload: 'Újratöltés', signIn: 'Bejelentkezés' });
  });
});
