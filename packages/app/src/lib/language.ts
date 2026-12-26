import { OFFERED, pickLanguage } from '@plansays/text';
import type { Language } from '@plansays/text';
import type { readStorage, writeStorage } from './storage';

export const LANGUAGE_KEY = 'plansays.language';

// device: the first language of the phone or browser that Plan Says Run has
export type LanguageChoice = 'device' | Language;

type Read = Pick<typeof readStorage, 'getItem'>;

// The choice to follow: that of the device when none is stored, or one that this version doesn't know
export function loadLanguage(storage: Read): LanguageChoice {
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
const deviceLanguages = () => window.plansaysPhone?.languages ?? navigator.languages;

export const languageOf = (choice: LanguageChoice): Language =>
  choice === 'device' ? pickLanguage(deviceLanguages()) : choice;
