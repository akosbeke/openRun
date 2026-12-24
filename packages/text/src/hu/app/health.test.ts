import { textFor } from '../../text.js';

const { health } = textFor('hu');

it('explains the access to Health', () => {
  expect(health.title).toBe('Apple Egészség');
  expect(health.access).toEqual({
    asked: 'Már kértük',
    allow: 'Engedélyezés',
    finishedRuns:
      'A Plan Says Run az Egészség appból olvassa be a befejezett futásaidat, hogy naplózza őket a tervedben.',
    pastRuns: 'A korábbi futásaidat is beolvassa a naplóhoz.',
    whereToChange:
      'Az iOS nem árulja el az appoknak, hogy engedélyezted-e. Itt nézheted meg vagy módosíthatod: iOS Beállítások › Appok › Egészség › Adatelérés és eszközök › Plan Says Run.',
  });
});

it('asks for past runs, and says when there are none or they failed', () => {
  expect(health.history.ask).toEqual({
    title: 'Nézd meg a korábbi futásaidat',
    body: 'A Plan Says Run az Egészség app összes futását beolvassa, bármelyik app rögzítette őket, és bármilyen régiek is, hogy megmutassa az összesítéseidet és a rekordjaidat. Csak az edzéseket, a távot és a pulzust olvassa be, és ezek ezen a telefonon vagy a saját szervereden maradnak. Csak akkor kerül át a futásaid ideje és távja egy naptárba is, ha bekapcsolod a naptárat, vagy naptárlinket hozol létre a szervereden.',
    action: 'Futásaim beolvasása',
  });
  expect(health.history.noneFound).toBe(
    'Nem találtunk futást az Egészség appban. Ha nem engedélyezted, hogy a Plan Says Run beolvassa az edzéseket, itt kapcsolhatod be: iOS Beállítások › Appok › Egészség › Adatelérés és eszközök › Plan Says Run.',
  );
  expect(health.history.failed).toBe(
    'Néhány korábbi futást nem sikerült beolvasni. A Plan Says Run a következő megnyitáskor újra megpróbálja.',
  );
});

it('says how far reading past runs has got', () => {
  const { reading } = health.history;
  expect(reading.label).toBe('Futásaid beolvasása');
  expect(reading.status).toBe('Futásaid beolvasása az Egészség appból');
  expect(reading.count(118, 262)).toBe('118/262');
  expect(reading.note(undefined)).toBe(
    'A futások folyamatosan jelennek meg, közben használhatod a Plan Says Runt.',
  );
  expect(reading.note('2025-05-20')).toBe(
    'Most itt tart: 2025. május. A futások folyamatosan jelennek meg, közben használhatod a Plan Says Runt.',
  );
});

it('says what the last import missed, and when', () => {
  expect(health.importFailed('runs', 8, 5)).toBe(
    'A futásaidat nem sikerült importálni. Utolsó próbálkozás: 8:05.',
  );
  expect(health.importFailed('activities', 17, 30)).toBe(
    'A tevékenységeidet nem sikerült importálni. Utolsó próbálkozás: 17:30.',
  );
});

it('words each notification', () => {
  const { notification } = health;
  expect(notification.effort('easy')).toEqual({
    title: 'Milyen volt?',
    body: 'Könnyű futás: add meg az intenzitást.',
  });
  expect(notification.treadmill('long-fast-finish')).toEqual({
    title: 'Naplózd a futópados futásodat',
    body: 'Hosszú futás gyors befejezéssel: add meg, milyen sebességgel futottál.',
  });
  expect(notification.unlogged).toEqual({
    title: 'A futásodat nem sikerült naplózni',
    body: 'A Plan Says Run nem tudta beilleszteni a tervedbe. Naplózd kézzel.',
  });
  expect(notification.paces).toEqual({
    up: {
      title: 'Új tempójavaslat',
      body: 'A legutóbbi futásaid alapján gyorsabb tempókat javaslunk. Nézd meg.',
    },
    down: {
      title: 'Új tempójavaslat',
      body: 'A legutóbbi futásaid alapján lassabb tempókat javaslunk. Nézd meg.',
    },
  });
});

it('explains to iOS what Health is read for', () => {
  expect(health.purpose).toBe(
    'A Plan Says Run azért olvassa be a futásaidat és a többi edzésedet a pulzusoddal és az edzés intenzitásával együtt, hogy naplózza őket, és ellenőrizze a tempóidat, a születési dátumodat pedig azért, hogy megbecsülje a maximális pulzusodat.',
  );
});

it('says from when on runs may be missing', () => {
  const { title, body } = health.notification.missedRuns;
  expect([title, body('14:02', 'december 13., vasárnap')]).toEqual([
    'Nézd át a naplódat',
    'Lehet, hogy néhány futásod hiányzik a Plan Says Runból. Ellenőrizd a naplódat eddig az időpontig: december 13., vasárnap, 14:02.',
  ]);
});
