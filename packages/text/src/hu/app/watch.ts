import type { WatchErrorCode } from '../../codes.js';
import type { Text } from '../../text.js';

const UNREACHABLE = 'Nem sikerült elérni az Apple Watchot. Ellenőrizd, hogy párosítva van-e.';
const NOT_SENT =
  'Nem sikerült elküldeni az órádra. A Plan Says Run a következő megnyitáskor újra megpróbálja.';

// The way the Watch app names it
const WORKOUT_ACCESS = 'Appok › Edzés › Összekapcsolt appok';

const RUNS_ON_WATCH = 'Futások az Apple Watchodon';

const ERRORS: Record<WatchErrorCode, string> = {
  notAuthorized: `Engedélyezd a Plan Says Runt a Watch appban: ${WORKOUT_ACCESS}.`,
  unsupported: UNREACHABLE,
  invalidWorkout: NOT_SENT,
  failed: NOT_SENT,
};

// Workouts on the Apple Watch: iPhone only
export const WATCH: Text['watch'] = {
  run: {
    ...ERRORS,
    off: 'Az Apple Watch-szinkronizálás ki van kapcsolva.',
    sent: 'Elküldve az Apple Watchodra',
    weekBefore: 'A futás előtti 7 napban küldjük az órádra',
    notSent: 'Nyisd meg a Plan Says Runt, hogy elküldje az órádra.',
  },
  turnOn: 'Bekapcsolás',
  title: 'Edzések az Apple Watchon',
  refused: {
    notAuthorized: `A Plan Says Run nem adhat edzéseket az órádhoz. Engedélyezd a Watch appban: ${WORKOUT_ACCESS}.`,
    noWatch: 'Nincs Apple Watch párosítva ezzel az iPhone-nal.',
    unsupported: UNREACHABLE,
  },
  clearFailed: 'Nem sikerült törölni az edzéseket az órádról. A Plan Says Run újra megpróbálja.',
  permission: {
    workoutsAndRuns: {
      title: RUNS_ON_WATCH,
      body: [
        'A Plan Says Run az Apple Watchodra küldi a következő 7 nap futásait, az ismétlésekhez tempójelzéssel, és beolvassa a befejezett futásaidat, hogy naplózza őket.',
      ],
    },
    watchDenied: {
      title: RUNS_ON_WATCH,
      body: [
        'A Plan Says Run beolvassa a befejezett futásaidat, hogy naplózza őket a tervedben.',
        `Az edzések az órádon kikapcsolva maradnak. Engedélyezd őket a Watch appban: ${WORKOUT_ACCESS}.`,
      ],
    },
    noWatch: {
      title: 'A befejezett futásaid',
      body: [
        'A Plan Says Run az Egészség appból olvassa be a befejezett futásaidat, bármelyik app mentette is oda őket. Utána mindegyiket összekapcsolhatod a terveddel.',
      ],
    },
  },
};
