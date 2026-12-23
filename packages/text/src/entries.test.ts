import { entriesOf } from './entries.js';
import { EXAMPLES } from './examples.js';
import { LANGUAGES, textFor } from './text.js';
import type { Text } from './text.js';

type Known = keyof typeof LANGUAGES;
const languages = Object.keys(LANGUAGES) as Known[];
// Read beside English. German joins once src/de has every area
type Translated = Exclude<Known, 'en' | 'de'>;
const translated: readonly Translated[] = ['hu'];
const english = entriesOf(textFor('en'));

// The entries that read as in English on purpose. entry[n]: only its nth example
const SAME_AS_ENGLISH: Record<Translated, readonly [why: string, ...string[]][]> = {
  hu: [
    [
      'the word is used in Hungarian as well',
      'activityName.snowboard',
      'activityName.hiit',
      'activityName.pilates',
      'phaseName.taper',
    ],
    [
      'gyms use the English name',
      'exercise.plank',
      'exercise.dead-bug',
      'exercise.hollow-hold',
      'exercise.pallof-press',
      'exercise.bird-dog',
    ],
    ['a name', 'data.exports.json.format', 'data.exports.csv.format', 'settings.source.licence'],
    [
      'the same first letter',
      'format.month.narrow[0]',
      'format.month.narrow[2]',
      'format.month.narrow[3]',
      'format.month.narrow[5]',
      'format.month.narrow[6]',
      'format.month.narrow[7]',
      'format.month.narrow[8]',
      'format.month.narrow[9]',
      'format.month.narrow[10]',
      'format.month.narrow[11]',
      'plan.overview.phaseLetter.taper',
      'plan.overview.phaseLetter.recovery',
    ],
    [
      'a unit',
      'format.paceUnit',
      'format.speedUnit',
      'progress.run.splits.unit.km',
      'settings.unit.option.km',
      'settings.zones.unit',
    ],
    [
      'only numbers and units, without a decimal',
      'format.measure',
      'format.pace',
      'format.paceWithUnit',
      'format.paceRange',
      'format.distance[1]',
      'format.raceDistance[0]',
      'format.climb',
      'format.stepGoal[0]',
      'format.raceTime',
      'format.raceRange',
      'format.heartRate',
      'format.heartRateRange',
      'format.sets[0]',
      'format.temperature',
      'format.date.day',
      'health.history.reading.count',
      'coach.target[0]',
      'plan.session.size[0]',
      'progress.run.effort',
      'progress.run.reps.target',
      'progress.run.splits.name[0]',
      'progress.run.splits.change',
      'progress.run.zones.short',
      'progress.run.zones.share',
      'progress.volume.title[2]',
      'progress.volume.bar[3]',
      'settings.zones.ranges[1]',
      'settings.zones.ranges[2]',
      'settings.zones.ranges[3]',
    ],
  ],
};

// Words that an English sentence hardly does without
const ENGLISH_WORDS =
  'the and your you with from this for about or than a an to of in is not choose enter slower up week weeks day days plan race pace paces training runs running session sessions'.split(
    ' ',
  );

// Those that a language has itself
const OWN_WORDS: Record<Exclude<Known, 'en'>, readonly string[]> = {
  hu: ['a', 'is'],
  de: ['an', 'in', 'pace', 'paces', 'plan', 'training'],
};

const englishWordIn = (language: Exclude<Known, 'en'>): RegExp => {
  const words = ENGLISH_WORDS.filter((word) => !OWN_WORDS[language].includes(word));
  return new RegExp(`(?<!\\p{L})(?:${words.join('|')})(?!\\p{L})`, 'iu');
};

function sameAsEnglish(language: Known): string[] {
  return [...entriesOf(textFor(language))].flatMap(([entry, lines]) => {
    const said = english.get(entry) ?? [];
    const same = lines.flatMap((line, i) => (line === said[i] ? [`${entry}[${i}]`] : []));
    return same.length === lines.length ? [entry] : same;
  });
}

describe.each(languages)('every entry of a language: %s', (language) => {
  const entries = [...entriesOf(textFor(language))];

  it('gives text', () => {
    const wrong = entries.filter(
      ([, lines]) =>
        lines.length === 0 ||
        lines.some((l) => l.trim() === '' || /undefined|null|NaN|Infinity|\[object| {2}/.test(l)),
    );
    expect(wrong).toEqual([]);
  });

  it('gives as many texts as in English', () => {
    expect(entries.map(([entry, lines]) => [entry, lines.length])).toEqual(
      [...english].map(([entry, lines]) => [entry, lines.length]),
    );
  });
});

describe.each(translated)('beside English: %s', (language) => {
  it('is another text, unless it is listed', () => {
    const listed = SAME_AS_ENGLISH[language].flatMap(([, ...entries]) => entries);
    expect(sameAsEnglish(language).sort()).toEqual(listed.sort());
  });

  it('keeps no English word', () => {
    const englishWord = englishWordIn(language);
    const kept = [...entriesOf(textFor(language))].flatMap(([entry, lines]) =>
      lines.filter((line) => englishWord.test(line)).map((line) => `${entry}: ${line}`),
    );
    expect(kept).toEqual([]);
  });
});

it.each([
  ['hu', 'Válassz egy napot: or', true],
  ['hu', 'A hosszú futás is jó', false],
  ['de', 'Laufe an 3 Tagen in der Woche, wie im Plan', false],
  ['de', 'Dein Training: Pace 5:30', false],
  ['de', 'Choose einen Tag', true],
  ['de', 'Slower als geplant', true],
] as const)('knows an English word from one of its own in %s: %s', (language, line, isEnglish) => {
  expect(englishWordIn(language).test(line)).toBe(isEnglish);
});

it('has an entry for every text', () => {
  const notText = ['language', 'plan.session.titleHasLength'];
  // The other forms of format hold the same values
  const otherForm = /^format\.(?:unbroken\.|\w+Parts$)/;
  const pathsIn = (value: object, path = ''): string[] =>
    Object.entries(value).flatMap(([key, inside]: [string, unknown]) =>
      typeof inside === 'object' && inside !== null && !Array.isArray(inside)
        ? pathsIn(inside, `${path}${key}.`)
        : [`${path}${key}`],
    );
  const entries = [...english.keys()];
  const missing = pathsIn(textFor('en')).filter(
    (path) => !otherForm.test(path) && !entries.some((e) => e === path || e.startsWith(`${path}.`)),
  );
  expect(missing).toEqual(notText);
});

it('refuses an entry with values and no example', () => {
  const text = { ...textFor('en'), added: (n: number) => `${n} added` } as Text;
  expect(() => entriesOf(text)).toThrow('No example for added');
  expect(() => entriesOf(textFor('en'), { ...EXAMPLES, sessionName: {} })).toThrow(
    'No example for sessionName',
  );
});
