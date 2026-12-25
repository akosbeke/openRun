import { entriesOf } from './entries.js';
import { EXAMPLES } from './examples.js';
import { LANGUAGES, textFor } from './text.js';
import type { Text } from './text.js';

type Known = keyof typeof LANGUAGES;
const languages = Object.keys(LANGUAGES) as Known[];
// Read beside English
type Translated = Exclude<Known, 'en'>;
const translated: readonly Translated[] = ['hu', 'de'];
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
    [
      'a name',
      'garmin.service',
      'data.exports.json.format',
      'data.exports.csv.format',
      'settings.source.licence',
    ],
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
  de: [
    [
      'German has the same word',
      'activityName.hiit',
      'activityName.pilates',
      'activityName.yoga',
      'adjust.tuneUp.name',
      'demo.group.label',
      'plan.details.hrZone',
      'plan.details.paceZone.marathon',
      'plan.session.figure.pace',
      'progress.records.distance[5]',
      'progress.run.reps.column.pace',
      'progress.run.splits.pace',
      'progress.run.zones.name',
      'server.connect.assistant.category.plan',
      'sessionName.race[3]',
      'settings.theme.option.system',
      'settings.zones.column.zone',
      'settings.zones.name',
      'setup.race.name',
      'shared.distanceLabel.marathon',
      'shared.distanceTitle.marathon',
      'shared.place.plan',
    ],
    ['gyms and physios use the English name', 'exercise.clamshell'],
    [
      'a name',
      'garmin.service',
      'data.exports.json.format',
      'data.exports.csv.format',
      'health.title',
      'settings.source.licence',
    ],
    [
      'the same first letter',
      'format.month.narrow',
      'format.weekday.narrow[0]',
      'format.weekday.narrow[4]',
      'format.weekday.narrow[5]',
      'format.weekday.narrow[6]',
      'plan.overview.phaseLetter.recovery',
      'plan.overview.phaseLetter.taper',
      'progress.volume.bar[2]',
    ],
    [
      'a unit',
      'format.paceUnit',
      'format.speedUnit',
      'settings.unit.option.km',
      'settings.zones.unit',
    ],
    [
      'only numbers and units, without a decimal',
      'adjust.proposal.sizes',
      'coach.target[0]',
      'format.activityTime[0]',
      'format.climb',
      'format.date.day',
      'format.distance[1]',
      'format.duration[0]',
      'format.heartRate',
      'format.heartRateRange',
      'format.hoursMinutes',
      'format.measure',
      'format.minutes',
      'format.pace',
      'format.paceRange',
      'format.paceWithUnit',
      'format.raceDistance[0]',
      'format.raceRange',
      'format.raceTime',
      'format.sets',
      'format.stepGoal[0]',
      'format.stepGoal[1]',
      'format.stepGoal[2]',
      'format.temperature',
      'format.timeOfDay',
      'format.totalTime',
      'health.history.reading.count',
      'plan.session.size',
      'progress.run.effort',
      'progress.run.reps.target',
      'progress.run.splits.change',
      'progress.run.splits.name[0]',
      'progress.run.zones.short',
      'progress.volume.bar[3]',
      'progress.volume.title[2]',
      'settings.zones.ranges[1]',
      'settings.zones.ranges[2]',
      'settings.zones.ranges[3]',
    ],
  ],
};

// Words that an English sentence hardly does without
const ENGLISH_WORDS =
  'the and your you with from this for about or than a an to of in is not choose enter slower up week weeks day days plan race pace paces training run runs running easy long recovery session sessions'.split(
    ' ',
  );

// Those that a language has itself
const OWN_WORDS: Record<Translated, readonly string[]> = {
  hu: ['a', 'is'],
  de: ['a', 'an', 'in', 'pace', 'paces', 'plan', 'training'],
};

// The app's name is English in every language; Hungarian adds its endings to it.
// Today speaks with it, before the day's own word
const APP_NAME = /Plan[ -]Says[ -]Run|^Plan says:/g;

// A word before a dot and a letter is part of an address: "run.example.com"
const hasEnglishWord = (language: Translated, line: string): boolean => {
  const words = ENGLISH_WORDS.filter((word) => !OWN_WORDS[language].includes(word));
  return new RegExp(`(?<!\\p{L})(?:${words.join('|')})(?!\\.?\\p{L})`, 'iu').test(
    line.replace(APP_NAME, ''),
  );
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
        lines.some(
          (l) => l.trim() === '' || /undefined|null|NaN|Infinity|\[object| {2}|\.\./.test(l),
        ),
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
    const kept = [...entriesOf(textFor(language))].flatMap(([entry, lines]) =>
      lines.filter((line) => hasEnglishWord(language, line)).map((line) => `${entry}: ${line}`),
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
  ['de', 'Easy run am Samstag', true],
  ['de', 'Recovery am Samstag', true],
  ['de', 'Verbunden mit run.example.com', false],
  ['hu', 'Long run szombaton', true],
  ['hu', 'Nyisd meg a Plan Says Runt', false],
  ['hu', 'A Plan Says Run szerint long run', true],
  ['de', 'Dein Plan-Says-Run-Server', false],
  ['hu', 'Plan says: könnyű', false],
  ['hu', 'Plan says: easy', true],
] as const)('knows an English word from one of its own in %s: %s', (language, line, isEnglish) => {
  expect(hasEnglishWord(language, line)).toBe(isEnglish);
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
