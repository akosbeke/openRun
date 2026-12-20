import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DisconnectSheet } from './DisconnectSheet';

function show(over: Partial<Parameters<typeof DisconnectSheet>[0]> = {}) {
  const fns = { onDisconnect: vi.fn(() => Promise.resolve()), onCancel: vi.fn() };
  render(<DisconnectSheet host="run.example.com" waiting={0} {...fns} {...over} />);
  return fns;
}

afterEach(() => {
  vi.restoreAllMocks();
  cleanup();
});

describe('DisconnectSheet', () => {
  it('says what stays where', () => {
    show();
    screen.getByRole('heading', { name: 'Disconnect from run.example.com?' });
    screen.getByText(
      'Your training stays on this phone, and changes stay here from now on. The server keeps its copy.',
    );
    screen.getByText("To remove this phone's key from the server, use your account page there.");
    expect(screen.queryByText(/reached the server/)).toBeNull();
  });

  it('disconnect warns about waiting changes', () => {
    show({ waiting: 3 });
    screen.getByText("3 changes haven't reached the server. They stay on this phone only.");
  });

  it('warns about one waiting change', () => {
    show({ waiting: 1 });
    screen.getByText("1 change hasn't reached the server. It stays on this phone only.");
  });

  it('disconnects, or cancels', async () => {
    const fns = show();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(fns.onCancel).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }));
    await waitFor(() => expect(fns.onDisconnect).toHaveBeenCalledOnce());
  });

  it('says when it could not disconnect', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    show({ onDisconnect: vi.fn(() => Promise.reject(new Error('keychain'))) });
    fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }));
    await screen.findByText("Couldn't disconnect. Try again.");
  });
});
