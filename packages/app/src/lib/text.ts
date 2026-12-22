import { createContext, useContext } from 'react';
import { textFor } from '@openrun/text';
import type { Text } from '@openrun/text';

// The language of the app's text
export const LANGUAGE = 'en';

export const TextContext = createContext<Text>(textFor(LANGUAGE));

export const useText = (): Text => useContext(TextContext);
