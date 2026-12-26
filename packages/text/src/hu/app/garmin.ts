import type { Text } from '../../text.js';

const AGAIN = 'A Plan Says Run a következő megnyitáskor újra megpróbálja.';

export const GARMIN: Text['garmin'] = {
  row: {
    on: 'Be',
    off: 'Ki',
    notUpdated: 'Most nem frissül',
    notOnWatch: 'A futások nem jutnak el az órádra',
    notSaved: 'Nem sikerült menteni a választásodat',
    notRemoved: 'Nem sikerült törölni a futásokat',
  },
  service: 'intervals.icu',
  connecting: 'Csatlakozás…',
  steps: {
    link: {
      title: '1. Kapcsold össze az órádat az intervals.icu oldallal',
      sub: 'Hozz létre ott egy ingyenes fiókot. A „Settings”, „Connections” oldalon a Garminnál, a COROS-nál vagy a Suuntónál jelöld be az „Upload planned workouts” lehetőséget, és engedélyezd a hozzáférést.',
    },
    connect: {
      title: '2. Csatlakoztasd az intervals.icu oldalt',
      sub: 'Jelentkezz be ott, és engedélyezd, hogy a Plan Says Run elküldje a futásaidat.',
    },
  },
  offer:
    'A tervezett futásaid az intervals.icu ingyenes edzésoldalra kerülnek, az pedig továbbítja őket a Garminnak, a COROS-nak vagy a Suuntónak. Ha ott még nincs küszöbtempód a futáshoz, a Plan Says Run megadja a tervedben szereplőt. A Suunto támogatása kísérleti.',
  note: 'A tervezett futásaid az intervals.icu oldalra kerülnek, az pedig továbbítja őket a Garminnak, a COROS-nak vagy a Suuntónak. Akkor frissülnek, amikor a Plan Says Run meg van nyitva. A Garmin a következő 7 nap futásait kapja meg, a mait is beleértve. Az újak néhány perc alatt érnek oda. A Suunto támogatása kísérleti.',
  connectedAs: (name) => `Csatlakoztatva, fiók: ${name}`,
  connected: 'Csatlakoztatva',
  problem: {
    noCalendar:
      'A Plan Says Run csak akkor tudja elküldeni a futásaidat, ha hozzáfér a naptáradhoz az intervals.icu oldalon. Csatlakozz újra, és engedélyezd.',
    noSignIn: 'A bejelentkezés nem fejeződött be. Próbáld újra.',
    notSaved: 'Nem sikerült menteni a kapcsolatot ezen a telefonon. Próbáld újra.',
    offline: 'Az intervals.icu nem érhető el. Ellenőrizd az internetkapcsolatot, és próbáld újra.',
  },
  updating: 'Frissítés…',
  upToDate: 'Naprakész',
  sent: (runs) => (runs === 0 ? 'Nincs futás a következő 14 napban' : `${runs} futás elküldve`),
  checking: 'Annak ellenőrzése, hogy eljutnak-e az órádra…',
  unknown: 'A Plan Says Run nem tudja ellenőrizni, hogy eljutnak-e az órádra.',
  offline: { title: 'Az intervals.icu nem érhető el', sub: AGAIN },
  failed: { title: 'Nem sikerült frissíteni a futásokat', sub: AGAIN },
  ended: {
    title: 'Megszűnt a hozzáférés',
    sub: 'A futásaid most nem frissülnek. Csatlakozz újra a folytatáshoz.',
  },
  unreadable: {
    title: 'Most nem frissül',
    sub: 'Néhány mentett edzésadatodat nem sikerült beolvasni. Zárd be a Plan Says Runt, és nyisd meg újra, vagy indíts új tervet.',
  },
  noWatch: {
    title: 'Nincs csatlakoztatott óra',
    sub: 'Az intervals.icu „Settings”, „Connections” oldalán a Garminnál, a COROS-nál vagy a Suuntónál jelöld be az „Upload planned workouts” lehetőséget, és engedélyezd a hozzáférést.',
  },
  uploadOff: {
    title: 'A feltöltés ki van kapcsolva',
    sub: 'Az intervals.icu „Settings”, „Connections” oldalán jelöld be az órádnál az „Upload planned workouts” lehetőséget.',
  },
  refused: (runs) => ({
    title: `${runs} futás nem jutott el az órádra`,
    sub: 'A Garmin, a COROS vagy a Suunto nem fogadta el. A többi futás naprakész.',
  }),
  unsent: (runs) => ({
    title: `${runs} futást nem sikerült elküldeni`,
    sub: `A többi futás naprakész. ${AGAIN}`,
  }),
  noThreshold: {
    title: 'Nincs küszöbtempó',
    sub: 'Ha az intervals.icu oldalon nincs megadva a futáshoz, az órád lehet, hogy nem mutatja a tempókat. Az ottani beállításokban megadhatod.',
  },
  openSettings: 'Az intervals.icu beállításai',
  connectAgain: 'Csatlakozás újra',
  disconnect: {
    action: 'Kapcsolat bontása',
    title: 'Bontod a kapcsolatot az intervals.icu oldallal?',
    note: 'A Plan Says Run törli a következő futásaidat az intervals.icu oldalról, így a Garminból, a COROS-ból vagy a Suuntóból is. A többi edzéshez nem nyúl.',
    ended:
      'A hozzáférés megszűnt, ezért a Plan Says Run nem tudja törölni a következő futásaidat az intervals.icu oldalról. Ha szeretnéd, hogy törölje őket, előbb csatlakozz újra. Ha most bontod a kapcsolatot, ott te is törölheted őket.',
    anyway: 'Kapcsolat bontása így is',
  },
  removal: {
    pending: 'A futásaid törlése az intervals.icu oldalról…',
    left: 'A következő 14 nap futásai még ott lehetnek az intervals.icu oldalon. Ott törölheted őket.',
    notKept:
      'Nem sikerült menteni a választásodat. Lehet, hogy az intervals.icu újra csatlakozik, amikor megnyitod a Plan Says Runt. Ha így lesz, bontsd újra a kapcsolatot.',
    failed: `Nem sikerült törölni a futásaidat az intervals.icu oldalról. ${AGAIN}`,
  },
  stopped: 'A futásaid nem jutnak el az órádra. Koppints ide, és megtudod, miért.',
};
