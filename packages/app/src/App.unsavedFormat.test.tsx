import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { App } from './App';
import { readWriteStorage } from './lib/storage';
import { checkStoredFormat, secureStoredFormat } from './lib/storedFormat';

// A file of its own: the storage stays on hold until a restart
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('tells the runner that nothing is saved when the format could not be written', async () => {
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
  fireEvent.click(units.querySelector('button:last-child') as Element);
  expect(
    await screen.findByText(
      "Couldn't save on this device. This change will be lost when you close the app.",
    ),
  ).toBeTruthy();
  expect(localStorage.length).toBe(0);
});
