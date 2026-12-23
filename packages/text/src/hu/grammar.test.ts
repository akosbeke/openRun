import { article, capitalArticle, onDay, withEnding } from './grammar.js';
import type { Ending } from './grammar.js';

// By how each number is read, written out by hand: 0 to 100, 1000 and 1500
const IN = `
  0-ban 1-ben 2-ben 3-ban 4-ben 5-ben 6-ban 7-ben 8-ban 9-ben
  10-ben 11-ben 12-ben 13-ban 14-ben 15-ben 16-ban 17-ben 18-ban 19-ben
  20-ban 21-ben 22-ben 23-ban 24-ben 25-ben 26-ban 27-ben 28-ban 29-ben
  30-ban 31-ben 32-ben 33-ban 34-ben 35-ben 36-ban 37-ben 38-ban 39-ben
  40-ben 41-ben 42-ben 43-ban 44-ben 45-ben 46-ban 47-ben 48-ban 49-ben
  50-ben 51-ben 52-ben 53-ban 54-ben 55-ben 56-ban 57-ben 58-ban 59-ben
  60-ban 61-ben 62-ben 63-ban 64-ben 65-ben 66-ban 67-ben 68-ban 69-ben
  70-ben 71-ben 72-ben 73-ban 74-ben 75-ben 76-ban 77-ben 78-ban 79-ben
  80-ban 81-ben 82-ben 83-ban 84-ben 85-ben 86-ban 87-ben 88-ban 89-ben
  90-ben 91-ben 92-ben 93-ban 94-ben 95-ben 96-ban 97-ben 98-ban 99-ben
  100-ban 1000-ben 1500-ban`;
const OF = `
  0-s 1-es 2-es 3-as 4-es 5-ös 6-os 7-es 8-as 9-es
  10-es 11-es 12-es 13-as 14-es 15-ös 16-os 17-es 18-as 19-es
  20-as 21-es 22-es 23-as 24-es 25-ös 26-os 27-es 28-as 29-es
  30-as 31-es 32-es 33-as 34-es 35-ös 36-os 37-es 38-as 39-es
  40-es 41-es 42-es 43-as 44-es 45-ös 46-os 47-es 48-as 49-es
  50-es 51-es 52-es 53-as 54-es 55-ös 56-os 57-es 58-as 59-es
  60-as 61-es 62-es 63-as 64-es 65-ös 66-os 67-es 68-as 69-es
  70-es 71-es 72-es 73-as 74-es 75-ös 76-os 77-es 78-as 79-es
  80-as 81-es 82-es 83-as 84-es 85-ös 86-os 87-es 88-as 89-es
  90-es 91-es 92-es 93-as 94-es 95-ös 96-os 97-es 98-as 99-es
  100-as 1000-es 1500-as`;
const OBJECT = `
  0-t 1-et 2-t 3-at 4-et 5-öt 6-ot 7-et 8-at 9-et
  10-et 11-et 12-t 13-at 14-et 15-öt 16-ot 17-et 18-at 19-et
  20-at 21-et 22-t 23-at 24-et 25-öt 26-ot 27-et 28-at 29-et
  30-at 31-et 32-t 33-at 34-et 35-öt 36-ot 37-et 38-at 39-et
  40-et 41-et 42-t 43-at 44-et 45-öt 46-ot 47-et 48-at 49-et
  50-et 51-et 52-t 53-at 54-et 55-öt 56-ot 57-et 58-at 59-et
  60-at 61-et 62-t 63-at 64-et 65-öt 66-ot 67-et 68-at 69-et
  70-et 71-et 72-t 73-at 74-et 75-öt 76-ot 77-et 78-at 79-et
  80-at 81-et 82-t 83-at 84-et 85-öt 86-ot 87-et 88-at 89-et
  90-et 91-et 92-t 93-at 94-et 95-öt 96-ot 97-et 98-at 99-et
  100-at 1000-et 1500-at`;
const WITH_AZ = [1, 5, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 1000, 1500];

const NUMBERS = [...Array.from({ length: 101 }, (_, i) => i), 1000, 1500];
const table = (text: string) => text.trim().split(/\s+/);
const all = (ending: Ending) => NUMBERS.map((n) => withEnding(n, ending));

describe('the article', () => {
  it('has a capital at the start of a sentence', () => {
    expect(['1. hét', '2. hét', 5].map(capitalArticle)).toEqual(['Az', 'A', 'Az']);
  });

  it('goes by how a number is read', () => {
    expect(NUMBERS.filter((n) => article(n) === 'az')).toEqual(WITH_AZ);
  });

  it.each([
    ['az', '5 km'],
    ['a', '10 km'],
    ['az', '1. hét'],
    ['a', '11. hét'],
    ['az', '1,5 km'],
    ['a', '0,5 km'],
    ['az', '5:30 /km'],
    ['a', '12:30'],
    ['a', '12\u00a0345 m'],
    ['a', '100\u00a0000'],
    ['az', '1\u00a0000\u00a0000'],
    ['az', '5–10 km'],
    ['az', 'edzés'],
    ['az', 'Április'],
    ['az', 'óra'],
    ['az', '„Edzés”'],
    ['az', '”Edzés”'],
    ['az', '“Edzés”'],
    ['az', '"Edzés"'],
    ['az', '»Edzés«'],
    ['az', '(edzés)'],
    ['a', '(futás)'],
    ['az', '„5 km”'],
    ['az', 'Ärmelkanal'],
    ['az', 'Åre'],
    ['az', 'À'],
    ['az', 'Èze'],
    ['az', 'Évian'],
    ['az', 'Ê'],
    ['az', 'Île'],
    ['az', 'Ô'],
    ['az', 'Örebro'],
    ['az', 'Überlingen'],
    ['az', 'Østerbro'],
    ['a', 'Čačak'],
    ['a', 'futás'],
    ['a', 'Balaton Félmaraton'],
    ['a', 'km'],
    ['a', '🏃'],
    ['a', ''],
  ])('%s %s', (expected, text) => {
    expect(article(text)).toBe(expected);
  });
});

describe('an ending on a number', () => {
  it('-ban or -ben', () => {
    expect(all('-ban')).toEqual(table(IN));
  });

  it('-s with its vowel', () => {
    expect(all('-s')).toEqual(table(OF));
  });

  it('-t with its vowel', () => {
    expect(all('-t')).toEqual(table(OBJECT));
  });

  it.each<[Ending, string]>([
    ['-ba', '0-ba 1-be 2-be 3-ba 4-be 5-be 6-ba 7-be 8-ba 9-be 10-be 20-ba 30-ba 100-ba 1000-be'],
    ['-ra', '0-ra 1-re 2-re 3-ra 4-re 5-re 6-ra 7-re 8-ra 9-re 10-re 20-ra 30-ra 100-ra 1000-re'],
    [
      '-tól',
      '0-tól 1-től 2-től 3-tól 4-től 5-től 6-tól 7-től 8-tól 9-től 10-től 20-tól 30-tól 100-tól 1000-től',
    ],
    ['-ig', '0-ig 1-ig 2-ig 3-ig 4-ig 5-ig 6-ig 7-ig 8-ig 9-ig 10-ig 20-ig 30-ig 100-ig 1000-ig'],
    [
      '-kor',
      '0-kor 1-kor 2-kor 3-kor 4-kor 5-kor 6-kor 7-kor 8-kor 9-kor 10-kor 20-kor 30-kor 100-kor 1000-kor',
    ],
  ])('%s', (ending, expected) => {
    const numbers = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 20, 30, 100, 1000];
    expect(numbers.map((n) => withEnding(n, ending))).toEqual(table(expected));
  });

  it.each<[string, Ending, string]>([
    // Tenths are "tized", hundredths "század"
    ['5,2', '-ra', '5,2-re'],
    ['5,3', '-t', '5,3-et'],
    ['5,25', '-ra', '5,25-ra'],
    ['5,25', '-s', '5,25-os'],
    ['5,25', '-t', '5,25-ot'],
    ['12\u00a0000', '-s', '12\u00a0000-es'],
    ['1\u00a0000\u00a0000', '-t', '1\u00a0000\u00a0000-t'],
    ['9–11', '-t', '9–11-et'],
  ])('%s and %s', (text, ending, expected) => {
    expect(withEnding(text, ending)).toBe(expected);
  });

  it('refuses a number that is not written the Hungarian way', () => {
    expect(() => withEnding(5.2, '-ra')).toThrow(RangeError);
  });
});

describe('an ending on a unit', () => {
  it.each([
    ['5 km', '5 km-ben 5 km-re 5 km-től 5 km-ig 5 km-es 5 km-t'],
    ['10 mi', '10 mi-ben 10 mi-re 10 mi-től 10 mi-ig 10 mi-es 10 mi-et'],
    ['400 m', '400 m-ben 400 m-re 400 m-től 400 m-ig 400 m-es 400 m-t'],
    ['394 ft', '394 ft-ban 394 ft-ra 394 ft-tól 394 ft-ig 394 ft-as 394 ft-at'],
    ['5:30 /km', '5:30 /km-ben 5:30 /km-re 5:30 /km-től 5:30 /km-ig 5:30 /km-es 5:30 /km-t'],
    ['8:03 /mi', '8:03 /mi-ben 8:03 /mi-re 8:03 /mi-től 8:03 /mi-ig 8:03 /mi-es 8:03 /mi-et'],
    ['12,0 km/h', '12,0 km/h-ban 12,0 km/h-ra 12,0 km/h-tól 12,0 km/h-ig 12,0 km/h-s 12,0 km/h-t'],
    ['7,5 mph', '7,5 mph-ban 7,5 mph-ra 7,5 mph-tól 7,5 mph-ig 7,5 mph-s 7,5 mph-t'],
    ['142 bpm', '142 bpm-ben 142 bpm-re 142 bpm-től 142 bpm-ig 142 bpm-es 142 bpm-et'],
    ['40 mp', '40 mp-ben 40 mp-re 40 mp-től 40 mp-ig 40 mp-es 40 mp-et'],
    ['27 °C', '27 °C-ban 27 °C-ra 27 °C-tól 27 °C-ig 27 °C-os 27 °C-ot'],
    ['81 °F', '81 °F-ban 81 °F-ra 81 °F-tól 81 °F-ig 81 °F-os 81 °F-ot'],
    ['3%', '3%-ban 3%-ra 3%-tól 3%-ig 3%-os 3%-ot'],
    ['10K', '10K-ban 10K-ra 10K-tól 10K-ig 10K-s 10K-t'],
    ['45 perc', '45 percben 45 percre 45 perctől 45 percig 45 perces 45 percet'],
    ['2 óra', '2 órában 2 órára 2 órától 2 óráig 2 órás 2 órát'],
    ['5 mérföld', '5 mérföldben 5 mérföldre 5 mérföldtől 5 mérföldig 5 mérföldes 5 mérföldet'],
    ['4 hét', '4 hétben 4 hétre 4 héttől 4 hétig 4 hetes 4 hetet'],
    ['10 nap', '10 napban 10 napra 10 naptól 10 napig 10 napos 10 napot'],
  ])('%s', (text, expected) => {
    const endings = ['-ban', '-ra', '-tól', '-ig', '-s', '-t'] as const;
    expect(endings.map((ending) => withEnding(text, ending)).join(' ')).toBe(expected);
  });
});

describe('an ending on a word of a date or a measure', () => {
  const DAYS = 'hétfő kedd szerda csütörtök péntek szombat vasárnap';
  const MONTHS =
    'január február március április május június július augusztus szeptember október november december';

  it.each<[Ending, string, string]>([
    ['-ra', DAYS, 'hétfőre keddre szerdára csütörtökre péntekre szombatra vasárnapra'],
    ['-tól', DAYS, 'hétfőtől keddtől szerdától csütörtöktől péntektől szombattól vasárnaptól'],
    ['-ig', DAYS, 'hétfőig keddig szerdáig csütörtökig péntekig szombatig vasárnapig'],
    ['-s', DAYS, 'hétfős keddes szerdás csütörtökös péntekes szombatos vasárnapos'],
    ['-t', DAYS, 'hétfőt keddet szerdát csütörtököt pénteket szombatot vasárnapot'],
    [
      '-ban',
      MONTHS,
      'januárban februárban márciusban áprilisban májusban júniusban júliusban augusztusban szeptemberben októberben novemberben decemberben',
    ],
    [
      '-t',
      MONTHS,
      'januárt februárt márciust áprilist májust júniust júliust augusztust szeptembert októbert novembert decembert',
    ],
    ['-ra', 'félmaraton maraton hónap', 'félmaratonra maratonra hónapra'],
    ['-s', 'félmaraton maraton hónap', 'félmaratonos maratonos hónapos'],
    ['-t', 'félmaraton maraton hónap', 'félmaratont maratont hónapot'],
  ])('%s: %s', (ending, words, expected) => {
    expect(words.split(' ').map((word) => withEnding(word, ending))).toEqual(expected.split(' '));
  });

  it.each<[string, Ending, string]>([
    ['Félmaraton', '-ra', 'Félmaratonra'],
    ['Hétfő', '-t', 'Hétfőt'],
    ['1. hét', '-t', '1. hetet'],
    ['2026. december', '-ban', '2026. decemberben'],
    ['1 óra 5 perc', '-s', '1 óra 5 perces'],
    ['5 óra', '-kor', '5 órakor'],
  ])('%s and %s: %s', (text, ending, expected) => {
    expect(withEnding(text, ending)).toBe(expected);
  });
});

describe('a date', () => {
  const DAYS_OF_MONTH = Array.from({ length: 31 }, (_, i) => `dec. ${i + 1}.`);
  const after = (texts: string[]) => texts.map((text) => text.replace('dec. ', ''));

  it('has the ending of the day it is on', () => {
    expect(after(DAYS_OF_MONTH.map(onDay))).toEqual(
      table(`1-jén 2-án 3-án 4-én 5-én 6-án 7-én 8-án 9-én 10-én
        11-én 12-én 13-án 14-én 15-én 16-án 17-én 18-án 19-én 20-án
        21-én 22-én 23-án 24-én 25-én 26-án 27-én 28-án 29-én 30-án 31-én`),
    );
  });

  it.each<[Ending, string]>([
    [
      '-ra',
      `1-jére 2-ára 3-ára 4-ére 5-ére 6-ára 7-ére 8-ára 9-ére 10-ére
      11-ére 12-ére 13-ára 14-ére 15-ére 16-ára 17-ére 18-ára 19-ére 20-ára
      21-ére 22-ére 23-ára 24-ére 25-ére 26-ára 27-ére 28-ára 29-ére 30-ára 31-ére`,
    ],
    [
      '-tól',
      `1-jétől 2-ától 3-ától 4-étől 5-étől 6-ától 7-étől 8-ától 9-étől 10-étől
      11-étől 12-étől 13-ától 14-étől 15-étől 16-ától 17-étől 18-ától 19-étől 20-ától
      21-étől 22-étől 23-ától 24-étől 25-étől 26-ától 27-étől 28-ától 29-étől 30-ától 31-étől`,
    ],
    [
      '-t',
      `1-jét 2-át 3-át 4-ét 5-ét 6-át 7-ét 8-át 9-ét 10-ét
      11-ét 12-ét 13-át 14-ét 15-ét 16-át 17-ét 18-át 19-ét 20-át
      21-ét 22-ét 23-át 24-ét 25-ét 26-át 27-ét 28-át 29-ét 30-át 31-ét`,
    ],
    [
      '-ig',
      `1-jéig 2-ig 3-ig 4-ig 5-ig 6-ig 7-ig 8-ig 9-ig 10-ig
      11-ig 12-ig 13-ig 14-ig 15-ig 16-ig 17-ig 18-ig 19-ig 20-ig
      21-ig 22-ig 23-ig 24-ig 25-ig 26-ig 27-ig 28-ig 29-ig 30-ig 31-ig`,
    ],
  ])('takes %s as it is said', (ending, expected) => {
    expect(after(DAYS_OF_MONTH.map((day) => withEnding(day, ending)))).toEqual(table(expected));
  });

  it('can have its month in full, and a year', () => {
    expect(onDay('december 1.')).toBe('december 1-jén');
    expect(onDay('2027. márc. 2.')).toBe('2027. márc. 2-án');
    expect(withEnding('2026. december 21.', '-ig')).toBe('2026. december 21-ig');
  });

  it('can be a weekday', () => {
    const days = ['hétfő', 'kedd', 'szerda', 'csütörtök', 'péntek', 'szombat', 'vasárnap'];
    expect(days.map(onDay)).toEqual([
      'hétfőn',
      'kedden',
      'szerdán',
      'csütörtökön',
      'pénteken',
      'szombaton',
      'vasárnap',
    ]);
    expect(onDay('Szerda')).toBe('Szerdán');
  });

  it.each([
    'h',
    'dec.',
    'december',
    'dec. 21., h',
    'dec. 21., hétfő',
    'dec. 21–27.',
    '21.',
    '21',
    '',
  ])('is not "%s"', (text) => {
    expect(() => onDay(text)).toThrow(RangeError);
  });
});

describe('an ending that is not known', () => {
  const ALL: Ending[] = ['-ban', '-ba', '-ra', '-tól', '-ig', '-kor', '-s', '-t'];

  it.each([
    'futás',
    'taper',
    'Wien',
    'Balaton Félmaraton',
    'dec.',
    'febr.',
    'h',
    'sze',
    'szo',
    'v',
    'K',
    'km',
    'dec. 21., h',
    'dec. 21., hétfő',
    'dec. 21–27.',
    '21.',
    '5.2',
    '5.2 km',
    '5,125',
    '7:30',
    '05:30',
    '1:05:30',
    '5:00–5:10',
    '6:10 /km vagy lassabb',
    '🏃',
    '',
  ])('is refused for every ending of "%s"', (text) => {
    for (const ending of ALL) expect(() => withEnding(text, ending)).toThrow(RangeError);
  });

  it.each<[string, Ending]>([
    ['dec. 21.', '-ban'],
    ['dec. 21.', '-ba'],
    ['dec. 21.', '-kor'],
    ['dec. 21.', '-s'],
    ['december', '-s'],
    ['hétfő', '-kor'],
    ['hétfő', '-ban'],
    ['Szerda', '-ban'],
    ['vasárnap', '-ba'],
    ['5 km', '-kor'],
  ])('is refused for "%s" and %s', (text, ending) => {
    expect(() => withEnding(text, ending)).toThrow(RangeError);
  });

  // The app logs the error, and a value can be health data
  it('names the ending and the shape of the text, without its numbers', () => {
    expect(() => withEnding('142.5 bpm', '-t')).toThrow('No ending -t for "000.0 bpm"');
    expect(() => onDay('dec. 21., h')).toThrow('Not a date or a weekday in full: "dec. 00., h"');
  });
});
