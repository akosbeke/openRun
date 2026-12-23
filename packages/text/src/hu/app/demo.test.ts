import { textFor } from '../../text.js';

it('words the demo note, its group in Settings and their sheets', () => {
  expect(textFor('hu').demo).toEqual({
    note: {
      title: 'Ez egy demó',
      text: 'Egy kitalált futó példáját látod. Amit módosítasz, az ebben a böngészőben marad, és elvész, ha törlöd a böngésző adatait.',
      hide: 'Elrejtés',
    },
    group: {
      label: 'Demó',
      own: 'A terved csak ebben a böngészőben van meg. Ha meg akarod őrizni, exportáld a Saját adatok oldalon.',
      noPlan:
        'Amit megadsz, az ebben a böngészőben marad, és elvész, ha törlöd a böngésző adatait.',
      needsPhone:
        'Az Apple Watchról és az Egészségből csak az iPhone-alkalmazás tud futást átvenni.',
    },
    start: {
      action: 'Saját tervvel kezdem',
      title: 'Saját tervvel kezded?',
      body: 'Ezzel törlöd a kitalált futót és mindazt, amit nála módosítottál.',
      confirm: 'Saját tervet kezdek',
    },
    reset: {
      action: 'A példa újrakezdése',
      title: 'Újrakezded a példát?',
      body: {
        example: 'A kitalált futó elölről indul. A módosításaid törlődnek.',
        own: 'A terved és minden, amit megadtál, törlődik, és visszatér a kitalált futó. Ezt nem lehet visszavonni.',
        noPlan: 'Minden, amit megadtál, törlődik, és visszatér a kitalált futó.',
      },
      confirm: 'Újrakezdés',
    },
    failed: 'A böngésző adatait nem sikerült törölni. Semmi sem törlődött. Próbáld újra.',
  });
});
