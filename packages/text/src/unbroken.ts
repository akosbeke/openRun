// The units of every language. The Hungarian words also have endings: "30 percet", "12 órás"
const UNIT =
  '\\/?(?:km|mi)(?!\\p{L})|(?:m|ft|h|min|s|mp|bpm|mph)(?!\\p{L})|°|perc|ór[aá]|mérföld|miles?(?!\\p{L})';
const BEFORE_UNIT = new RegExp(`(\\d) (?=${UNIT}|×|\\/ \\d)`, 'gu');
const AFTER_SIGN = /([×/]) (?=\d)/g;
// "dec. 10.", the short date in Hungarian
const SHORT_DATE = /(\p{Ll}\.) (?=\d{1,2}\.)/gu;

// A sentence or a name with each number on one line with its unit, sets with their reps, what is done
// with its total, and a month with its day
export const unbroken = (text: string): string =>
  [BEFORE_UNIT, AFTER_SIGN, SHORT_DATE].reduce((t, space) => t.replace(space, '$1\u00a0'), text);
