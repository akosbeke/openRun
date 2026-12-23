import { expect, it } from 'vitest';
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
  ['12_órás futás, 1,5_mérföldesek, 40_mp'],
  ['Befejezve · 10,5_/_279,6_km · Versenyidő: 50:10'],
  ['4_×_5, 3_×_40_s'],
  ['Run/walk intervals until you can run 30_minutes.'],
  ['Enter a result time of up to 24_hours.'],
  ['1_minute, 1_hour'],
  ['Give a time of 5 to 600_minutes.'],
  ['dec._21–27., márc._1., szept._30.'],
  ['Megszakított tempófutás · 2026. dec._10., csütörtök'],
])('keeps numbers with their units: %s', (words) => {
  expect(unbroken(words.replaceAll('_', ' '))).toBe(kept(words));
});

it.each([
  'Paces eased today. 4.8% slower',
  'From your level. 10.5 or 11.',
  'Kezdés december 21. körül',
  '30 minutely',
  'Spring 10K 3 months',
  '21 Dec – 14 Mar',
  '2027. március 14.',
])('leaves every other space: %s', (words) => {
  expect(unbroken(words)).toBe(words);
});
