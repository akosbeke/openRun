import { createContext, useContext } from 'react';
import { textFor } from '@openrun/text';
import type { Text } from '@openrun/text';

// The language of the app's text
export const LANGUAGE = 'en';

// Set at launch with the region of the device, which the numbers and dates follow
export const DEFAULT_TEXT = textFor(LANGUAGE);
export const TextContext = createContext<Text>(DEFAULT_TEXT);

export const useText = (): Text => useContext(TextContext);
