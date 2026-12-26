import { textFor } from '../../text.js';

const { garmin } = textFor('hu');

it('says before connecting what is sent, where, and that Suunto is experimental', () => {
  expect(garmin.offer).toBe(
    'A tervezett futásaid az intervals.icu ingyenes edzésoldalra kerülnek, az pedig továbbítja őket a Garminnak, a COROS-nak vagy a Suuntónak. Ha ott még nincs küszöbtempód a futáshoz, a Plan Says Run megadja a tervedben szereplőt. A Suunto támogatása kísérleti.',
  );
});

it('counts the runs sent and the ones that did not arrive', () => {
  expect([0, 1, 6].map(garmin.sent)).toEqual([
    'Nincs futás a következő 14 napban',
    '1 futás elküldve',
    '6 futás elküldve',
  ]);
  expect(garmin.refused(2).title).toBe('2 futás nem jutott el az órádra');
});

it('says what is wrong, and what may be left after disconnecting', () => {
  expect(garmin).toMatchObject({
    ended: {
      title: 'Megszűnt a hozzáférés',
      sub: 'A futásaid most nem frissülnek. Csatlakozz újra a folytatáshoz.',
    },
    noWatch: {
      title: 'Nincs csatlakoztatott óra',
      sub: 'Az intervals.icu „Settings”, „Connections” oldalán a Garminnál, a COROS-nál vagy a Suuntónál jelöld be az „Upload planned workouts” lehetőséget, és engedélyezd a hozzáférést.',
    },
    stopped: 'A futásaid nem jutnak el az órádra. Koppints ide, és megtudod, miért.',
    removal: {
      left: 'A következő 14 nap futásai még ott lehetnek az intervals.icu oldalon. Ott törölheted őket.',
      failed:
        'Nem sikerült törölni a futásaidat az intervals.icu oldalról. A Plan Says Run a következő megnyitáskor újra megpróbálja.',
    },
  });
});
