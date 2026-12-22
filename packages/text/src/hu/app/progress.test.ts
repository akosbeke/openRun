import type { VolumePeriod } from '@openrun/engine';
import { textFor } from '../../text.js';

const { progress } = textFor('hu');

it('says that saved runs could not be read', () => {
  expect(progress.unreadable).toBe(
    'A mentett futásaidat nem sikerült beolvasni, ezért az új futásokat sem mentjük.',
  );
  expect([0, 1, 2, 5].map(progress.dropped)).toEqual([
    '0 mentett futást nem sikerült beolvasni.',
    '1 mentett futást nem sikerült beolvasni.',
    '2 mentett futást nem sikerült beolvasni.',
    '5 mentett futást nem sikerült beolvasni.',
  ]);
});

it.each([
  ['2026-01-01', '52,5 km januárban'],
  ['2026-02-01', '52,5 km februárban'],
  ['2026-03-01', '52,5 km márciusban'],
  ['2026-04-01', '52,5 km áprilisban'],
  ['2026-05-01', '52,5 km májusban'],
  ['2026-06-01', '52,5 km júniusban'],
  ['2026-07-01', '52,5 km júliusban'],
  ['2026-08-01', '52,5 km augusztusban'],
  ['2026-09-01', '52,5 km szeptemberben'],
  ['2026-10-01', '52,5 km októberben'],
  ['2026-11-01', '52,5 km novemberben'],
  ['2026-12-15', '52,5 km decemberben'],
])('adds up the month of %s', (date, said) => {
  expect(progress.monthTotal(52_500, date, 'km')).toBe(said);
});

it('adds up a month in miles', () => {
  expect(progress.monthTotal(52_500, '2026-05-01', 'mi')).toBe('32,6 mi májusban');
});

it('says since when all time counts', () => {
  expect(progress.since('2024-05-01', true)).toBe(
    'Az Egészség app összes futása beleszámít 2024. máj. 1-jétől.',
  );
  expect(progress.since('2024-08-20', false)).toBe(
    'Az összes futásod beleszámít 2024. aug. 20-ától.',
  );
});

it('has the labels of Activity', () => {
  const { allTime, figure, noRuns, recent, seeAll } = progress;
  expect({ allTime, figure, noRuns, recent, seeAll }).toEqual({
    allTime: 'Összesen',
    figure: { runs: 'Futások', distance: 'Táv', time: 'Idő' },
    noRuns: 'Még nincs futásod.',
    recent: 'Legutóbbiak',
    seeAll: 'Összes tevékenység',
  });
});

describe('volume', () => {
  const span = { start: '2026-12-07', end: '2026-12-13' };
  const { title, bar, label } = progress.volume;

  it('has its labels', () => {
    expect(progress.volume).toMatchObject({
      heading: 'Lefutott táv',
      period: 'Időszak',
      periodOption: { week: 'Hét', month: 'Hónap', year: 'Év', all: 'Mind' },
      previous: 'Előző időszak',
      next: 'Következő időszak',
    });
  });

  it.each<[VolumePeriod, string]>([
    ['week', 'dec. 7–13.'],
    ['month', '2026. december'],
    ['year', '2026'],
    ['all', 'Összesen'],
  ])('a %s is titled %s', (period, said) => {
    expect(title(period, span)).toBe(said);
  });

  it.each<[VolumePeriod, boolean, string]>([
    ['week', false, 'h'],
    ['month', false, 'dec. 7.'],
    ['year', true, 'D'],
    ['all', false, '2026'],
    ['all', true, '26'],
  ])('a bar of a %s, short year %s: %s', (period, shortYear, said) => {
    expect(bar(period, '2026-12-07', shortYear)).toBe(said);
  });

  const buckets = [
    { start: '2026-12-07', distanceM: 13_000 },
    { start: '2026-12-10', distanceM: 8300 },
  ];
  it.each<[VolumePeriod, 'km' | 'mi', string]>([
    ['week', 'km', 'Kilométer naponta, dec. 7–13.: hétfő 13, csütörtök 8,3'],
    ['week', 'mi', 'Mérföld naponta, dec. 7–13.: hétfő 8,1, csütörtök 5,2'],
    [
      'month',
      'km',
      'Kilométer hetente, 2026. december: dec. 7-én kezdődő hét 13, dec. 10-én kezdődő hét 8,3',
    ],
    [
      'month',
      'mi',
      'Mérföld hetente, 2026. december: dec. 7-én kezdődő hét 8,1, dec. 10-én kezdődő hét 5,2',
    ],
    ['year', 'km', 'Kilométer havonta, 2026: december 13, december 8,3'],
    ['year', 'mi', 'Mérföld havonta, 2026: december 8,1, december 5,2'],
    ['all', 'km', 'Kilométer évente, összesen: 2026 13, 2026 8,3'],
    ['all', 'mi', 'Mérföld évente, összesen: 2026 8,1, 2026 5,2'],
  ])('a chart of a %s in %s', (period, unit, said) => {
    expect(label(period, span, buckets, unit)).toBe(said);
  });

  it('a chart without runs', () => {
    expect(label('week', span, [], 'km')).toBe('Kilométer naponta, dec. 7–13.: nincs futás');
    expect(label('all', span, [], 'mi')).toBe('Mérföld évente, összesen: nincs futás');
  });
});

describe('records', () => {
  it.each([
    [1000, '1 km'],
    [1609.344, '1 mérföld'],
    [5000, '5 km'],
    [10_000, '10 km'],
    [21_097.5, 'Félmaraton'],
    [42_195, 'Maraton'],
  ])('%s m is %s', (metres, name) => {
    expect(progress.records.distance(metres)).toBe(name);
  });

  it('have no other distance', () => {
    expect(() => progress.records.distance(3000)).toThrow('Not a record distance: 3000');
  });

  it('say what counts', () => {
    expect(progress.records).toMatchObject({
      note: 'A leggyorsabb időd az egyes távokon, bármelyik szabadtéri futásodon belül, akár az openRun, akár más app rögzítette.',
      treadmillNote:
        'A futópados futások nem számítanak: ott a csuklód mozgásából becsüli a távot az óra.',
      pending: 'A rekordok akkor jelennek meg, ha már minden futást beolvastunk.',
      noDistance: 'Ilyen hosszú futásod még nincs.',
      longest: 'Leghosszabb futás',
    });
  });

  it('have the year of an earlier year only', () => {
    expect(progress.records.date('2026-11-14', '2026-12-15')).toBe('nov. 14.');
    expect(progress.records.date('2024-11-14', '2026-12-15')).toBe('2024. nov. 14.');
  });
});
