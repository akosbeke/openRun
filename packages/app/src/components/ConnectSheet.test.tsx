import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { emptyDocument } from '@plansays/training';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Client } from '../lib/sync/client';
import { connect } from '../lib/sync/connect';
import type { ConnectDeps, ConnectResult } from '../lib/sync/connect';
import { ConnectSheet } from './ConnectSheet';

const unused = () => Promise.reject(new Error('not used'));

function show(over: Partial<Parameters<typeof ConnectSheet>[0]> = {}) {
  const fns = {
    connect: vi.fn<(a: string) => Promise<ConnectResult>>(),
    onResult: vi.fn(),
    onClose: vi.fn(),
  };
  render(<ConnectSheet {...fns} {...over} />);
  return fns;
}

const field = () => screen.getByLabelText<HTMLInputElement>('Server address');
const continueButton = () =>
  screen.getByRole<HTMLButtonElement>('button', { name: /Continue|Connecting/ });

afterEach(cleanup);

describe('ConnectSheet', () => {
  it('asks for the server address and says where the sign-in happens', () => {
    show();
    screen.getByRole('heading', { name: 'Connect a server' });
    screen.getByText('The address of your own Plan Says Run server.');
    field();
    screen.getByText(
      "You sign in on your server's own page next. Plan Says Run never sees your password.",
    );
    expect(continueButton().disabled).toBe(true);
  });

  it('starts with the address it was given', () => {
    show({ address: 'https://run.example.com' });
    expect(field().value).toBe('https://run.example.com');
  });

  it('continue with a bad address shows the error and doesn’t open sign-in', async () => {
    const plugin = {
      signIn: vi.fn(),
      getKey: vi.fn(),
      setKey: vi.fn(),
      deleteKey: vi.fn(),
    };
    const client: Client = {
      probe: () => Promise.resolve('other'),
      status: unused,
      send: unused,
      operations: unused,
      document: unused,
      track: unused,
      upload: unused,
      clear: unused,
      token: unused,
    };
    const deps: ConnectDeps = {
      client: () => client,
      plugin,
      store: { doc: () => emptyDocument },
      storage: {
        getItem: () => null,
        setItem: () => true,
        removeItem: () => true,
        loaded: () => true,
      },
      tracks: { read: () => Promise.resolve(undefined) },
      now: () => '2026-12-16T09:30:00.000Z',
      newId: () => 'state-1',
      language: () => 'en',
      exportPhone: unused,
      exportServer: unused,
      replaceAll: unused,
    };
    const { onResult } = show({ connect: (address) => connect(address, deps) });
    fireEvent.change(field(), { target: { value: 'https://not-plansays.example.com' } });
    fireEvent.click(continueButton());
    await screen.findByText(
      'No Plan Says Run server answered at this address. Check it and try again.',
    );
    expect(plugin.signIn).not.toHaveBeenCalled();
    expect(onResult).not.toHaveBeenCalled();
    expect(continueButton().disabled).toBe(false);
  });

  it('is locked and shows progress until the connect ends', async () => {
    let finish: (r: ConnectResult) => void = () => undefined;
    const fns = show({
      connect: vi.fn(() => new Promise<ConnectResult>((resolve) => (finish = resolve))),
    });
    fireEvent.change(field(), { target: { value: 'https://run.example.com' } });
    fireEvent.click(continueButton());
    expect(continueButton().textContent).toBe('Connecting…');
    expect(continueButton().disabled).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Cancel' }).disabled).toBe(true);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(fns.onClose).not.toHaveBeenCalled();
    finish({ kind: 'connected', state: {} as never });
    await waitFor(() =>
      expect(fns.onResult).toHaveBeenCalledWith({ kind: 'connected', state: {} }),
    );
  });

  it('a closed sign-in sheet leaves the sheet as it was, without an error', async () => {
    const fns = show({
      connect: vi.fn(() => Promise.resolve<ConnectResult>({ kind: 'cancelled' })),
    });
    fireEvent.change(field(), { target: { value: 'https://run.example.com' } });
    fireEvent.click(continueButton());
    await waitFor(() => expect(continueButton().textContent).toBe('Continue'));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(fns.onResult).not.toHaveBeenCalled();
  });
});
