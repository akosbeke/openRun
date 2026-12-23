import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { LanguageProvider } from './components/LanguageProvider';
import { LANGUAGE_KEY } from './lib/language';
import type { SetupDraft } from './lib/setup/draft';
import { DRAFT_KEY } from './lib/setup/storage';
import { UNIT_KEY } from './lib/unit';

const draft = () => JSON.parse(localStorage.getItem(DRAFT_KEY) ?? 'null') as SetupDraft;
const open = (hash: string, wiped?: 'done') => {
  window.location.hash = hash;
  render(
    <LanguageProvider region="IE">
      <App wiped={wiped} />
    </LanguageProvider>,
  );
};
const choose = (row: RegExp, option: RegExp | string) => {
  fireEvent.click(screen.getByRole('button', { name: row }));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: option }));
};

beforeEach(() => {
  vi.stubGlobal('localStorage', new Storage());
  document.documentElement.lang = 'en';
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.location.hash = '';
});

describe('the language of the app', () => {
  it('is that of the device at first, also for the page', () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['hu-HU', 'en']);
    open('#/settings');
    screen.getByRole('heading', { level: 1, name: 'Beállítások' });
    screen.getByRole('button', { name: /^Nyelv Magyar Mint a böngészőben/ });
    expect(document.documentElement.lang).toBe('hu');
    expect(localStorage.getItem(LANGUAGE_KEY)).toBeNull();
  });

  it('changes at once, with the open sheet and a notice, and is kept', () => {
    open('#/settings', 'done');
    screen.getByText('Your data is deleted from this browser.');
    choose(/^Language English Same as browser/, 'Magyar');

    screen.getByRole('dialog', { name: 'Nyelv' });
    screen.getByRole('heading', { level: 1, name: 'Beállítások' });
    screen.getByText('Az adataidat töröltük ebből a böngészőből.');
    expect(screen.queryByText('Your data is deleted from this browser.')).toBeNull();
    expect(document.documentElement.lang).toBe('hu');
    expect(localStorage.getItem(LANGUAGE_KEY)).toBe('hu');

    fireEvent.click(screen.getByRole('button', { name: 'Kész' }));
    expect(screen.getByRole('button', { name: 'Nyelv Magyar' })).toBeTruthy();
    choose(/^Nyelv/, /^Mint a böngészőben/);
    screen.getByRole('heading', { level: 1, name: 'Settings' });
    expect(document.documentElement.lang).toBe('en');
    expect(localStorage.getItem(LANGUAGE_KEY)).toBeNull();
  });

  describe('when the device is full', () => {
    const UNSAVED = /^(Nem sikerült menteni ezen az eszközön|Couldn't save on this device)/;
    // Returns what makes room again
    const fill = () => {
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      const setItem = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
        throw new DOMException('full', 'QuotaExceededError');
      });
      return () => setItem.mockRestore();
    };
    const chooseMiles = () =>
      fireEvent.click(screen.getByRole('button', { name: /^(miles|mérföld)$/ }));

    it('changes until the app closes, and says so until a later choice is kept', () => {
      open('#/settings');
      const makeRoom = fill();
      choose(/^Language/, 'Magyar');
      screen.getByRole('heading', { level: 1, name: 'Beállítások' });
      screen.getByText(UNSAVED);
      makeRoom();
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Magyar' }));
      expect(localStorage.getItem(LANGUAGE_KEY)).toBe('hu');
      expect(screen.queryByText(UNSAVED)).toBeNull();
    });

    it('still says so after another change is saved', () => {
      open('#/settings');
      const makeRoom = fill();
      choose(/^Language/, 'Magyar');
      makeRoom();
      chooseMiles();
      expect(localStorage.getItem(UNIT_KEY)).toBe('mi');
      expect(localStorage.getItem(LANGUAGE_KEY)).toBeNull();
      screen.getByText(UNSAVED);
    });

    it('still says that another change was not saved after the language is', () => {
      open('#/settings');
      const makeRoom = fill();
      chooseMiles();
      screen.getByText(UNSAVED);
      makeRoom();
      choose(/^Language/, 'Magyar');
      expect(localStorage.getItem(LANGUAGE_KEY)).toBe('hu');
      expect(localStorage.getItem(UNIT_KEY)).toBeNull();
      screen.getByText(UNSAVED);
    });
  });

  it('leaves every typed value of an open setup as it was', async () => {
    localStorage.setItem(DRAFT_KEY, JSON.stringify({ v: 1, mode: 'first', kind: 'race' }));
    open('#/setup/race');
    const type = (label: string | RegExp, value: string) =>
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    type(/^Name/, 'Balaton 7.5');
    type('Date', '2027-05-09');
    fireEvent.click(screen.getByRole('button', { name: 'Custom' }));
    type('Distance in km', '7.5');
    fireEvent.click(screen.getByRole('button', { name: 'Hilly' }));
    const typed = draft();
    expect(typed.race).toEqual({
      name: 'Balaton 7.5',
      date: '2027-05-09',
      distance: { customM: 7500 },
      elevation: 'hilly',
    });

    window.location.hash = '#/settings';
    await screen.findByRole('heading', { level: 1, name: 'Settings' });
    choose(/^Language/, 'Magyar');
    expect(draft()).toEqual(typed);
    window.location.hash = '#/setup/race';
    const field = await screen.findByLabelText<HTMLInputElement>('Táv kilométerben');
    expect(field.value).toBe('7,5');
    expect(draft()).toEqual(typed);
    fireEvent.change(field, { target: { value: '7,6' } });
    expect(draft().race?.distance).toEqual({ customM: 7600 });
  });
});
