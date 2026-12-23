import { LANGUAGE_NAMES, OFFERED, pickLanguage } from '@openrun/text';
import type { Language } from '@openrun/text';
import type { readStorage, writeStorage } from './storage';

export const LANGUAGE_KEY = 'openrun.language';

// device: the first language of the phone or browser that openRun has
export type LanguageChoice = 'device' | Language;

const KNOWN = Object.keys(LANGUAGE_NAMES) as Language[];

// A development build also has the languages that no native speaker has reviewed yet
export const choosableLanguages = (): readonly Language[] =>
  import.meta.env.DEV ? KNOWN : OFFERED;

// Its own name, marked for the developer while runners can't choose it
export const choiceName = (language: Language): string =>
  OFFERED.includes(language)
    ? LANGUAGE_NAMES[language]
    : `${LANGUAGE_NAMES[language]} (not reviewed)`;

type Read = Pick<typeof readStorage, 'getItem'>;

// What was chosen, also when this build doesn't offer it, for what copies the choice
export function storedLanguage(storage: Read): LanguageChoice {
  const stored = storage.getItem(LANGUAGE_KEY);
  return KNOWN.find((language) => language === stored) ?? 'device';
}

// The choice to follow. One that this build doesn't offer stays stored for the day it does
export function loadLanguage(storage: Read): LanguageChoice {
  const stored = storedLanguage(storage);
  return choosableLanguages().find((language) => language === stored) ?? 'device';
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
