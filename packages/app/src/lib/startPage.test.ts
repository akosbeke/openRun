import { readFileSync } from 'node:fs';
import { OFFERED, textFor } from '@openrun/text';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LANGUAGE_KEY, languageOf, loadLanguage } from './language';
import { readStorage } from './storage';

// index.html before the app has loaded
const read = (file: string) => readFileSync(new URL(file, import.meta.url), 'utf8');
const page = new DOMParser().parseFromString(read('../../index.html'), 'text/html');
const script = [...page.querySelectorAll('body script:not([src])')].map((s) => s.textContent);

function open(): void {
  expect(script).toHaveLength(1);
  document.body.innerHTML = page.getElementById('splash')?.outerHTML ?? '';
  new Function(script.join())();
}
const shown = () =>
  ['p', 'button'].map((tag) => document.querySelector(`#splash-message ${tag}`)?.textContent);
const slow = () => {
  open();
  vi.advanceTimersByTime(10_000);
  return shown();
};

const ENGLISH = ['This is taking longer than usual.', 'Try again'];
const HUNGARIAN = ['Ez a szokásosnál tovább tart.', 'Újrapróbálás'];
const device = (languages: readonly string[]) =>
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(languages);

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('localStorage', new Storage());
  // index.html is the same in every build, so it knows only what a release offers
  vi.stubEnv('DEV', false);
  document.documentElement.lang = 'en';
});
afterEach(() => {
  window.openrunSplash?.ready();
  delete window.openrunSplash;
  delete window.openrunPhone;
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

it.each(OFFERED)('says what the text package says: %s', (language) => {
  const { slow: takesLong, failed, tryAgain } = textFor(language).shell.start;
  localStorage.setItem(LANGUAGE_KEY, language);
  expect(slow()).toEqual([takesLong, tryAgain]);
  window.openrunSplash?.fail();
  expect(shown()).toEqual([failed, tryAgain]);
  expect(document.documentElement.lang).toBe(language);
});

it.each([
  [undefined, ['hu-HU', 'en'], HUNGARIAN],
  [undefined, ['de-DE', 'HU_hu', 'en'], HUNGARIAN],
  [undefined, ['en-HU', 'hu'], ENGLISH],
  [undefined, ['hup', 'toString', ''], ENGLISH],
  [undefined, [], ENGLISH],
  ['en', ['hu-HU'], ENGLISH],
  ['hu', ['en-IE'], HUNGARIAN],
  // Not offered yet
  ['de', ['hu-HU'], HUNGARIAN],
  ['de', ['de-DE'], ENGLISH],
  [undefined, ['de-DE'], ENGLISH],
  // Not known to this version
  ['fr', ['hu-HU'], HUNGARIAN],
  ['HU', ['en-IE'], ENGLISH],
  ['toString', ['en-IE'], ENGLISH],
  ['', ['hu-HU'], HUNGARIAN],
])('with %j chosen on a device in %j it speaks as the app does', (chosen, languages, words) => {
  device(languages);
  if (chosen !== undefined) localStorage.setItem(LANGUAGE_KEY, chosen);
  expect(slow()).toEqual(words);
  expect(languageOf(loadLanguage(readStorage))).toBe(document.documentElement.lang);
});

it('follows the device when the storage throws', () => {
  device(['hu-HU']);
  vi.stubGlobal('localStorage', {
    getItem() {
      throw new DOMException('denied', 'SecurityError');
    },
  });
  expect(slow()).toEqual(HUNGARIAN);
});

// The web view gives only the first language of the phone, and the choice is in a file
it.each([
  [{ languages: ['de-DE', 'hu-HU'] }, HUNGARIAN],
  [{ languages: ['hu-HU'], chosen: 'en' }, ENGLISH],
  [{ languages: ['en-IE'], chosen: 'hu' }, HUNGARIAN],
  [{ languages: ['hu-HU'], chosen: 'de' }, HUNGARIAN],
])('in the iOS app it follows what the phone says: %j', (phone, words) => {
  device(['en-IE']);
  window.openrunPhone = phone;
  expect(slow()).toEqual(words);
});
