import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  LANGUAGE_KEY,
  choosableLanguages,
  languageOf,
  loadLanguage,
  saveLanguage,
  storedLanguage,
} from './language';
import { readStorage, writeStorage } from './storage';

const deviceList = (list: readonly string[]) =>
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(list);

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  localStorage.clear();
  delete window.openrunPhone;
});

it.each([
  [['hu-HU', 'en'], 'hu'],
  [['de-DE', 'hu'], 'hu'],
  [['en-IE', 'hu'], 'en'],
  [['fr-FR'], 'en'],
  [[], 'en'],
])('takes the first language of the device that openRun has: %j', (list, language) => {
  deviceList(list);
  expect(languageOf('device')).toBe(language);
});

// The web view gives only the first language of the phone
it('takes the languages of the phone from the iOS app', () => {
  deviceList(['de-DE']);
  window.openrunPhone = { languages: ['de-DE', 'hu-HU'], chosen: 'en' };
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

describe('a language that is not reviewed yet', () => {
  it('is not used in a release build, which keeps the stored choice', () => {
    vi.stubEnv('DEV', false);
    deviceList(['de-DE', 'hu']);
    localStorage.setItem(LANGUAGE_KEY, 'de');
    expect(loadLanguage(readStorage)).toBe('device');
    expect(languageOf(loadLanguage(readStorage))).toBe('hu');
    expect(storedLanguage(readStorage)).toBe('de');
    expect(localStorage.getItem(LANGUAGE_KEY)).toBe('de');
    expect(choosableLanguages()).toEqual(['en', 'hu']);
  });

  it('can be chosen in a development build, and is never taken from the device', () => {
    deviceList(['de-DE', 'hu']);
    expect(languageOf('device')).toBe('hu');
    localStorage.setItem(LANGUAGE_KEY, 'de');
    expect(languageOf(loadLanguage(readStorage))).toBe('de');
    expect(choosableLanguages()).toEqual(['en', 'hu', 'de']);
  });
});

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
