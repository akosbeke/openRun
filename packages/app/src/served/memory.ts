import { LANGUAGE_KEY } from '../lib/language';
import type { BrowserValues } from '../lib/storage';
import { THEME_KEY } from '../lib/theme';

// All that may stay on a computer that others use too
const KEPT = [THEME_KEY, LANGUAGE_KEY];

// Values that are gone with the page
export function memoryValues(): BrowserValues {
  const values = new Map<string, string>();
  return {
    getItem: (key) => (KEPT.includes(key) ? localStorage.getItem(key) : (values.get(key) ?? null)),
    setItem(key, value) {
      if (KEPT.includes(key)) localStorage.setItem(key, value);
      else values.set(key, value);
    },
    removeItem(key) {
      if (KEPT.includes(key)) localStorage.removeItem(key);
      else values.delete(key);
    },
    keys: () => [...values.keys()],
  };
}
