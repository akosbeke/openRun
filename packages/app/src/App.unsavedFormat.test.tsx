import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { App } from './App';
import { readWriteStorage } from './lib/storage';
import { checkStoredFormat, secureStoredFormat } from './lib/storedFormat';

const NOTICE =
  "openRun can't save on this device right now. Changes will be lost when you close it. Free up some space, then come back.";

// A file of its own: the state of the storage outlives a test
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('says at launch that nothing is saved without the format, and saves once it can', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.stubGlobal('localStorage', new Storage());
  const full = vi.spyOn(localStorage, 'setItem').mockImplementationOnce(() => {
    throw new DOMException('full', 'QuotaExceededError');
  });
  expect(checkStoredFormat(readWriteStorage)).toBe('ok');
  await secureStoredFormat();
  expect(full).toHaveBeenCalledOnce();

  window.location.hash = '#/settings';
  render(<App />);
  const units = await screen.findByRole('group', { name: 'Units' });
  // At once, before a change is lost
  expect(screen.getByText(NOTICE)).toBeTruthy();
  fireEvent.click(units.querySelector('button:last-child') as Element);
  // Changes add no second notice
  expect(screen.getAllByRole('status')).toHaveLength(1);
  expect(localStorage.length).toBe(0);

  // Room again when the runner comes back: the format is saved, and then the change
  act(() => void document.dispatchEvent(new Event('visibilitychange')));
  await waitFor(() => expect(screen.queryByText(NOTICE)).toBeNull());
  expect(screen.queryAllByRole('status')).toHaveLength(0);
  expect({ ...localStorage }).toMatchObject({ 'openrun.format': '5', 'openrun.unit': 'mi' });
});
