import { textFor } from '../../text.js';

const { watch } = textFor('hu');

const UNREACHABLE = 'Nem sikerült elérni az Apple Watchot. Ellenőrizd, hogy párosítva van-e.';
const NOT_SENT =
  'Nem sikerült elküldeni az órádra. Az openRun a következő megnyitáskor újra megpróbálja.';

it('says how a run stands with the Watch', () => {
  expect(watch.run).toEqual({
    off: 'Az Apple Watch-szinkronizálás ki van kapcsolva.',
    onWatch: 'Az Apple Watchodon van',
    weekBefore: 'A futás előtti héten küldjük az órádra',
    notSent: 'Nyisd meg az openRunt, hogy elküldje az órádra.',
    notAuthorized: 'Engedélyezd az openRunt a Watch appban: Appok › Edzés › Összekapcsolt appok.',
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
      'Az openRun nem adhat edzéseket az órádhoz. Engedélyezd a Watch appban: Appok › Edzés › Összekapcsolt appok.',
    noWatch: 'Nincs Apple Watch párosítva ezzel az iPhone-nal.',
    unsupported: UNREACHABLE,
  });
  expect(watch.clearFailed).toBe(
    'Nem sikerült törölni az edzéseket az órádról. Az openRun újra megpróbálja.',
  );
});

it('says what each permission is for', () => {
  expect(watch.permission).toEqual({
    workoutsAndRuns: {
      title: 'Futások az Apple Watchodon',
      body: [
        'Az openRun az Apple Watchodra küldi a következő hét futásait, az ismétlésekhez tempójelzéssel, és visszaolvassa a befejezett futásaidat, hogy naplózza őket.',
      ],
    },
    watchDenied: {
      title: 'Futások az Apple Watchodon',
      body: [
        'Az openRun visszaolvassa a befejezett futásaidat, hogy naplózza őket a tervedben.',
        'Az edzések az órádon kikapcsolva maradnak. Engedélyezd őket a Watch appban: Appok › Edzés › Összekapcsolt appok.',
      ],
    },
    noWatch: {
      title: 'A befejezett futásaid',
      body: [
        'Az openRun az Egészség appból olvassa be a befejezett futásaidat, bármelyik app mentette is oda őket. Utána mindegyiket összekapcsolhatod a terveddel.',
      ],
    },
  });
});
