import { LANGUAGE_NAMES, OFFERED, pickLanguage } from './languages.js';
import { LANGUAGES } from './text.js';

describe('languages', () => {
  it('offers each language under its own name', () => {
    expect(OFFERED.map((language) => LANGUAGE_NAMES[language])).toEqual([
      'English',
      'Magyar',
      'Deutsch',
    ]);
    expect(Object.keys(LANGUAGES)).toEqual(OFFERED);
  });

  it.each<[readonly string[], string]>([
    [['hu'], 'hu'],
    [['hu-HU', 'en-US'], 'hu'],
    [['en-HU', 'hu-HU'], 'en'],
    [['de-DE', 'hu-RO', 'en'], 'de'],
    [['de_AT'], 'de'],
    [['fr-FR', 'hu-RO', 'de'], 'hu'],
    [['HU_hu'], 'hu'],
    [['hu-Latn-HU'], 'hu'],
    [['fr'], 'en'],
    [['hup'], 'en'],
    [['', '*'], 'en'],
    [[], 'en'],
  ])('picks for %j the first one offered: %s', (preferred, language) => {
    expect(pickLanguage(preferred)).toBe(language);
  });
});
