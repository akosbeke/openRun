import { Capacitor } from '@capacitor/core';
import { AppSettings, type Theme } from '@plansays/capacitor-watch';
import { readStorage, writeStorage } from './storage';

export const THEME_KEY = 'plansays.theme';

export function loadTheme(storage: Pick<typeof readStorage, 'getItem'>): Theme {
  const stored = storage.getItem(THEME_KEY);
  return stored === 'light' || stored === 'dark' ? stored : 'system';
}

// Returns whether the choice was kept
export function applyTheme(
  theme: Theme,
  deps: { native: boolean; root: HTMLElement } = {
    native: Capacitor.isNativePlatform(),
    root: document.documentElement,
  },
): boolean {
  const kept =
    theme === 'system'
      ? writeStorage.removeItem(THEME_KEY)
      : writeStorage.setItem(THEME_KEY, theme);
  if (theme === 'system') delete deps.root.dataset.theme;
  else deps.root.dataset.theme = theme;
  if (deps.native) {
    AppSettings.setTheme({ theme }).catch((e: unknown) =>
      console.error('Could not set the iOS window theme', e),
    );
  }
  return kept;
}
