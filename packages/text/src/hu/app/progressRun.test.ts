import { textFor } from '../../text.js';

const { run } = textFor('hu').progress;

it('has the labels of the page', () => {
  expect(run).toMatchObject({
    location: { outdoor: 'Szabadban', indoor: 'Beltéren' },
    figure: {
      distance: 'Táv',
      time: 'Idő',
      averagePace: 'Átlagtempó',
      averageHr: 'Átlagpulzus',
      effort: 'Intenzitás',
      climb: 'Szintemelkedés',
      descent: 'Szintcsökkenés',
    },
    planned: 'Tervezett',
    trackUnreadable: 'A futás részletes adatait nem sikerült beolvasni.',
    source: 'Forrás',
    missing: 'Ez a futás már nincs meg.',
    reps: {
      heading: 'Terv és valóság',
      column: { rep: 'Ismétlés', pace: 'Tempó', target: 'Cél', result: 'Eredmény' },
      verdict: { inBand: 'rendben', fast: 'gyors', slow: 'lassú' },
    },
    splits: {
      heading: 'Részidők',
      unit: { km: 'Km', mi: 'Mérföld' },
      pace: 'Tempó',
      hr: 'Pulzus',
    },
    bestEfforts: {
      heading: 'Legjobb idők',
      record: 'Egyéni csúcs',
      indoorNote: 'A távot az órád becsülte, ezért ezek nem számítanak rekordnak.',
    },
    heartRate: { heading: 'Pulzus', average: 'Átlag', max: 'Max.' },
    zones: {
      heading: 'Pulzuszónák',
      edit: 'Zónák módosítása',
      setUp: 'Maximális pulzus megadása',
    },
    link: 'Összekapcsolás tervezett futással',
  });
});

it('names a rep under its column', () => {
  expect([1, 5, 12].map(run.reps.name)).toEqual(['1.', '5.', '12.']);
});

it('gives the target of a rep in the unit, faster first', () => {
  const band = { minKph: 12, maxKph: 15 };
  expect(run.reps.target(band, 'km')).toBe('4:00–5:00');
  expect(run.reps.target(band, 'mi')).toBe('6:26–8:03');
});

it('rates the effort out of ten', () => {
  expect(run.effort(7)).toEqual([
    { text: '7', num: true },
    { text: '/10', num: false },
  ]);
});

it('names a split and its change', () => {
  expect(run.splits.name({ index: 3, distanceM: 1000 }, 'km')).toBe('3');
  expect(run.splits.name({ index: 3, distanceM: 420 }, 'km')).toBe('0,42');
  expect(run.splits.name({ index: 3, distanceM: 1000 }, 'mi')).toBe('0,62');
  expect(run.splits.change(undefined, 'km')).toBe('');
  expect(run.splits.change(12, 'km')).toBe('−0:12');
  expect(run.splits.change(-65, 'km')).toBe('+1:05');
});

it('describes the heart rate chart', () => {
  expect(run.heartRate.chart('distance', 152, 171)).toBe(
    'Pulzus a táv függvényében, átlag 152 bpm, maximum 171 bpm',
  );
  expect(run.heartRate.chart('time', 140, 165)).toBe(
    'Pulzus az idő függvényében, átlag 140 bpm, maximum 165 bpm',
  );
});

it('names a zone and its share', () => {
  expect([1, 2, 5].map(run.zones.name)).toEqual(['1. zóna', '2. zóna', '5. zóna']);
  expect(run.zones.short(3)).toBe('Z3');
  expect([0, 45].map(run.zones.share)).toEqual(['0%', '45%']);
});

it('says what unlinking does', () => {
  expect(run.unlink.from('tempo-split')).toBe(
    'Összekapcsolás megszüntetése: Megszakított tempófutás',
  );
  expect(run.unlink.title).toBe('Megszünteted az összekapcsolást?');
  expect(run.unlink.confirm).toBe('Megszüntetés');
  expect(run.unlink.body('easy', true)).toBe(
    'Könnyű futás: az edzés teljesítve marad a saját bejegyzéseddel. A futás megmarad a naplóban.',
  );
  expect(run.unlink.body('easy', false)).toBe(
    'Könnyű futás: az edzés újra teljesítésre vár. A futás megmarad a naplóban.',
  );
});

it('says what deleting a run does, linked or not', () => {
  expect(run.delete.open).toBe('Futás törlése');
  expect(run.delete.title).toBe('Törlöd ezt a futást?');
  expect(run.delete.confirm).toBe('Törlés');
  expect(run.delete.body(true)).toBe(
    'A részletes adatai és a pulzusadatai is törlődnek. Az edzés teljesítve marad.',
  );
  expect(run.delete.body(false)).toBe('A részletes adatai és a pulzusadatai is törlődnek.');
});
