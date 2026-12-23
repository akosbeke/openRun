import { MONTHS } from './format.js';

// The article and the endings of a value that is only known when the app runs: a number, a value from
// Format ("5,2 km", "dec. 21."), or a weekday, month or unit in full.
//   `${article(n)} ${withEnding(n, '-s')} zóna`      "az 5-ös zóna"
//   `${withEnding(f.distance(m, unit), '-ra')}`      "10 km-re"
//   `${onDay(f.date(iso, 'short'))}`                 "dec. 21-én"
// Nothing is guessed: any other text throws, as an ending can't be read from the letters of a word.
// Where the word is known, write the ending into the sentence. Where it is one of a few names
// (sessions, activities), write a table of whole forms. "In week 1" is "az 1. héten", written into the
// sentence. For what the runner typed choose a sentence with no ending and no article before it:
// "Verseny: Balaton Félmaraton". The same goes for clock times and paces without a unit ("7:30"),
// short weekdays, date ranges, and a date with its weekday.
// A date takes an ending in the styles 'short' and 'dayMonth', also with a year; 'day' ("21") doesn't.

export type Ending = '-ban' | '-ba' | '-ra' | '-tól' | '-ig' | '-kor' | '-s' | '-t';

// How something written short is read, which decides its vowels, and its forms of -s and -t
type Read = readonly [read: string, s: string, t: string];

const NUMBERS: Readonly<Record<number, Read>> = {
  0: ['nulla', 's', 't'],
  1: ['egy', 'es', 'et'],
  2: ['kettő', 'es', 't'],
  3: ['három', 'as', 'at'],
  4: ['négy', 'es', 'et'],
  5: ['öt', 'ös', 'öt'],
  6: ['hat', 'os', 'ot'],
  7: ['hét', 'es', 'et'],
  8: ['nyolc', 'as', 'at'],
  9: ['kilenc', 'es', 'et'],
  10: ['tíz', 'es', 'et'],
  20: ['húsz', 'as', 'at'],
  30: ['harminc', 'as', 'at'],
  40: ['negyven', 'es', 'et'],
  50: ['ötven', 'es', 'et'],
  60: ['hatvan', 'as', 'at'],
  70: ['hetven', 'es', 'et'],
  80: ['nyolcvan', 'as', 'at'],
  90: ['kilencven', 'es', 'et'],
  100: ['száz', 'as', 'at'],
  1000: ['ezer', 'es', 'et'],
  1_000_000: ['millió', 's', 't'],
};

// By how many decimals there are: 5,2 is "öt egész két tized"
const DECIMALS: Readonly<Record<number, Read>> = {
  1: ['tized', 'es', 'et'],
  2: ['század', 'os', 'ot'],
};

const UNITS: ReadonlyMap<string, Read> = new Map([
  ['km', ['kilométer', 'es', 't']],
  ['/km', ['kilométer', 'es', 't']],
  ['mi', ['mérföld', 'es', 'et']],
  ['/mi', ['mérföld', 'es', 'et']],
  ['m', ['méter', 'es', 't']],
  ['ft', ['láb', 'as', 'at']],
  ['km/h', ['kilométer per óra', 's', 't']],
  ['mph', ['mérföld per óra', 's', 't']],
  ['mp', ['másodperc', 'es', 'et']],
  ['bpm', ['bépéem', 'es', 'et']],
  ['°C', ['Celsius-fok', 'os', 'ot']],
  ['°F', ['Fahrenheit-fok', 'os', 'ot']],
  // Százalék takes the endings of its first vowels: százalékra
  ['%', ['száza', 'os', 'ot']],
  ['K', ['ká', 's', 't']],
]);

// The words that Format writes in full
const WORDS: ReadonlyMap<string, { readonly '-s'?: string; readonly '-t': string }> = new Map([
  ['hétfő', { '-s': 'hétfős', '-t': 'hétfőt' }],
  ['kedd', { '-s': 'keddes', '-t': 'keddet' }],
  ['szerda', { '-s': 'szerdás', '-t': 'szerdát' }],
  ['csütörtök', { '-s': 'csütörtökös', '-t': 'csütörtököt' }],
  ['péntek', { '-s': 'péntekes', '-t': 'pénteket' }],
  ['szombat', { '-s': 'szombatos', '-t': 'szombatot' }],
  ['vasárnap', { '-s': 'vasárnapos', '-t': 'vasárnapot' }],
  ['január', { '-t': 'januárt' }],
  ['február', { '-t': 'februárt' }],
  ['március', { '-t': 'márciust' }],
  ['április', { '-t': 'áprilist' }],
  ['május', { '-t': 'májust' }],
  ['június', { '-t': 'júniust' }],
  ['július', { '-t': 'júliust' }],
  ['augusztus', { '-t': 'augusztust' }],
  ['szeptember', { '-t': 'szeptembert' }],
  ['október', { '-t': 'októbert' }],
  ['november', { '-t': 'novembert' }],
  ['december', { '-t': 'decembert' }],
  ['perc', { '-s': 'perces', '-t': 'percet' }],
  ['óra', { '-s': 'órás', '-t': 'órát' }],
  ['nap', { '-s': 'napos', '-t': 'napot' }],
  ['hét', { '-s': 'hetes', '-t': 'hetet' }],
  ['hónap', { '-s': 'hónapos', '-t': 'hónapot' }],
  ['mérföld', { '-s': 'mérföldes', '-t': 'mérföldet' }],
  ['félmaraton', { '-s': 'félmaratonos', '-t': 'félmaratont' }],
  ['maraton', { '-s': 'maratonos', '-t': 'maratont' }],
]);

const ON_WEEKDAY: ReadonlyMap<string, string> = new Map([
  ['hétfő', 'hétfőn'],
  ['kedd', 'kedden'],
  ['szerda', 'szerdán'],
  ['csütörtök', 'csütörtökön'],
  ['péntek', 'pénteken'],
  ['szombat', 'szombaton'],
  ['vasárnap', 'vasárnap'],
]);

const BY_VOWEL = {
  '-ban': { back: 'ban', front: 'ben' },
  '-ba': { back: 'ba', front: 'be' },
  '-ra': { back: 'ra', front: 're' },
  '-tól': { back: 'tól', front: 'től' },
  '-ig': { back: 'ig', front: 'ig' },
} as const;

type VowelEnding = keyof typeof BY_VOWEL;

// The last vowel decides, and i and í don't count: április, áprilisban
function byVowel(read: string, ending: VowelEnding): string {
  const vowel = read.match(/[aáeéoóöőuúüű]/g)?.at(-1) ?? 'e';
  return BY_VOWEL[ending]['aáoóuú'.includes(vowel) ? 'back' : 'front'];
}

// The last number that is said: 1500 is "ezerötszáz"
function readNumber(n: number): Read {
  const said =
    n % 10 || n % 100 || (n % 1000 && 100) || (n % 1_000_000 && 1000) || (n && 1_000_000);
  return NUMBERS[said] as Read;
}

const NUMBER = /(?:^|[^\d:,.])(\d+(?:\u00a0\d{3})*)(?:,(\d+))?$/;
const UNIT = /\d\s?([^\d\s]+)$/;
// On its own or after a number: "hétfő", "45 perc", "1. hét"
const WORD = /^(?:.*\d\.?\s)?(\p{L}+)$/u;

const MONTH_NAMES = MONTHS.flatMap(({ short, long }) => [short.replace('.', '\\.'), long]).join(
  '|',
);
const DATE = new RegExp(`^((?:\\d{4}\\. )?(?:${MONTH_NAMES}) (\\d{1,2}))\\.$`, 'i');

// The days said with a back vowel, such as "másodika" and "huszadika". 12 is "tizenkettedike"
const BACK_DAYS: ReadonlySet<number> = new Set([2, 3, 6, 8, 13, 16, 18, 20, 23, 26, 28, 30]);

// A date without its full stop, and the vowel its endings start with: 1-jén, 2-án, 4-én
function readDate(text: string): { date: string; vowel: string } | undefined {
  const [, date, day] = DATE.exec(text) ?? [];
  if (date === undefined) return undefined;
  const n = Number(day);
  return { date, vowel: n === 1 ? 'jé' : BACK_DAYS.has(n) ? 'á' : 'é' };
}

// Each of the next ones gives undefined for a text it doesn't know, or that can't take the ending

function dateWithEnding(text: string, ending: Ending): string | undefined {
  const read = readDate(text);
  if (!read) return undefined;
  const { date, vowel } = read;
  switch (ending) {
    case '-ra':
    case '-tól':
      return `${date}-${vowel}${byVowel(vowel, ending)}`;
    case '-t':
      return `${date}-${vowel}t`;
    case '-ig':
      return vowel === 'jé' ? `${date}-jéig` : `${date}-ig`;
    default:
      return undefined;
  }
}

function shortWithEnding(text: string, [read, s, t]: Read, ending: Ending): string | undefined {
  switch (ending) {
    case '-s':
      return `${text}-${s}`;
    case '-t':
      return `${text}-${t}`;
    case '-kor':
      return undefined;
    default:
      return `${text}-${byVowel(read, ending)}`;
  }
}

function numberWithEnding(text: string, ending: Ending): string | undefined {
  const [, whole, decimals] = NUMBER.exec(text) ?? [];
  if (whole === undefined) return undefined;
  const read =
    decimals === undefined
      ? readNumber(Number(whole.replaceAll('\u00a0', '')))
      : DECIMALS[decimals.length];
  if (!read) return undefined;
  return ending === '-kor' ? `${text}-kor` : shortWithEnding(text, read, ending);
}

function unitWithEnding(text: string, ending: Ending): string | undefined {
  const read = UNITS.get(UNIT.exec(text)?.[1] ?? '');
  return read && shortWithEnding(text, read, ending);
}

// A last a gets long: szerda, szerdára
const wordByVowel = (text: string, word: string, ending: VowelEnding): string =>
  `${text.replace(/a$/, 'á')}${byVowel(word, ending)}`;

function wordWithEnding(text: string, ending: Ending): string | undefined {
  const word = WORD.exec(text)?.[1]?.toLowerCase() ?? '';
  const forms = WORDS.get(word);
  if (!forms) return undefined;
  switch (ending) {
    case '-s':
    case '-t': {
      const form = forms[ending];
      // Keeps a capital
      return form && `${text.slice(0, 1 - word.length)}${form.slice(1)}`;
    }
    case '-kor':
      return word === 'óra' ? `${text}kor` : undefined;
    case '-ban':
    case '-ba':
      // "On Monday" is hétfőn: onDay
      if (ON_WEEKDAY.has(word)) return undefined;
      return wordByVowel(text, word, ending);
    default:
      return wordByVowel(text, word, ending);
  }
}

// For an error, which the app logs: its numbers can be health data
const shape = (text: string) => text.replace(/\d/g, '0');

// what: a whole number or a text
export function withEnding(what: number | string, ending: Ending): string {
  const text = String(what);
  const withIt = /\d\.\d/.test(text)
    ? undefined
    : (dateWithEnding(text, ending) ??
      numberWithEnding(text, ending) ??
      unitWithEnding(text, ending) ??
      wordWithEnding(text, ending));
  if (withIt === undefined) throw new RangeError(`No ending ${ending} for "${shape(text)}"`);
  return withIt;
}

// "dec. 21-én", "hétfőn"
export function onDay(day: string): string {
  const read = readDate(day);
  if (read) return `${read.date}-${read.vowel}n`;
  const weekday = ON_WEEKDAY.get(day.toLowerCase());
  if (weekday === undefined) {
    throw new RangeError(`Not a date or a weekday in full: "${shape(day)}"`);
  }
  return `${day.slice(0, 1)}${weekday.slice(1)}`;
}

// "az 5 km", "a 10 km", "az edzés"
export function article(what: number | string): 'a' | 'az' {
  const text = String(what).replace(/^["„”“»«(]+/, '');
  const digits = /^\d+(?:\u00a0\d{3})*/.exec(text)?.[0].replaceAll('\u00a0', '');
  // NFD takes the accents off: Ä is A
  if (digits === undefined) return /^[aeiouæøœ]/i.test(text.normalize('NFD')) ? 'az' : 'a';
  // Egy, ezer and egymillió start with a vowel, tíz and száz don't; öt, ötven and ötszáz all do
  const vowel = digits.startsWith('5') || (digits.startsWith('1') && digits.length % 3 === 1);
  return vowel ? 'az' : 'a';
}

// At the start of a sentence: "Az 1. hét"
export const capitalArticle = (what: number | string): 'A' | 'Az' =>
  article(what) === 'az' ? 'Az' : 'A';
