import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { App } from './App';
import { LanguageProvider } from './components/LanguageProvider';
import { readWriteStorage } from './lib/storage';
import { checkStoredFormat, secureStoredFormat } from './lib/storedFormat';

const NOTICE =
  "Plan Says Run can't save on this device right now. Changes will be lost when you close it. Free up some space, then come back.";

const CHANGED =
  "Plan Says Run was changed in another tab. Reload to see it. Changes made here can't be saved.";
const UNSAVED = "Couldn't save on this device. This change will be lost when you close the app.";

// As on an iPhone, where a write fails after the save reported success
const writeError = vi.hoisted(() => ({ report: (): void => undefined }));
vi.mock('./lib/storage', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./lib/storage')>()),
  onStorageWriteError: (listener: () => void) => {
    writeError.report = listener;
    return () => undefined;
  },
}));

// A file of its own: the state of the storage outlives a test
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const throwFull = () => {
  throw new DOMException('full', 'QuotaExceededError');
};

// Launches with no room for the format; a mile setting is refused meanwhile
async function openBlocked() {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.stubGlobal('localStorage', new Storage());
  const full = vi.spyOn(localStorage, 'setItem').mockImplementation(throwFull);
  expect(checkStoredFormat(readWriteStorage)).toBe('ok');
  await secureStoredFormat();
  window.location.hash = '#/settings';
  render(
    <LanguageProvider region="IE">
      <App />
    </LanguageProvider>,
  );
  const units = await screen.findByRole('group', { name: 'Units' });
  // At once, before a change is lost
  expect(screen.getByText(NOTICE)).toBeTruthy();
  fireEvent.click(units.querySelector('button:last-child') as Element);
  // Changes add no second notice
  expect(screen.getAllByRole('status')).toHaveLength(1);
  expect(localStorage.length).toBe(0);
  return full;
}
// The runner comes back to Plan Says Run
const comeBack = () => act(async () => void document.dispatchEvent(new Event('visibilitychange')));

it('says at launch that nothing is saved without the format, and saves once it can', async () => {
  const full = await openBlocked();
  full.mockRestore();
  await comeBack();
  await waitFor(() => expect(screen.queryByText(NOTICE)).toBeNull());
  expect(screen.queryAllByRole('status')).toHaveLength(0);
  expect({ ...localStorage }).toMatchObject({ 'plansays.format': '7', 'plansays.unit': 'mi' });
});

it('saves a language chosen meanwhile too, and leaves no notice', async () => {
  const full = await openBlocked();
  fireEvent.click(screen.getByRole('button', { name: /^Language/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Magyar' }));
  full.mockRestore();
  await comeBack();
  await waitFor(() => expect({ ...localStorage }).toMatchObject({ 'plansays.language': 'hu' }));
  await waitFor(() => expect(document.querySelector('.notice')).toBeNull());
});

it('shows no notice about a failed write once a later try saved everything', async () => {
  const full = await openBlocked();
  full.mockImplementation(() => {
    writeError.report();
    return throwFull();
  });
  await comeBack();
  expect(screen.getByText(NOTICE)).toBeTruthy();
  full.mockRestore();
  await comeBack();
  await waitFor(() => expect(screen.queryByText(NOTICE)).toBeNull());
  expect(screen.queryByText(UNSAVED)).toBeNull();
  // A write that fails later is told
  act(() => writeError.report());
  expect(screen.getByText(UNSAVED)).toBeTruthy();
});

it("keeps another tab's training and says how to see it", async () => {
  const full = await openBlocked();
  full.mockRestore();
  const saved = {
    'plansays.format': '7',
    'plansays.unit': 'km',
    'plansays.plan': 'of the other tab',
  };
  for (const [key, value] of Object.entries(saved)) localStorage.setItem(key, value);
  await comeBack();
  expect(await screen.findByText(CHANGED)).toBeTruthy();
  expect(screen.queryByText(NOTICE)).toBeNull();
  expect({ ...localStorage }).toEqual(saved);
});
