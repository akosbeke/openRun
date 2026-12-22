import { createContext, useContext } from 'react';
import { textFor } from '@openrun/text';
import type { Text } from '@openrun/text';

export const TextContext = createContext<Text>(textFor('en'));

export const useText = (): Text => useContext(TextContext);
