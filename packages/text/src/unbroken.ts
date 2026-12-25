import { MONTHS as GERMAN_MONTHS } from './de/format.js';
import { MONTHS as HUNGARIAN_MONTHS } from './hu/format.js';
import type { Language } from './languages.js';

// The units after a number that each language adds to those before it, as patterns
const UNITS: Record<Language, string> = {
  en: '(?:\\/?(?:km|mi)|m|ft|h|min|s|bpm|mph|minutes?|hours?|miles?)(?!\\p{L})|°',
  // The words also have endings: "30 percet", "12 órás"
  hu: 'mp(?!\\p{L})|perc|ór[aá]|mérföld',
  de: '(?:Std\\.|Min\\.|Sek\\.|(?:Stunde|Minute|Sekunde|Meile)n?|(?:Kilom|M)etern?|Uhr)(?!\\p{L})|%',
};

// A text can hold units of any language, as a runner types names, so all of them count in each
export const UNIT_PATTERN = Object.values(UNITS).join('|');

const BEFORE_UNIT = new RegExp(`(\\d) (?=${UNIT_PATTERN}|×|\\/ \\d)`, 'gu');
const AFTER_SIGN = /([×/]) (?=\d)/g;

const shortNames = (months: readonly { readonly short: string }[]): string =>
  months.map(({ short }) => short.replace('.', '\\.')).join('|');

// The space in a short date. The English one, "21 Dec", may break
const SHORT_DATES: Record<Exclude<Language, 'en'>, RegExp> = {
  // "dec. 10." and "dec. 21–27."
  hu: new RegExp(`(${shortNames(HUNGARIAN_MONTHS)}) (?=\\d{1,2}[.–])`, 'gu'),
  // "10. Dez." and "3. März"
  de: new RegExp(`(\\d\\.) (?=(?:${shortNames(GERMAN_MONTHS)})(?!\\p{L}))`, 'gu'),
};

// Where a word of Plan Says Run's own may break when a browser finds no good place: not every one finds the
// syllables after a no-break space, "Schwellen-" would lose its hyphen to the next line, and "Pihenőnap"
// is too short for a browser to break it
const SYLLABLE = /(\u00a0mérföl(?=desek)|Schwel(?=len-)|Pihenő(?=nap))/g;

// A sentence or a name with each number on one line with its unit, sets with their reps, what is done
// with its total, and a month with its day
export const unbroken = (text: string): string =>
  [BEFORE_UNIT, AFTER_SIGN, ...Object.values(SHORT_DATES)]
    .reduce((t, space) => t.replace(space, '$1\u00a0'), text)
    .replace(SYLLABLE, '$1\u00ad');
