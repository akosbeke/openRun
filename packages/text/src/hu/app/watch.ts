import type { WatchErrorCode } from '../../codes.js';
import type { Text } from '../../text.js';

const UNREACHABLE = 'Nem sikerült elérni az Apple Watchot. Ellenőrizd, hogy párosítva van-e.';
const NOT_SENT =
  'Nem sikerült elküldeni az órádra. Az openRun a következő megnyitáskor újra megpróbálja.';

// The way the Watch app names it
const WORKOUT_ACCESS = 'Appok › Edzés › Összekapcsolt appok';

const RUNS_ON_WATCH = 'Futások az Apple Watchodon';

const ERRORS: Record<WatchErrorCode, string> = {
  notAuthorized: `Engedélyezd az openRunt a Watch appban: ${WORKOUT_ACCESS}.`,
  unsupported: UNREACHABLE,
  invalidWorkout: NOT_SENT,
  failed: NOT_SENT,
};

// Workouts on the Apple Watch: iPhone only
export const WATCH: Text['watch'] = {
  run: {
    ...ERRORS,
    off: 'Az Apple Watch-szinkronizálás ki van kapcsolva.',
    onWatch: 'Az Apple Watchodon van',
    weekBefore: 'A futás előtti héten küldjük az órádra',
    notSent: 'Nyisd meg az openRunt, hogy elküldje az órádra.',
  },
  turnOn: 'Bekapcsolás',
  title: 'Edzések az Apple Watchon',
  refused: {
    notAuthorized: `Az openRun nem adhat edzéseket az órádhoz. Engedélyezd a Watch appban: ${WORKOUT_ACCESS}.`,
    noWatch: 'Nincs Apple Watch párosítva ezzel az iPhone-nal.',
    unsupported: UNREACHABLE,
  },
  clearFailed: 'Nem sikerült törölni az edzéseket az órádról. Az openRun újra megpróbálja.',
  permission: {
    workoutsAndRuns: {
      title: RUNS_ON_WATCH,
      body: [
        'Az openRun az Apple Watchodra küldi a következő hét futásait, az ismétlésekhez tempójelzéssel, és visszaolvassa a befejezett futásaidat, hogy naplózza őket.',
      ],
    },
    watchDenied: {
      title: RUNS_ON_WATCH,
      body: [
        'Az openRun visszaolvassa a befejezett futásaidat, hogy naplózza őket a tervedben.',
        `Az edzések az órádon kikapcsolva maradnak. Engedélyezd őket a Watch appban: ${WORKOUT_ACCESS}.`,
      ],
    },
    noWatch: {
      title: 'A befejezett futásaid',
      body: [
        'Az openRun az Egészség appból olvassa be a befejezett futásaidat, bármelyik app mentette is oda őket. Utána mindegyiket összekapcsolhatod a terveddel.',
      ],
    },
  },
};
