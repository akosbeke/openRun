import { afterEach, expect, it, vi } from 'vitest';
import { LANGUAGE_KEY, languageOf, loadLanguage, saveLanguage } from './language';
import { readStorage, writeStorage } from './storage';

const deviceList = (list: readonly string[]) =>
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(list);

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  delete window.plansaysPhone;
});

it.each([
  [['hu-HU', 'en'], 'hu'],
  [['de-DE', 'hu'], 'de'],
  [['fr-FR', 'hu'], 'hu'],
  [['en-IE', 'hu'], 'en'],
  [['fr-FR'], 'en'],
  [[], 'en'],
])('takes the first language of the device that Plan Says Run has: %j', (list, language) => {
  deviceList(list);
  expect(languageOf('device')).toBe(language);
});

// The web view gives only the first language of the phone
it('takes the languages of the phone from the iOS app', () => {
  deviceList(['fr-FR']);
  window.plansaysPhone = { languages: ['fr-FR', 'hu-HU'], chosen: 'en' };
  expect(languageOf('device')).toBe('hu');
});

it('a chosen language wins over those of the device', () => {
  deviceList(['hu-HU']);
  expect(languageOf('en')).toBe('en');
  deviceList(['en-IE']);
  expect(languageOf('hu')).toBe('hu');
});

it('keeps a choice, and forgets it when the device decides again', () => {
  expect(loadLanguage(readStorage)).toBe('device');
  expect(saveLanguage(writeStorage, 'hu')).toBe(true);
  expect(localStorage.getItem(LANGUAGE_KEY)).toBe('hu');
  expect(loadLanguage(readStorage)).toBe('hu');
  expect(saveLanguage(writeStorage, 'device')).toBe(true);
  expect(localStorage.getItem(LANGUAGE_KEY)).toBeNull();
});

it.each(['fr', 'HU', 'device', 'toString', ''])(
  'follows the device when "%s" is stored, which this version does not know',
  (stored) => {
    localStorage.setItem(LANGUAGE_KEY, stored);
    expect(loadLanguage(readStorage)).toBe('device');
  },
);

it('follows the device when the storage cannot be read, and says when it cannot be written', () => {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const denied = () => {
    throw new DOMException('denied', 'SecurityError');
  };
  vi.stubGlobal('localStorage', { getItem: denied, setItem: denied, removeItem: denied });
  deviceList(['hu-HU']);
  expect(languageOf(loadLanguage(readStorage))).toBe('hu');
  expect(saveLanguage(writeStorage, 'en')).toBe(false);
  expect(saveLanguage(writeStorage, 'device')).toBe(false);
});
