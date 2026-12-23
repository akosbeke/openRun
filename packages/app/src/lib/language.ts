import { OFFERED, pickLanguage, textFor } from '@openrun/text';
import type { Language, Text } from '@openrun/text';
import { readStorage } from './storage';
import type { writeStorage } from './storage';

export const LANGUAGE_KEY = 'openrun.language';

// device: the first language of the phone or browser that openRun has
export type LanguageChoice = 'device' | Language;

export function loadLanguage(storage: Pick<typeof readStorage, 'getItem'>): LanguageChoice {
  const stored = storage.getItem(LANGUAGE_KEY);
  return OFFERED.find((language) => language === stored) ?? 'device';
}

// Returns whether the choice was kept
export function saveLanguage(storage: typeof writeStorage, choice: LanguageChoice): boolean {
  return choice === 'device'
    ? storage.removeItem(LANGUAGE_KEY)
    : storage.setItem(LANGUAGE_KEY, choice);
}

// In the iOS app navigator.languages has only the first language of the phone
const deviceLanguages = () => window.openrunPhone?.languages ?? navigator.languages;

export const languageOf = (choice: LanguageChoice): Language =>
  choice === 'device' ? pickLanguage(deviceLanguages()) : choice;

// For a page that has no text from the app
export const storedText = (): Text => textFor(languageOf(loadLanguage(readStorage)));
