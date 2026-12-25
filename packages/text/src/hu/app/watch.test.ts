import { textFor } from '../../text.js';

const { watch } = textFor('hu');

const UNREACHABLE = 'Nem sikerült elérni az Apple Watchot. Ellenőrizd, hogy párosítva van-e.';
const NOT_SENT =
  'Nem sikerült elküldeni az órádra. A Plan Says Run a következő megnyitáskor újra megpróbálja.';

it('says how a run stands with the Watch', () => {
  expect(watch.run).toEqual({
    off: 'Az Apple Watch-szinkronizálás ki van kapcsolva.',
    sent: 'Elküldve az Apple Watchodra',
    weekBefore: 'A futás előtti 7 napban küldjük az órádra',
    notSent: 'Nyisd meg a Plan Says Runt, hogy elküldje az órádra.',
    notAuthorized:
      'Engedélyezd a Plan Says Runt a Watch appban: Appok › Edzés › Összekapcsolt appok.',
    unsupported: UNREACHABLE,
    invalidWorkout: NOT_SENT,
    failed: NOT_SENT,
  });
  expect(watch.turnOn).toBe('Bekapcsolás');
  expect(watch.title).toBe('Edzések az Apple Watchon');
});

it('says why workouts cannot go to the Watch', () => {
  expect(watch.refused).toEqual({
    notAuthorized:
      'A Plan Says Run nem adhat edzéseket az órádhoz. Engedélyezd a Watch appban: Appok › Edzés › Összekapcsolt appok.',
    noWatch: 'Nincs Apple Watch párosítva ezzel az iPhone-nal.',
    unsupported: UNREACHABLE,
  });
  expect(watch.clearFailed).toBe(
    'Nem sikerült törölni az edzéseket az órádról. A Plan Says Run újra megpróbálja.',
  );
});

it('says what each permission is for', () => {
  expect(watch.permission).toEqual({
    workoutsAndRuns: {
      title: 'Futások az Apple Watchodon',
      body: [
        'A Plan Says Run az Apple Watchodra küldi a következő 7 nap futásait, az ismétlésekhez tempójelzéssel, és beolvassa a befejezett futásaidat, hogy naplózza őket.',
      ],
    },
    watchDenied: {
      title: 'Futások az Apple Watchodon',
      body: [
        'A Plan Says Run beolvassa a befejezett futásaidat, hogy naplózza őket a tervedben.',
        'Az edzések az órádon kikapcsolva maradnak. Engedélyezd őket a Watch appban: Appok › Edzés › Összekapcsolt appok.',
      ],
    },
    noWatch: {
      title: 'A befejezett futásaid',
      body: [
        'A Plan Says Run az Egészség appból olvassa be a befejezett futásaidat, bármelyik app mentette is oda őket. Utána mindegyiket összekapcsolhatod a terveddel.',
      ],
    },
  });
});
