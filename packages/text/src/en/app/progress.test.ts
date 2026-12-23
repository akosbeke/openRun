import type { VolumePeriod } from '@plansays/engine';
import { textFor } from '../../text.js';

const { progress } = textFor('en');
const us = textFor('en', 'US').progress;
const german = textFor('en', 'DE').progress;

describe('saved runs that could not be read', () => {
  it.each([
    [0, "0 saved runs couldn't be read."],
    [1, "1 saved run couldn't be read."],
    [2, "2 saved runs couldn't be read."],
  ])('%s', (n, said) => {
    expect(progress.dropped(n)).toBe(said);
  });
});

it('adds up the month of a day', () => {
  expect(progress.monthTotal(52_500, '2026-12-15', 'km')).toBe('52.5 km in December');
  expect(progress.monthTotal(52_500, '2026-05-01', 'mi')).toBe('32.6 mi in May');
  expect(german.monthTotal(52_500, '2026-12-15', 'km')).toBe('52,5 km in December');
});

it('says since when all time counts', () => {
  expect(progress.since('2024-05-01', true)).toBe(
    'This counts every run in Apple Health since 1 May 2024.',
  );
  expect(us.since('2024-05-01', false)).toBe('This counts every run since May 1, 2024.');
});

describe('volume', () => {
  const span = { start: '2026-12-07', end: '2026-12-13' };
  const { title, bar, label } = progress.volume;

  it.each<[VolumePeriod, string]>([
    ['week', '7–13 Dec'],
    ['month', 'December 2026'],
    ['year', '2026'],
    ['all', 'All time'],
  ])('a %s is titled %s', (period, said) => {
    expect(title(period, span)).toBe(said);
  });

  it.each<[VolumePeriod, boolean, string]>([
    ['week', false, 'Mon'],
    ['month', false, '7 Dec'],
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
    ['week', 'km', 'Kilometres per day, 7–13 Dec: Monday 13, Thursday 8.3'],
    ['week', 'mi', 'Miles per day, 7–13 Dec: Monday 8.1, Thursday 5.2'],
    ['month', 'km', 'Kilometres per week, December 2026: week of 7 Dec 13, week of 10 Dec 8.3'],
    ['month', 'mi', 'Miles per week, December 2026: week of 7 Dec 8.1, week of 10 Dec 5.2'],
    ['year', 'km', 'Kilometres per month, 2026: December 13, December 8.3'],
    ['year', 'mi', 'Miles per month, 2026: December 8.1, December 5.2'],
    ['all', 'km', 'Kilometres per year, all time: 2026 13, 2026 8.3'],
    ['all', 'mi', 'Miles per year, all time: 2026 8.1, 2026 5.2'],
  ])('a chart of a %s in %s', (period, unit, said) => {
    expect(label(period, span, buckets, unit)).toBe(said);
  });

  it('a chart without runs', () => {
    expect(label('week', span, [], 'km')).toBe('Kilometres per day, 7–13 Dec: no runs');
    expect(label('all', span, [], 'mi')).toBe('Miles per year, all time: no runs');
  });
});

describe('records', () => {
  it.each([
    [1000, '1K'],
    [1609.344, '1 mile'],
    [5000, '5K'],
    [10_000, '10K'],
    [21_097.5, 'Half marathon'],
    [42_195, 'Marathon'],
  ])('%s m is %s', (metres, name) => {
    expect(progress.records.distance(metres)).toBe(name);
  });

  it('have no other distance', () => {
    expect(() => progress.records.distance(3000)).toThrow('Not a record distance: 3000');
  });

  it('have the year of an earlier year only', () => {
    expect(progress.records.date('2026-11-14', '2026-12-15')).toBe('14 Nov');
    expect(progress.records.date('2024-11-14', '2026-12-15')).toBe('14 Nov 2024');
    expect(us.records.date('2024-11-14', '2026-12-15')).toBe('Nov 14, 2024');
  });
});
