import { distanceNames } from './en/names.js';
import { LANGUAGES, textFor } from './text.js';

it.each(Object.keys(LANGUAGES) as (keyof typeof LANGUAGES)[])(
  'says its language: %s',
  (language) => {
    expect(textFor(language).language).toBe(language);
  },
);

describe('text in a region', () => {
  const german = textFor('en', 'DE');
  const american = textFor('en', 'US');
  const today = '2026-12-09';

  it('writes the numbers of a change as the region does', () => {
    const change = (note: Parameters<typeof german.change>[0]) =>
      german.change(note, { unit: 'km', today });
    expect(
      change({
        kind: 'shorten',
        session: 'easy',
        date: today,
        target: { metres: 5200, unit: 'km' },
      }),
    ).toBe('Shorten Easy run to 5,2 km');
    expect(
      change({ kind: 'altitude', start: '2026-12-21', end: '2026-12-24', value: 1500, unit: 'm' }),
    ).toBe('At 1.500 m 21–24 Dec');
  });

  it('writes the dates of a change as the region does', () => {
    expect(
      american.change(
        { kind: 'altitude', start: '2026-12-21', end: '2026-12-24', value: 4921, unit: 'ft' },
        { unit: 'mi', today },
      ),
    ).toBe('At 4,921 ft Dec 21–24');
  });

  it('writes the numbers and dates of a reason as the region does', () => {
    expect(
      german.reason({ code: 'HOT_DAY', params: { celsius: 27, pct: 3.1, paces: true } }, 'km'),
    ).toBe('Paces eased by 3,1% for 27 °C heat.');
    expect(
      german.reason(
        { code: 'ALTITUDE', params: { metres: 2100, pct: 6.6, paces: true, reps: false } },
        'km',
      ),
    ).toBe('Paces eased by 6,6% for 2.100 m altitude.');
    expect(
      german.reason(
        { code: 'START_VOLUME_RAISED', params: { fromKm: 10.35, toKm: 16.1, stated: true } },
        'km',
      ),
    ).toBe(
      'The plan starts at about 16,1 km a week instead of the 10,4 km you gave, the least your weekly runs need at a useful easy length.',
    );
  });

  it('writes the numbers and dates of a problem as the region does', () => {
    expect(
      german.problem({ code: 'altitude-range', params: { minM: 1001, maxM: 5000 } }, 'km'),
    ).toBe('Enter an elevation from 1.001 to 5.000 m.');
    expect(german.problem({ code: 'shorten-min-distance', params: { metres: 1000 } }, 'mi')).toBe(
      'Enter at least 0,7 mi.',
    );
    expect(
      german.problem({ code: 'rep-speed-step', params: { step: 0.1, unit: 'mi' } }, 'mi'),
    ).toBe('Rep speeds go in steps of 0,1 mph.');
    expect(american.problem({ code: 'plan-too-long', params: { start: '2027-11-01' } }, 'mi')).toBe(
      'The race is too far away. The earliest start that makes sense is Mon, Nov 1, 2027.',
    );
  });

  it('writes the distance in a race name as the region does', () => {
    expect(distanceNames(german.format).raceName({ distanceM: 21_082 }, 'km')).toBe('21,1 km race');
    expect(german.tuneUpName({ distanceM: 7500 }, 'km')).toBe('Tune-up 7,5 km');
  });
});

// Every marked sentence of a text, by its path, with its marks
function marksOf(entry: unknown, path = ''): [path: string, marks: string[]][] {
  if (typeof entry !== 'object' || entry === null) return [];
  if (Array.isArray(entry)) {
    const marks = entry.flatMap((part) =>
      typeof part === 'object' && part !== null && 'mark' in part ? [String(part.mark)] : [],
    );
    return marks.length > 0 ? [[path, marks.sort()]] : [];
  }
  return Object.entries(entry).flatMap(([key, value]) =>
    marksOf(value, path === '' ? key : `${path}.${key}`),
  );
}

describe('marked sentences', () => {
  // A screen draws each mark, so a language that leaves one out loses a link or a bold word
  it.each(Object.keys(LANGUAGES) as (keyof typeof LANGUAGES)[])(
    'hold the same marks in every language: %s',
    (language) => {
      expect(Object.fromEntries(marksOf(textFor(language)))).toEqual({
        'setup.race.name': ['optional'],
        'setup.race.goalTime': ['optional'],
        'setup.you.injuryNotes': ['optional'],
        'setup.fitness.longerRace': ['optional'],
        'setup.start.noStartFits': ['link'],
        'welcome.without.watch': ['strong'],
        'welcome.without.health': ['strong'],
      });
    },
  );
});
