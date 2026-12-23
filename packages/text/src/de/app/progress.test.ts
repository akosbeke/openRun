import type { VolumePeriod } from '@plansays/engine';
import { textFor } from '../../text.js';

const { progress } = textFor('de');

it('says that saved runs could not be read', () => {
  expect(progress.unreadable).toBe(
    'Deine gespeicherten Läufe ließen sich nicht lesen, deshalb werden neue Läufe nicht gespeichert.',
  );
  expect([1, 2, 5, 10].map(progress.dropped)).toEqual([
    '1 gespeicherter Lauf ließ sich nicht lesen.',
    '2 gespeicherte Läufe ließen sich nicht lesen.',
    '5 gespeicherte Läufe ließen sich nicht lesen.',
    '10 gespeicherte Läufe ließen sich nicht lesen.',
  ]);
});

it('adds up a month', () => {
  expect(progress.monthTotal(52_500, '2026-12-15', 'km')).toBe('52,5 km im Dezember');
  expect(progress.monthTotal(52_500, '2026-05-01', 'mi')).toBe('32,6 mi im Mai');
});

it('says since when all time counts', () => {
  expect(progress.since('2024-05-01', true)).toBe(
    'Hier zählt jeder Lauf in Apple Health seit dem 1. Mai 2024.',
  );
  expect(progress.since('2024-08-20', false)).toBe('Hier zählt jeder Lauf seit dem 20. Aug. 2024.');
});

it('has the labels of Activity', () => {
  const { allTime, figure, noRuns, recent, seeAll } = progress;
  expect({ allTime, figure, noRuns, recent, seeAll }).toEqual({
    allTime: 'Gesamt',
    figure: { runs: 'Läufe', distance: 'Distanz', time: 'Zeit' },
    noRuns: 'Noch keine Läufe.',
    recent: 'Zuletzt',
    seeAll: 'Alle Aktivitäten ansehen',
  });
});

describe('volume', () => {
  const span = { start: '2026-12-07', end: '2026-12-13' };
  const { title, bar, label } = progress.volume;

  it('has its labels', () => {
    expect(progress.volume).toMatchObject({
      heading: 'Umfang',
      period: 'Zeitraum',
      periodOption: { week: 'Woche', month: 'Monat', year: 'Jahr', all: 'Gesamt' },
      previous: 'Vorheriger Zeitraum',
      next: 'Nächster Zeitraum',
    });
  });

  it.each<[VolumePeriod, string]>([
    ['week', '7.–13. Dez.'],
    ['month', 'Dezember 2026'],
    ['year', '2026'],
    ['all', 'Gesamt'],
  ])('a %s is titled %s', (period, said) => {
    expect(title(period, span)).toBe(said);
  });

  it.each<[VolumePeriod, boolean, string]>([
    ['week', false, 'Mo'],
    ['month', false, '7. Dez.'],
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
    ['week', 'km', 'Kilometer pro Tag, 7.–13. Dez.: 13 am Montag, 8,3 am Donnerstag'],
    ['week', 'mi', 'Meilen pro Tag, 7.–13. Dez.: 8,1 am Montag, 5,2 am Donnerstag'],
    [
      'month',
      'km',
      'Kilometer pro Woche, Dezember 2026: 13 in der Woche ab 7. Dez., 8,3 in der Woche ab 10. Dez.',
    ],
    [
      'month',
      'mi',
      'Meilen pro Woche, Dezember 2026: 8,1 in der Woche ab 7. Dez., 5,2 in der Woche ab 10. Dez.',
    ],
    ['year', 'km', 'Kilometer pro Monat, 2026: 13 im Dezember, 8,3 im Dezember'],
    ['year', 'mi', 'Meilen pro Monat, 2026: 8,1 im Dezember, 5,2 im Dezember'],
    ['all', 'km', 'Kilometer pro Jahr, insgesamt: 13 im Jahr 2026, 8,3 im Jahr 2026'],
    ['all', 'mi', 'Meilen pro Jahr, insgesamt: 8,1 im Jahr 2026, 5,2 im Jahr 2026'],
  ])('a chart of a %s in %s', (period, unit, said) => {
    expect(label(period, span, buckets, unit)).toBe(said);
  });

  it('a chart without runs', () => {
    expect(label('week', span, [], 'km')).toBe('Kilometer pro Tag, 7.–13. Dez.: keine Läufe');
    expect(label('all', span, [], 'mi')).toBe('Meilen pro Jahr, insgesamt: keine Läufe');
  });
});

describe('records', () => {
  it.each([
    [1000, '1 km'],
    [1609.344, '1 Meile'],
    [5000, '5 km'],
    [10_000, '10 km'],
    [21_097.5, 'Halbmarathon'],
    [42_195, 'Marathon'],
  ])('%s m is %s', (metres, name) => {
    expect(progress.records.distance(metres)).toBe(name);
  });

  it('say what counts', () => {
    expect(progress.records).toMatchObject({
      note: 'Deine schnellste Zeit über jede Distanz, auch als Teil eines längeren Laufs draußen, aus Plan Says Run oder einer anderen App.',
      treadmillNote:
        'Läufe auf dem Laufband zählen nicht: Dort wird die Distanz am Handgelenk geschätzt.',
      pending: 'Die Rekorde erscheinen, sobald alle Läufe gelesen sind.',
      noDistance: 'Noch kein Lauf, der so lang war.',
      longest: 'Längster Lauf',
    });
  });

  it('have the year of an earlier year only', () => {
    expect(progress.records.date('2026-11-14', '2026-12-15')).toBe('14. Nov.');
    expect(progress.records.date('2024-11-14', '2026-12-15')).toBe('14. Nov. 2024');
  });
});
