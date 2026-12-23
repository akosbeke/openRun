import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const setTheme = vi.hoisted(() => vi.fn());
vi.mock('@plansays/capacitor-watch', () => ({ AppSettings: { setTheme } }));

import { THEME_KEY, applyTheme, loadTheme } from './theme';

const memoryStorage = (entries: Record<string, string> = {}) => ({
  getItem: (k: string) => entries[k] ?? null,
});

beforeEach(() => {
  localStorage.clear();
  setTheme.mockReset();
  setTheme.mockResolvedValue(undefined);
});
afterEach(() => vi.restoreAllMocks());

it('reads System when nothing is stored', () => {
  expect(loadTheme(memoryStorage())).toBe('system');
});

it('reads System for a value it does not know', () => {
  expect(loadTheme(memoryStorage({ [THEME_KEY]: 'sepia' }))).toBe('system');
});

it('Dark is kept and marks the page', () => {
  const root = document.createElement('html');
  expect(applyTheme('dark', { native: false, root })).toBe(true);
  expect(localStorage.getItem(THEME_KEY)).toBe('dark');
  expect(root.dataset.theme).toBe('dark');
  expect(setTheme).not.toHaveBeenCalled();
});

it('System forgets the choice', () => {
  const root = document.createElement('html');
  applyTheme('dark', { native: false, root });
  applyTheme('system', { native: false, root });
  expect(localStorage.getItem(THEME_KEY)).toBeNull();
  expect(root.dataset.theme).toBeUndefined();
});

it('tells the phone on iOS', () => {
  const root = document.createElement('html');
  applyTheme('light', { native: true, root });
  expect(setTheme).toHaveBeenCalledWith({ theme: 'light' });
});

it('logs when the phone refuses the theme', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  setTheme.mockRejectedValue(new Error('nope'));
  applyTheme('dark', { native: true, root: document.createElement('html') });
  await vi.waitFor(() => expect(error).toHaveBeenCalled());
});
