import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConnectFlow } from '../lib/sync/appSync';
import type { SyncStatus } from '../lib/sync/controller';
import { readStorage } from '../lib/storage';
import type { SyncState } from '../lib/sync/types';
import { ServerGroup } from './ServerGroup';
import type { ServerSync } from './ServerGroup';
import { planNamed } from '../test/plans';

const connection = { address: 'https://run.example.com', account: 'Ana', generation: 'gen-1' };
const phone = { plan: planNamed('10K plan'), runs: 12, training: true };
const server = { plan: planNamed('Half marathon'), runs: 3, training: true };
const connectedState = { connection } as SyncState;

function show(status: SyncStatus | undefined, waiting = 0) {
  let reportGaps: () => void = () => undefined;
  const flow = {
    connect: vi.fn<ConnectFlow['connect']>(),
    finishChoice: vi.fn<ConnectFlow['finishChoice']>(),
    abandonChoice: vi.fn<ConnectFlow['abandonChoice']>(() => Promise.resolve()),
    resumeChoice: vi.fn<ConnectFlow['resumeChoice']>(() => Promise.resolve()),
  };
  const props: ServerSync = {
    sync: status && {
      connection: () => (status.kind === 'disconnected' ? undefined : connection),
      syncNow: vi.fn(() => Promise.resolve()),
      waiting: () => waiting,
      retire: vi.fn(),
    },
    status,
    connect: vi.fn(),
    disconnect: vi.fn(() => Promise.resolve()),
    flow: (onGaps) => {
      reportGaps = onGaps;
      return flow;
    },
  };
  const { rerender } = render(<ServerGroup server={props} />);
  return { props, flow, rerender, gaps: () => reportGaps() };
}

const group = () => {
  const panel = document.querySelector<HTMLElement>('.group');
  if (panel === null) throw new Error('No group is shown');
  return within(panel);
};
const rowText = (title: string) => group().getByText(title).closest('.row')?.textContent;
const sheet = () => within(screen.getByRole('dialog'));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-16T12:00:00Z'));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  cleanup();
});

describe('ServerGroup, not connected', () => {
  it('offers to connect a server and says what one adds', () => {
    show(undefined);
    expect(rowText('Connect a server')).toContain(
      'Optional. Without one, your training is kept on this phone.',
    );
    group().getByText(
      'A server you run keeps your training, so your AI assistant and a browser can use it too.',
    );
    expect(group().queryByText('Disconnect')).toBeNull();
  });

  it('connects: the connected state goes to sync', async () => {
    const { props, flow } = show(undefined);
    flow.connect.mockResolvedValue({ kind: 'connected', state: connectedState });
    fireEvent.click(group().getByRole('button', { name: /Connect a server/ }));
    fireEvent.change(sheet().getByLabelText('Server address'), {
      target: { value: 'https://run.example.com' },
    });
    fireEvent.click(sheet().getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(props.connect).toHaveBeenCalledWith(connectedState));
    expect(flow.connect).toHaveBeenCalledWith('https://run.example.com');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('both have training: asks which to keep; Cancel abandons the choice', async () => {
    const { props, flow } = show(undefined);
    flow.connect.mockResolvedValue({ kind: 'choose', phone, server });
    fireEvent.click(group().getByRole('button', { name: /Connect a server/ }));
    fireEvent.change(sheet().getByLabelText('Server address'), {
      target: { value: 'https://run.example.com' },
    });
    fireEvent.click(sheet().getByRole('button', { name: 'Continue' }));
    await screen.findByRole('heading', { name: 'Which training to keep?' });
    fireEvent.click(sheet().getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(flow.abandonChoice).toHaveBeenCalledOnce();
    expect(props.disconnect).not.toHaveBeenCalled();
  });

  it('both have training: a failed Cancel says so', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { flow } = show(undefined);
    flow.connect.mockResolvedValue({ kind: 'choose', phone, server });
    flow.abandonChoice.mockRejectedValueOnce(new Error('keychain'));
    fireEvent.click(group().getByRole('button', { name: /Connect a server/ }));
    fireEvent.change(sheet().getByLabelText('Server address'), {
      target: { value: 'https://run.example.com' },
    });
    fireEvent.click(sheet().getByRole('button', { name: 'Continue' }));
    await screen.findByRole('heading', { name: 'Which training to keep?' });
    fireEvent.click(sheet().getByRole('button', { name: 'Cancel' }));
    await sheet().findByText("Couldn't cancel. Try again.");
  });

  it('both have training: the picked side finishes the connect', async () => {
    const { props, flow } = show(undefined);
    flow.connect.mockResolvedValue({ kind: 'choose', phone, server });
    flow.finishChoice.mockResolvedValue({ kind: 'connected', state: connectedState });
    fireEvent.click(group().getByRole('button', { name: /Connect a server/ }));
    fireEvent.change(sheet().getByLabelText('Server address'), {
      target: { value: 'https://run.example.com' },
    });
    fireEvent.click(sheet().getByRole('button', { name: 'Continue' }));
    fireEvent.click(await screen.findByRole('button', { name: /This phone's/ }));
    await waitFor(() => expect(props.connect).toHaveBeenCalledWith(connectedState));
    expect(flow.finishChoice).toHaveBeenCalledWith('phone');
    expect(flow.resumeChoice).not.toHaveBeenCalled();
  });

  it('notes tracks missing from the export of the server’s training', async () => {
    const { gaps } = show(undefined);
    gaps();
    await screen.findByText("Some data couldn't be read and isn't in the file.");
  });
});

describe('ServerGroup, connected', () => {
  it('up to date: the account, when it last synced, and Sync now', () => {
    const { props } = show({ kind: 'upToDate', at: '2026-12-16T11:58:00Z' });
    expect(rowText('run.example.com')).toContain('Signed in as Ana');
    expect(rowText('Up to date')).toContain('Synced 2\u00a0minutes ago');
    fireEvent.click(group().getByRole('button', { name: 'Sync now' }));
    expect(props.sync?.syncNow).toHaveBeenCalledOnce();
    group().getByRole('button', { name: 'Disconnect' });
    group().getByText(
      'Syncs when Plan Says Run opens and after each change. Theme, language, text size and Watch settings stay on this phone.',
    );
  });

  it('waiting while offline: the changes are safe, and Try again', () => {
    const { props } = show({ kind: 'waiting', count: 3, offline: true });
    expect(rowText('3 changes waiting')).toContain(
      "Can't reach the server. Your changes are safe on this phone.",
    );
    fireEvent.click(group().getByRole('button', { name: 'Try again' }));
    expect(props.sync?.syncNow).toHaveBeenCalledOnce();
  });

  it('no changes waiting while offline: only that the server can’t be reached', () => {
    show({ kind: 'waiting', count: 0, offline: true });
    expect(rowText('No changes waiting')).toContain("Can't reach the server.");
    expect(rowText('No changes waiting')).not.toContain('safe');
  });

  it('one change waiting while it is sent', () => {
    show({ kind: 'waiting', count: 1, offline: false });
    group().getByText('1 change waiting');
  });

  it.each([
    [0, 'Syncing starts again once your server runs a newer Plan Says Run.'],
    [1, '1 change waits until your server runs a newer Plan Says Run.'],
    [2, '2 changes wait until your server runs a newer Plan Says Run.'],
  ])('update your server: %i', (count, text) => {
    show({ kind: 'updateServer', count });
    expect(rowText('Update your Plan Says Run server')).toContain(text);
  });

  it('update Plan Says Run', () => {
    show({ kind: 'updateApp' });
    expect(rowText('Update Plan Says Run')).toContain(
      'Your server needs a newer app. Changes wait on this phone.',
    );
  });

  it('a change too large for the server', () => {
    show({ kind: 'tooLarge' });
    expect(rowText("Can't sync a change")).toContain("It's too large for your server.");
  });

  it('broken: Try again syncs', () => {
    const { props } = show({ kind: 'broken', reason: 'invalid' });
    expect(rowText("Can't sync")).toContain(
      'Something went wrong talking to your server. Your changes stay on this phone.',
    );
    fireEvent.click(group().getByRole('button', { name: 'Try again' }));
    expect(props.sync?.syncNow).toHaveBeenCalledOnce();
  });

  it('stopped by an error on this phone: Try again syncs', () => {
    const { props } = show({ kind: 'stopped' });
    expect(rowText("Can't sync")).toContain(
      'Something went wrong syncing. Your changes stay on this phone.',
    );
    fireEvent.click(group().getByRole('button', { name: 'Try again' }));
    expect(props.sync?.syncNow).toHaveBeenCalledOnce();
  });

  it('a change waiting to be checked again', () => {
    show({ kind: 'recheck', change: { note: { kind: 'goalTime' } }, behind: 1 });
    expect(rowText('2 changes waiting')).toContain('Check a change again on Today.');
  });

  it('disconnected: the key was removed, and Connect starts from the address', async () => {
    const { props, flow } = show({ kind: 'disconnected', address: 'https://run.example.com' });
    expect(rowText('Disconnected')).toContain(
      "This phone's key was removed on the server. Your training stays here.",
    );
    flow.connect.mockResolvedValue({ kind: 'connected', state: connectedState });
    fireEvent.click(group().getByRole('button', { name: 'Connect' }));
    expect(sheet().getByLabelText<HTMLInputElement>('Server address').value).toBe(
      'https://run.example.com',
    );
    fireEvent.click(sheet().getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(props.connect).toHaveBeenCalledWith(connectedState));
  });

  it('replaced on another device: the pick resumes the choice, then finishes it', async () => {
    const { props, flow } = show({ kind: 'choose', phone, server });
    flow.finishChoice.mockResolvedValue({ kind: 'connected', state: connectedState });
    fireEvent.click(group().getByRole('button', { name: 'Choose' }));
    fireEvent.click(sheet().getByRole('button', { name: /The server's/ }));
    await waitFor(() => expect(props.connect).toHaveBeenCalledWith(connectedState));
    expect(props.sync?.retire).toHaveBeenCalledOnce();
    expect(flow.resumeChoice).toHaveBeenCalledWith(connection);
    expect(flow.finishChoice).toHaveBeenCalledWith('server');
  });

  it('replaced by an empty account elsewhere: uploads the phone’s training without asking', async () => {
    const { props, flow } = show({ kind: 'choose', phone, server: { runs: 0, training: false } });
    flow.finishChoice.mockResolvedValue({ kind: 'connected', state: connectedState });
    await waitFor(() => expect(props.connect).toHaveBeenCalledWith(connectedState));
    expect(props.sync?.retire).toHaveBeenCalledOnce();
    expect(flow.resumeChoice).toHaveBeenCalledWith(connection);
    expect(flow.finishChoice).toHaveBeenCalledWith('phone');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('replaced by an empty account: a disconnect while it uploads stays disconnected', async () => {
    let finish: (r: { kind: 'connected'; state: SyncState }) => void = () => undefined;
    const { props, flow, rerender } = show({
      kind: 'choose',
      phone,
      server: { runs: 0, training: false },
    });
    flow.finishChoice.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    await waitFor(() => expect(flow.finishChoice).toHaveBeenCalledWith('phone'));

    rerender(<ServerGroup server={{ ...props, sync: undefined, status: undefined }} />);
    finish({ kind: 'connected', state: connectedState });
    await Promise.resolve();
    await Promise.resolve();

    expect(props.connect).not.toHaveBeenCalled();
  });

  it('replaced by an account with only past plans or activities: asks which to keep', () => {
    const { props, flow } = show({ kind: 'choose', phone, server: { runs: 0, training: true } });
    expect(rowText('Which training to keep?')).toBeTruthy();
    expect(props.sync?.retire).not.toHaveBeenCalled();
    expect(flow.resumeChoice).not.toHaveBeenCalled();
    expect(flow.finishChoice).not.toHaveBeenCalled();
  });

  it('replaced on another device: Cancel disconnects', async () => {
    const { props, flow } = show({ kind: 'choose', phone, server });
    fireEvent.click(group().getByRole('button', { name: 'Choose' }));
    fireEvent.click(sheet().getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(props.disconnect).toHaveBeenCalledOnce());
    expect(flow.abandonChoice).not.toHaveBeenCalled();
  });

  it('replaced on another device: a failed Cancel says it could not disconnect', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { props } = show({ kind: 'choose', phone, server });
    vi.mocked(props.disconnect).mockRejectedValueOnce(new Error('keychain'));
    fireEvent.click(group().getByRole('button', { name: 'Choose' }));
    fireEvent.click(sheet().getByRole('button', { name: 'Cancel' }));
    await sheet().findByText("Couldn't disconnect. Try again.");
  });

  it('disconnect asks first and names the waiting changes', async () => {
    const { props } = show({ kind: 'waiting', count: 2, offline: true }, 2);
    fireEvent.click(group().getByRole('button', { name: 'Disconnect' }));
    sheet().getByRole('heading', { name: 'Disconnect from run.example.com?' });
    sheet().getByText("2 changes haven't reached the server. They stay on this phone only.");
    fireEvent.click(sheet().getByRole('button', { name: 'Disconnect' }));
    await waitFor(() => expect(props.disconnect).toHaveBeenCalledOnce());
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
});

describe('ServerGroup, while stored files cannot be read', () => {
  const NOTE = "Some stored files can't be read right now. Reopen Plan Says Run and try again.";
  const button = (name: string | RegExp) =>
    group().getByRole<HTMLButtonElement>('button', { name });
  beforeEach(() => void vi.spyOn(readStorage, 'loaded').mockReturnValue(false));

  it('connects no server', () => {
    show(undefined);
    expect(button(/Connect a server/).disabled).toBe(true);
    screen.getByText(NOTE);
  });

  it('connects no server again after a disconnect', () => {
    show({ kind: 'disconnected', address: connection.address });
    expect(button('Connect').disabled).toBe(true);
    screen.getByText(NOTE);
  });

  it('asks not which training to keep', () => {
    show({ kind: 'choose', phone, server });
    expect(button('Choose').disabled).toBe(true);
    screen.getByText(NOTE);
  });

  it('uploads nothing to an emptied account', () => {
    const { flow, props } = show({ kind: 'choose', phone, server: { runs: 0, training: false } });
    expect(flow.resumeChoice).not.toHaveBeenCalled();
    expect(props.sync?.retire).not.toHaveBeenCalled();
  });

  it('still syncs and disconnects', () => {
    show({ kind: 'upToDate' });
    expect(button('Sync now').disabled).toBe(false);
    expect(button('Disconnect').disabled).toBe(false);
  });
});
