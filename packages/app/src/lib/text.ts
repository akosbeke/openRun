import { createContext, useContext } from 'react';
import { textFor } from '@openrun/text';
import type { Text } from '@openrun/text';

// The language of the app's text
export const LANGUAGE = 'en';

// Set at launch with the region of the device, which the numbers and dates follow
export const TextContext = createContext<Text>(textFor(LANGUAGE));

export const useText = (): Text => useContext(TextContext);
