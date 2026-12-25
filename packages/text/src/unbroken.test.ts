import { expect, it } from 'vitest';
import { LANGUAGES } from './text.js';
import { unbroken } from './unbroken.js';

// "_": a space that never ends a line
const kept = (words: string) => words.replaceAll('_', '\u00a0');

it.each([
  ['10K in 52:00, 34_km a week, longest run 11_km.'],
  ['Paces eased by 4.8% for 1,800_m altitude.'],
  ['Hot on 15 Dec: 50_°C'],
  ['5:39_/km, 11_km/h, 142_bpm, 131_ft'],
  ['You run most weeks and can do 3_miles comfortably.'],
  ['Shorten Long run to 24_h 00_min'],
  ['heti 34_km, leghosszabb futás: 11_km.'],
  ['Korábban 15_km-nél kevesebbet futottál, 30_percet egyben.'],
  ['12_órás futás, 1,5_mérföldes, 40_mp'],
  ['Befejezve · 10,5_/_279,6_km · Versenyidő: 50:10'],
  ['4_×_5, 3_×_40_s'],
  ['Run/walk intervals until you can run 30_minutes.'],
  ['Enter a result time of up to 24_hours.'],
  ['1_minute, 1_hour'],
  ['Give a time of 5 to 600_minutes.'],
  ['dec._21–27., márc._1., szept._30.'],
  ['Megszakított tempófutás · 2026. dec._10., csütörtök'],
  ['21._Dez., 3._März, 9._Mai, 1._Sept. 2027'],
  ['21.–27._Dez. und 28._Dez. – 3._Jan.'],
  ['Mo, 21._Dez.: 30_Minuten, 1_Minute, 2_Std., 45_Min., 40_Sek.'],
  ['1_Stunde, 24_Stunden, 90_Sekunden, 5_Kilometer, 800_Meter, 3_Meilen'],
  ['4,8_% langsamer, um 14:05_Uhr'],
])('keeps numbers with their units: %s', (words) => {
  expect(unbroken(words.replaceAll('_', ' '))).toBe(kept(words));
});

it.each([
  ['Küszöbtempós 1,5 mérföldesek', 'Küszöbtempós 1,5\u00a0mérföl\u00addesek'],
  ['Schwellen-Kilometer', 'Schwel\u00adlen-Kilometer'],
  ['Pihenőnap', 'Pihenő\u00adnap'],
  ['Deine Schwellen-Meilen', 'Deine Schwel\u00adlen-Meilen'],
])('shows a syllable of a word that some browsers break wrongly: %s', (text, shown) => {
  expect(unbroken(text)).toBe(shown);
});

it.each([
  'Paces eased today. 4.8% slower',
  'From your level. 10.5 or 11.',
  'Kezdés december 21. körül',
  '30 minutely',
  'Spring 10K 3 months',
  '21 Dec – 14 Mar',
  '2027. március 14.',
  'Montag, 21. Dezember',
  'Platz 3. Maiwoche',
  'an 3 Tagen, 5 mal, 2 Stundenläufe',
])('leaves every other space: %s', (words) => {
  expect(unbroken(words)).toBe(words);
});

// A unit that UNIT_PATTERN misses keeps its plain space
describe.each(Object.entries(LANGUAGES))('every measure of %s', (_language, text) => {
  const { format: f } = text();
  const pace = { fast: 300, slow: 330 };
  const each = <const A>(say: (value: A) => string, ...values: A[]) => values.map(say);
  const said: Record<string, readonly string[]> = {
    duration: each(f.duration, 2700, 3900),
    minutes: each(f.minutes, 45, 12.5),
    activityTime: each(f.activityTime, 2700, 10_920),
    hoursMinutes: each(f.hoursMinutes, 2700, 7200, 9000),
    about: each(f.about, 2700, 9000),
    sets: each((of) => f.sets(3, of), { reps: 5 }, { seconds: 40 }),
    totalTime: each(f.totalTime, 526_800),
    distance: each((unit) => f.distance(12_345, unit), 'km', 'mi'),
    pace: (['km', 'mi'] as const).flatMap((unit) => [
      f.paceWithUnit(300, unit),
      f.paceCeiling(300, unit),
      f.paceRange(pace, unit),
    ]),
    speed: (['km', 'mi'] as const).flatMap((unit) => [
      f.speed(300, unit),
      f.speedCeiling(300, unit),
      f.speedRange(pace, unit),
    ]),
    climb: each((unit) => f.climb(12_345, unit), 'km', 'mi'),
    heartRate: [f.heartRate(142), f.heartRateRange(120, 150)],
    temperature: each((unit) => f.temperature(28.5, unit), 'C', 'F'),
    elevation: each((unit) => f.elevation(12_345, unit), 'm', 'ft'),
  };

  it.each(Object.entries(said))('has each number with its unit: %s', (_measure, texts) => {
    for (const measure of texts) {
      expect(measure).toMatch(/\d/);
      expect(unbroken(measure)).not.toMatch(/\d /);
    }
  });
});
