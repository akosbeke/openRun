import { textFor } from '../../text.js';

const { welcome } = textFor('hu');

it('explains how Plan Says Run works', () => {
  expect(welcome.how).toMatchObject({
    eyebrow: 'Üdvözlünk',
    title: 'Így működik a Plan Says Run',
    part: {
      plan: {
        title: 'A terved',
        text: 'Válassz célt, és a Plan Says Run összeállítja a heteket. Még nincs terved? A futásaidat akkor is látod.',
      },
      watch: {
        title: 'Az Apple Watchodon',
        text: 'Minden futás ott vár az Edzés appban a tempóival együtt. Neked csak el kell indítanod.',
      },
      health: {
        title: 'Vissza az Egészség appból',
        text: 'A befejezett futásaid az Egészség appból érkeznek vissza, és a terved ahhoz igazodik, hogyan sikerültek.',
      },
    },
    healthWithoutWatch:
      'A más appokkal rögzített futásaid az Egészség appból érkeznek, és összekapcsolhatod őket a terveddel.',
    privacy:
      'A futásaid ezen a telefonon vagy a saját szervereden maradnak. Máshová csak akkor kerülnek, ha te bekapcsolod.',
  });
});

it('explains the parts with and without a Watch', () => {
  const { how } = welcome;
  expect([how.why(true), how.why(false)]).toEqual([
    'Három részből áll. Itt látod, melyikhez mire van szükség az iPhone-odon.',
    'Két részből áll. Itt látod, melyikhez mire van szükség az iPhone-odon.',
  ]);
  expect([how.asksNext(true), how.asksNext(false)]).toEqual([
    'Az iOS most engedélyt kér: először az Apple Watchhoz, aztán az Egészséghez.',
    'Az iOS most engedélyt kér az Egészséghez.',
  ]);
});

it('says what is missing without access, the first words in bold', () => {
  const { without } = welcome;
  expect(without.title).toBe('Folytatod hozzáférés nélkül?');
  expect(without.allow).toBe('Hozzáférés engedélyezése');
  expect(without.watch).toEqual([
    { mark: 'strong', text: 'Az órához való hozzáférés nélkül' },
    ' az edzéseid nem jutnak el az Apple Watchodra.',
  ]);
  expect(without.health).toEqual([
    { mark: 'strong', text: 'Az Egészség nélkül' },
    ' a befejezett futásaid nem érkeznek vissza, ezért a terved nem tud magától igazodni. A futásokat kézzel kell naplóznod.',
  ]);
  expect([without.later(true), without.later(false)]).toEqual([
    'Így is létrehozhatsz tervet, és később mindkettőt engedélyezheted a Beállításokban.',
    'Így is létrehozhatsz tervet, és később ezt is engedélyezheted a Beállításokban.',
  ]);
});

it('asks where the training is kept', () => {
  expect(welcome.where).toEqual({
    eyebrow: 'Az edzésadataid',
    title: 'Hol tároljuk az edzésadataidat?',
    why: 'Később módosíthatod a Beállításokban.',
    label: 'Az edzésadataid helye',
    option: {
      phone: {
        label: 'Csak ezen a telefonon',
        detail: 'Tiszta lappal indulsz. Az edzésadataidat ez az iPhone tárolja.',
      },
      server: {
        label: 'A saját Plan Says Run-szerveremen',
        detail: 'Csatlakozz a szerveredhez, hogy az edzésadataid szinkronban maradjanak.',
      },
      file: {
        label: 'Visszaállítás fájlból',
        detail: 'Állítsd vissza egy másik telefon Plan Says Run-exportját.',
      },
    },
    pickFile: 'Válaszd ki a visszaállítandó fájlt',
  });
});
