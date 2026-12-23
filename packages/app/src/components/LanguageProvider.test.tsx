import { act, cleanup, render } from '@testing-library/react';
import { use } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LANGUAGE_KEY } from '../lib/language';
import { LanguageContext } from '../lib/text';
import type { LanguageSetting } from '../lib/text';
import { LanguageProvider } from './LanguageProvider';

const setLanguage = vi.hoisted(() => vi.fn());
vi.mock('@plansays/capacitor-watch', () => ({ AppSettings: { setLanguage } }));
const native = vi.hoisted(() => ({ on: true }));
vi.mock('@capacitor/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@capacitor/core')>();
  return { ...actual, Capacitor: { ...actual.Capacitor, isNativePlatform: () => native.on } };
});

const ENGLISH = {
  language: 'en',
  missedRuns: {
    title: 'Check your run log',
    body: 'Plan Says Run may have missed runs before {time} on {day}. Check your log.',
    dayFormat: 'EEEE d MMMM',
    timeFormat: 'HH:mm',
  },
};
const HUNGARIAN = {
  language: 'hu',
  missedRuns: {
    title: 'Nézd át a naplódat',
    body: 'Lehet, hogy néhány futásod hiányzik a Plan Says Runból. Ellenőrizd a naplódat eddig az időpontig: {day}, {time}.',
    dayFormat: 'MMMM d., EEEE',
    timeFormat: 'H:mm',
  },
};

let setting: LanguageSetting | undefined;
function Page() {
  setting = use(LanguageContext);
  return null;
}
const open = () =>
  render(
    <LanguageProvider region="IE">
      <Page />
    </LanguageProvider>,
  );

beforeEach(() => {
  native.on = true;
  setLanguage.mockResolvedValue(undefined);
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.resetAllMocks();
  vi.restoreAllMocks();
});

it('gives iOS its words at the start and once after each change', () => {
  open();
  expect(setLanguage.mock.calls).toEqual([[ENGLISH]]);
  act(() => void setting?.choose('hu'));
  expect(setLanguage.mock.calls).toEqual([[ENGLISH], [{ ...HUNGARIAN, chosen: 'hu' }]]);
});

it('tells iOS that the phone decides again, also when the language stays the same', () => {
  localStorage.setItem(LANGUAGE_KEY, 'en');
  open();
  act(() => void setting?.choose('device'));
  expect(setLanguage.mock.calls).toEqual([[{ ...ENGLISH, chosen: 'en' }], [ENGLISH]]);
});

it.each([
  ['the device asks for it', undefined, ['de-DE', 'en']],
  ['it is chosen', 'de', ['en-IE']],
])('gives iOS the German words and date when %s', (_, chosen, languages) => {
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(languages);
  if (chosen) localStorage.setItem(LANGUAGE_KEY, chosen);
  open();
  expect(document.documentElement.lang).toBe('de');
  // What the server is told
  expect(setting?.locale).toBe('de-IE');
  expect(setLanguage.mock.calls).toEqual([
    [
      {
        language: 'de',
        ...(chosen && { chosen }),
        missedRuns: {
          title: 'Prüfe deine Einträge',
          body: 'Bis {day}, {time} Uhr, hat Plan Says Run vielleicht Läufe verpasst. Prüfe, ob welche fehlen.',
          dayFormat: 'EEEE, d. MMMM',
          timeFormat: 'HH:mm',
        },
      },
    ],
  ]);
});

it('logs it when iOS does not take the words', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  setLanguage.mockRejectedValue(new Error('nope'));
  open();
  await vi.waitFor(() => expect(error).toHaveBeenCalledOnce());
});

it('names the language in use with the region of the device', () => {
  open();
  expect(setting?.locale).toBe('en-IE');
  act(() => void setting?.choose('hu'));
  expect(setting?.locale).toBe('hu-IE');
  cleanup();
  render(
    <LanguageProvider region={undefined}>
      <Page />
    </LanguageProvider>,
  );
  expect(setting?.locale).toBe('hu');
});

it('gives a browser nothing', () => {
  native.on = false;
  open();
  expect(setLanguage).not.toHaveBeenCalled();
});
