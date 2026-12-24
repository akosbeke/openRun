import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { textFor } from '@plansays/text';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ServerSync } from '../components/ServerGroup';
import type { SyncStatus } from '../lib/sync/controller';
import { TextContext } from '../lib/text';
import { SettingsServer } from './SettingsServer';

const connection = { address: 'https://run.example.com', account: 'Ana', generation: 'gen-1' };

function serverSync(status: SyncStatus | undefined): ServerSync {
  return {
    sync: status && {
      connection: () => connection,
      syncNow: vi.fn(() => Promise.resolve()),
      waiting: () => 0,
      retire: vi.fn(),
    },
    status,
    connect: vi.fn(),
    disconnect: vi.fn(() => Promise.resolve()),
    flow: () => ({
      connect: vi.fn(),
      finishChoice: vi.fn(),
      abandonChoice: vi.fn(() => Promise.resolve()),
      resumeChoice: vi.fn(() => Promise.resolve()),
    }),
  };
}

afterEach(cleanup);

describe('SettingsServer', () => {
  it('is titled Your server, goes back to Settings and has no group heading', () => {
    render(<SettingsServer date="2026-12-15" server={serverSync(undefined)} />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Your server');
    expect(screen.getByRole('link', { name: 'Back to Settings' }).getAttribute('href')).toBe(
      '#/settings?date=2026-12-15',
    );
    expect(screen.queryByRole('heading', { level: 2 })).toBeNull();
  });

  it('offers to connect a server when none is connected', () => {
    render(<SettingsServer date="2026-12-15" server={serverSync(undefined)} />);
    screen.getByText('Connect a server');
    screen.getByText('Optional. Without one, your training is kept on this phone.');
    screen.getByText(/A server you run keeps your training/);
  });

  it('shows the server, its sync status and Disconnect when connected', () => {
    render(<SettingsServer date="2026-12-15" server={serverSync({ kind: 'upToDate' })} />);
    screen.getByText('run.example.com');
    screen.getByText('Signed in as Ana');
    screen.getByText('Up to date');
    screen.getByRole('button', { name: 'Sync now' });
    screen.getByText('Disconnect');
  });

  it('speaks Hungarian, with and without a server', () => {
    const show = (status: SyncStatus | undefined) =>
      render(
        <TextContext.Provider value={textFor('hu')}>
          <SettingsServer date="2026-12-15" server={serverSync(status)} />
        </TextContext.Provider>,
      );
    show(undefined);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Saját szerver');
    screen.getByRole('link', { name: 'Vissza a beállításokhoz' });
    screen.getByText('Csatlakozás szerverhez');
    screen.getByText('Nem kötelező. Szerver nélkül ez a telefon tárolja az edzésadataidat.');
    screen.getByText(/^Ha saját szervert üzemeltetsz/);
    cleanup();

    show({ kind: 'upToDate' });
    screen.getByText('Bejelentkezve: Ana');
    screen.getByText('Naprakész');
    screen.getByRole('button', { name: 'Szinkronizálás' });
    screen.getByText('Leválasztás');
    screen.getByText(/^A Plan Says Run megnyitásakor és minden módosítás után szinkronizál\./);
  });

  it('opens a sheet from the page', () => {
    render(<SettingsServer date="2026-12-15" server={serverSync(undefined)} />);
    fireEvent.click(screen.getByText('Connect a server'));
    within(screen.getByRole('dialog', { name: 'Connect a server' })).getByText(
      'The address of your own Plan Says Run server.',
    );
  });
});
