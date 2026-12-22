// The article and the endings of a value that is only known when the app runs: a number, a value from
// Format ("5,2 km", "7:30", "dec. 21."), or a word of a fixed list, such as a weekday.
//   `${article(n)} ${withEnding(n, '-s')} zóna`      "az 5-ös zóna"
//   `${withEnding(f.distance(m, unit), '-ra')}`      "10 km-re"
// Write the ending into the sentence where the word is known, and into a table of whole forms where
// it is one of a few names (sessions, activities). Choose a sentence without an ending for what the
// runner typed ("Verseny: Balaton Félmaraton"): how a foreign name is said can't be read from its
// letters. The same goes for a date with its weekday and for "on 21 Dec" (21-én), which isn't here:
// "Verseny: dec. 21."
// -s and -t can change a word (hét, hetet): add a word to WORDS, or write it out, when the test
// doesn't have it.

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
  ['%', ['százalék', 'os', 'ot']],
  ['K', ['ká', 's', 't']],
]);

// Words that don't form -s and -t by the rule
const WORDS: ReadonlyMap<string, Readonly<Record<'-s' | '-t', string>>> = new Map([
  ['hét', { '-s': 'hetes', '-t': 'hetet' }],
  ['mérföld', { '-s': 'mérföldes', '-t': 'mérföldet' }],
]);

// Words with a front vowel that take the endings of back ones
const BACK_WORDS: ReadonlySet<string> = new Set(['cél', 'százalék']);

const BY_VOWEL = {
  '-ban': { back: 'ban', front: 'ben' },
  '-ba': { back: 'ba', front: 'be' },
  '-ra': { back: 'ra', front: 're' },
  '-tól': { back: 'tól', front: 'től' },
  '-ig': { back: 'ig', front: 'ig' },
  '-kor': { back: 'kor', front: 'kor' },
} as const;

// The last vowel decides, and i and í don't count: április, áprilisban
const lastVowel = (word: string): string =>
  word
    .toLowerCase()
    .match(/[aáeéoóöőuúüű]/g)
    ?.at(-1) ?? 'e';

const harmony = (word: string): 'back' | 'front' =>
  BACK_WORDS.has(word) || 'aáoóuú'.includes(lastVowel(word)) ? 'back' : 'front';

// The last number that is said: 1500 is "ezerötszáz"
function readNumber(n: number): Read {
  const said =
    n % 10 || n % 100 || (n % 1000 && 100) || (n % 1_000_000 && 1000) || (n && 1_000_000);
  return NUMBERS[said] as Read;
}

// Undefined for a word in full
function readShort(text: string): Read | undefined {
  const digits = /(\d+(?:\u00a0\d{3})*)(?:,(\d+))?$/.exec(text);
  if (!digits) return UNITS.get(/[^\d\s]+$/.exec(text)?.[0] ?? '');
  const [, whole = '', decimals] = digits;
  if (decimals === undefined) return readNumber(Number(whole.replaceAll('\u00a0', '')));
  const read = DECIMALS[decimals.length];
  if (!read) throw new RangeError(`Too many decimals to read: ${text}`);
  return read;
}

function wordWithEnding(text: string, ending: Ending): string {
  const word = /[^\s-]*$/.exec(text)?.[0] ?? '';
  if (ending === '-kor') return `${text}kor`;
  // A last a or e gets long: szerda, szerdára
  const stem = text.replace(/a$/, 'á').replace(/e$/, 'é');
  if (ending !== '-s' && ending !== '-t') return `${stem}${BY_VOWEL[ending][harmony(word)]}`;

  const whole = WORDS.get(word);
  if (whole) return `${text.slice(0, -word.length)}${whole[ending]}`;
  const letter = ending.slice(1);
  if (/[aáeéiíoóöőuúüű]$/.test(text)) return `${stem}${letter}`;
  if (ending === '-t' && /([^c]s|[zlnrj]|[ln]y)$/.test(text)) return `${text}t`;
  const link = harmony(word) === 'back' ? 'o' : 'öőüű'.includes(lastVowel(word)) ? 'ö' : 'e';
  return `${text}${link}${letter}`;
}

// what: a whole number or a text. A date loses its full stop: "dec. 21-ig"
export function withEnding(what: number | string, ending: Ending): string {
  if (typeof what === 'number' && !Number.isInteger(what)) {
    throw new RangeError(`Format a number with decimals first: ${what}`);
  }
  const text = String(what).replace(/(\d)\.$/, '$1');
  const short = readShort(text);
  if (!short) return wordWithEnding(text, ending);
  const [read, s, t] = short;
  if (ending === '-s') return `${text}-${s}`;
  if (ending === '-t') return `${text}-${t}`;
  return `${text}-${BY_VOWEL[ending][harmony(read)]}`;
}

// "az 5 km", "a 10 km", "az edzés"
export function article(what: number | string): 'a' | 'az' {
  const text = String(what).replace(/^„/, '');
  const digits = /^\d+(?:\u00a0\d{3})*/.exec(text)?.[0].replaceAll('\u00a0', '');
  if (digits === undefined) return /^[aáeéiíoóöőuúüű]/i.test(text) ? 'az' : 'a';
  // Egy, ezer and egymillió start with a vowel, tíz and száz don't; öt, ötven and ötszáz all do
  const vowel = digits.startsWith('5') || (digits.startsWith('1') && digits.length % 3 === 1);
  return vowel ? 'az' : 'a';
}
