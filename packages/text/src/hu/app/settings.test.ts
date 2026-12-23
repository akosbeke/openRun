import { textFor } from '../../text.js';

const { settings } = textFor('hu');

it('names the groups and rows', () => {
  expect(settings).toMatchObject({
    group: {
      you: 'Rólad',
      watchAndHealth: 'Apple Watch és Egészség',
      appearance: 'Megjelenés',
      about: 'Névjegy',
    },
    unit: { label: 'Mértékegység', option: { km: 'km', mi: 'mérföld' } },
    planStillIn: {
      km: 'A terved még kilométerben van',
      mi: 'A terved még mérföldben van',
    },
    changePlanUnit: 'Módosítás',
    zonesRow: {
      title: 'Pulzuszónák',
      from: { set: 'Te adtad meg', age: 'Az életkorod alapján' },
      notSet: 'Nincs megadva',
    },
    noServer: 'Nincs csatlakoztatva',
    theme: { label: 'Téma', option: { system: 'Auto', light: 'Világos', dark: 'Sötét' } },
    language: {
      label: 'Nyelv',
      sameAs: { iPhone: 'Mint a telefonon', browser: 'Mint a böngészőben' },
    },
    source: { title: 'Forráskód és licenc', licence: 'MPL-2.0' },
  });
  expect(settings.zonesRow.max(198)).toBe('Max. 198');
  expect(settings.footer('0.1.0')).toBe(
    'Plan Says Run 0.1.0 · nyílt forráskódú · nyomkövetés nélkül',
  );
});

describe('heart rate zones', () => {
  const { zones } = settings;

  it('has the texts of the page', () => {
    expect(zones).toMatchObject({
      title: 'Pulzuszónák',
      unit: 'bpm',
      setByYou: 'Te adtad meg.',
      saveFailed: 'Nem sikerült menteni ezen az eszközön.',
      notSaved: 'Ezt a beállítást nem lehet menteni.',
      intro:
        'A zónákat a maximális pulzusodból számoljuk. Add meg a születési dátumodat, és a Plan Says Run megbecsüli, vagy írd be a maximális pulzusodat, ha tudod.',
      birthDate: 'Születési dátum',
      or: 'vagy',
      use: 'A Plan Says Run ez alapján osztja zónákra a futásaidat, és méri a tevékenységeid terhelését. Ez az adat ezen az eszközön marad, vagy a saját szervereden, ha csatlakozol egyhez.',
      maxHr: {
        label: 'Maximális pulzus',
        lower: 'Maximális pulzus csökkentése',
        raise: 'Maximális pulzus növelése',
        clear: 'Maximális pulzus törlése',
        backToAge: 'Vissza az életkor szerinti értékhez',
      },
      restHr: {
        label: 'Nyugalmi pulzus',
        lower: 'Nyugalmi pulzus csökkentése',
        raise: 'Nyugalmi pulzus növelése',
        backToDefault: 'Vissza az alapértékhez',
      },
      table: 'Zónák',
      column: { zone: 'Zóna', range: 'Tartomány', upTo: 'Felső határ' },
      limitsNote:
        'A zónák a maximális pulzusodhoz igazodnak. A határokat átírhatod a sajátjaidra, de ha módosítod a maximális pulzust, visszaállnak.',
    });
  });

  it('says where the max heart rate comes from', () => {
    expect(zones.maxHr.fromAge(36, false)).toBe('Az életkorod alapján (36 év).');
    expect(zones.maxHr.fromAge(36, true)).toBe(
      'Az életkorod alapján (36 év). A születési dátumod az Egészség appból származik.',
    );
  });

  it('says which resting heart rate is used when none is set', () => {
    expect(zones.restHr.notSet(60)).toBe('Nincs megadva, az alapérték 60.');
  });

  it('names a zone and the field for its limit', () => {
    expect([1, 2, 5].map(zones.name)).toEqual(['1. zóna', '2. zóna', '5. zóna']);
    expect([1, 2, 5].map(zones.limit)).toEqual([
      'Az 1. zóna felső határa',
      'A 2. zóna felső határa',
      'Az 5. zóna felső határa',
    ]);
  });

  it('gives each of the five zones its range', () => {
    expect(zones.ranges([120, 149, 163, 178])).toEqual([
      '120-ig',
      '121–149',
      '150–163',
      '164–178',
      '179-től',
    ]);
    expect(zones.ranges([119, 139, 159, 179])[4]).toBe('180-tól');
  });
});

it('says where the heart rate is kept in the web view of a server', () => {
  expect(settings.zones.useOnServer).toBe(
    'A Plan Says Run ez alapján osztja zónákra a futásaidat, és méri a tevékenységeid terhelését. Ez az adat a saját szervereden van.',
  );
});
