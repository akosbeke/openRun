import { createContext, useContext } from 'react';
import { textFor } from '@openrun/text';
import type { Text } from '@openrun/text';

// The language of the app's text
export const LANGUAGE = 'en';

// What the error page falls back to
export const DEFAULT_TEXT = textFor(LANGUAGE);
// Set at launch with the region of the device, which the numbers and dates follow
export const TextContext = createContext<Text>(DEFAULT_TEXT);

export const useText = (): Text => useContext(TextContext);
