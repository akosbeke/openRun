import { createContext, useContext } from 'react';
import { textFor } from '@openrun/text';
import type { Text } from '@openrun/text';
import type { LanguageChoice } from './language';

// Set by LanguageProvider, with the region of the device, which the numbers and dates follow
export const TextContext = createContext<Text>(textFor('en'));

export const useText = (): Text => useContext(TextContext);

export type LanguageSetting = {
  readonly choice: LanguageChoice;
  // Returns whether the choice was kept
  choose(choice: LanguageChoice): boolean;
};

export const LanguageContext = createContext<LanguageSetting>({
  choice: 'device',
  choose() {
    throw new Error('No LanguageProvider to choose a language in');
  },
});

export const useLanguageSetting = (): LanguageSetting => useContext(LanguageContext);
