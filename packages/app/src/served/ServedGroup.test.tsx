import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { LanguageContext } from '../lib/text';
import type { SyncStatus } from '../lib/sync/controller';
import { ServedGroup } from './ServedGroup';

const pages = vi.hoisted(() => ({ openSignIn: vi.fn(), reloadPage: vi.fn() }));
vi.mock('./pages', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./pages')>()),
  ...pages,
}));

const syncNow = vi.fn(() => Promise.resolve());
const connection = { address: 'https://run.example.com', account: 'Ana', generation: 'gen-1' };
const show = (status: SyncStatus, unsent = 0) =>
  render(
    <LanguageContext.Provider value={{ choice: 'device', locale: 'hu-HU', choose: () => true }}>
      <ServedGroup
        sync={{ connection: () => connection, syncNow }}
        status={status}
        unsent={unsent}
      />
    </LanguageContext.Provider>,
  );

afterEach(() => vi.clearAllMocks());

it('says whose account it is, how the sync goes, and where the rest of the account is', () => {
  show({ kind: 'upToDate' });
  screen.getByRole('heading', { level: 2, name: 'Your server' });
  screen.getByText('Signed in as Ana');
  screen.getByText('Up to date');
  fireEvent.click(screen.getByRole('button', { name: 'Sync now' }));
  expect(syncNow).toHaveBeenCalledOnce();
  const link = screen.getByRole('link', { name: /^Account page/ });
  expect(link.getAttribute('href')).toBe('/account?ui_locales=hu-HU');
  expect(link.getAttribute('target')).toBeNull();
  expect(document.body.textContent).not.toMatch(/phone|Disconnect|Connect a server/);
});

it('reloads an older page', () => {
  show({ kind: 'updateApp' });
  fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
  expect(pages.reloadPage).toHaveBeenCalledOnce();
});

it('signs in again after the session ended', () => {
  show({ kind: 'disconnected', address: connection.address }, 1);
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  expect(pages.openSignIn).toHaveBeenCalledOnce();
});
