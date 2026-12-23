import { MONTHS } from './hu/format.js';

// The units of every language after a number, as a pattern. The Hungarian words also have endings:
// "30 percet", "12 órás"
export const UNIT_PATTERN =
  '(?:\\/?(?:km|mi)|m|ft|h|min|s|mp|bpm|mph|minutes?|hours?|miles?)(?!\\p{L})|°|perc|ór[aá]|mérföld';

const BEFORE_UNIT = new RegExp(`(\\d) (?=${UNIT_PATTERN}|×|\\/ \\d)`, 'gu');
const AFTER_SIGN = /([×/]) (?=\d)/g;
// "dec. 10." and "dec. 21–27.", the short dates in Hungarian
const SHORT_MONTHS = MONTHS.map(({ short }) => short.replace('.', '\\.')).join('|');
const SHORT_DATE = new RegExp(`(${SHORT_MONTHS}) (?=\\d{1,2}[.–])`, 'gu');

// A sentence or a name with each number on one line with its unit, sets with their reps, what is done
// with its total, and a month with its day
export const unbroken = (text: string): string =>
  [BEFORE_UNIT, AFTER_SIGN, SHORT_DATE].reduce((t, space) => t.replace(space, '$1\u00a0'), text);
