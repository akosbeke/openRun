import { createContext, useContext } from 'react';
import { textFor } from '@plansays/text';
import type { Text } from '@plansays/text';
import type { LanguageChoice } from './language';

// Set by LanguageProvider, with the region of the device, which the numbers and dates follow
export const TextContext = createContext<Text>(textFor('en'));

export const useText = (): Text => useContext(TextContext);

export type LanguageSetting = {
  readonly choice: LanguageChoice;
  // The language in use with the region of the device, such as "hu-HU", for the server
  readonly locale: string;
  // Returns whether the choice was kept
  choose(choice: LanguageChoice): boolean;
};

export const LanguageContext = createContext<LanguageSetting>({
  choice: 'device',
  locale: 'en',
  choose() {
    throw new Error('No LanguageProvider to choose a language in');
  },
});

export const useLanguageSetting = (): LanguageSetting => useContext(LanguageContext);
