import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ServerSync } from '../components/ServerGroup';
import exampleJson from '../lib/export/example-export.json';
import { runRestore } from '../lib/restore/run';
import { holdStorage } from '../lib/storage';
import type { StorageHold } from '../lib/storage';
import type { ConnectFlow } from '../lib/sync/appSync';
import type { SyncState } from '../lib/sync/types';
import { WELCOME_KEY } from '../lib/welcome';
import { Welcome } from './Welcome';
import { planNamed } from '../test/plans';

// A restore that worked holds the storage until the restart, as the real one does
let hold: StorageHold | undefined;
vi.mock('../lib/restore/run', async (original) => ({
  ...(await original<typeof import('../lib/restore/run')>()),
  runRestore: vi.fn(),
}));

const connectedState = { connection: { address: 'https://run.example.com' } } as SyncState;

function show(props: Partial<Parameters<typeof Welcome>[0]> = {}) {
  const flow = {
    connect: vi.fn<ConnectFlow['connect']>(),
    finishChoice: vi.fn<ConnectFlow['finishChoice']>(),
    abandonChoice: vi.fn<ConnectFlow['abandonChoice']>(() => Promise.resolve()),
    resumeChoice: vi.fn<ConnectFlow['resumeChoice']>(() => Promise.resolve()),
  };
  const server: ServerSync = {
    sync: undefined,
    status: undefined,
    connect: vi.fn(),
    disconnect: vi.fn(() => Promise.resolve()),
    flow: () => flow,
  };
  const handlers = {
    onAllow: vi.fn(() => Promise.resolve()),
    onNotNow: vi.fn(),
    onDone: vi.fn(),
  };
  render(
    <Welcome watchSupported permissionsAsked={false} server={server} {...handlers} {...props} />,
  );
  return { flow, server, ...handlers };
}

const heading = (name: string) => screen.findByRole('heading', { level: 1, name });
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const sheet = () => within(screen.getByRole('dialog'));
const serverPage = 'Where should your training live?';

async function toServerPage() {
  click('Continue');
  await heading(serverPage);
}

async function connectWith(flow: ReturnType<typeof show>['flow']) {
  await toServerPage();
  fireEvent.click(screen.getByRole('radio', { name: /My Plan Says Run server/ }));
  click('Continue');
  fireEvent.change(sheet().getByLabelText('Server address'), {
    target: { value: 'https://run.example.com' },
  });
  fireEvent.click(sheet().getByRole('button', { name: 'Continue' }));
  await waitFor(() => expect(flow.connect).toHaveBeenCalledWith('https://run.example.com'));
}

beforeEach(() => {
  localStorage.clear();
  vi.mocked(runRestore).mockImplementation(() => {
    hold = holdStorage();
    return Promise.resolve('restored');
  });
});
afterEach(() => {
  hold?.release();
  hold = undefined;
  cleanup();
  vi.restoreAllMocks();
});

describe('Welcome, how Plan Says Run works', () => {
  it('page 1 explains the plan, the Watch and Health', () => {
    show();
    screen.getByRole('heading', { level: 1, name: 'How Plan Says Run works' });
    screen.getByText('Three parts, and what each one needs from your iPhone.');
    screen.getByText(
      'Pick a goal and Plan Says Run builds the weeks. No plan yet? Your runs still show up.',
    );
    screen.getByText('Each run waits in the Workout app with its paces. You just press start.');
    screen.getByText(
      'Finished runs come back from Health, and your plan adjusts to how they went.',
    );
    expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      expect.stringContaining('Your plan'),
      expect.stringContaining('On your Apple Watch'),
      expect.stringContaining('Back from Apple Health'),
    ]);
    const privacy = screen.getByText(
      'Your runs stay on this phone, or on your own server. They only go anywhere else if you turn that on.',
    );
    expect(privacy.closest('.welcome-privacy')?.querySelector('svg')).toBeInstanceOf(SVGElement);
    screen.getByRole('progressbar', { name: 'Step 1 of 2' });
    screen.getByText('iOS asks next: first for the Watch, then for Health.');
    screen.getByRole('button', { name: 'Continue' });
    screen.getByRole('button', { name: 'Not now' });
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
  });

  it('without Watch support line 2 is left out', () => {
    show({ watchSupported: false });
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(screen.queryByText('On your Apple Watch')).toBeNull();
    screen.getByText('iOS asks next for Health.');
    screen.getByText('Two parts, and what each one needs from your iPhone.');
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    screen.getByText('You can still create a plan, and allow it later in Settings.');
    screen.getByText(
      'Runs you record with other apps come in through Health, ready to link to your plan.',
    );
  });

  it('Continue asks, then shows the server page', async () => {
    const { onAllow, onNotNow } = show();
    click('Continue');
    await heading(serverPage);
    expect(onAllow).toHaveBeenCalledOnce();
    expect(onNotNow).not.toHaveBeenCalled();
  });

  it('Continue shows the server page only once the asking ends', async () => {
    let answer: () => void = () => undefined;
    const onAllow = vi.fn(() => new Promise<void>((resolve) => (answer = resolve)));
    show({ onAllow });
    click('Continue');
    expect(screen.getByRole('button', { name: 'Continue' })).toHaveProperty('disabled', true);
    click('Continue');
    expect(screen.queryByRole('heading', { name: serverPage })).toBeNull();
    answer();
    await heading(serverPage);
    expect(onAllow).toHaveBeenCalledOnce();
  });

  it('Not now asks to confirm first', () => {
    const { onNotNow, onAllow } = show();
    click('Not now');
    sheet().getByRole('heading', { name: 'Continue without access?' });
    expect(sheet().getByText('Without the Watch,').closest('p')?.textContent).toBe(
      "Without the Watch, your workouts don't reach your Apple Watch.",
    );
    expect(sheet().getByText('Without Health,').closest('p')?.textContent).toBe(
      "Without Health, finished runs don't come back, so your plan can't adjust itself. You log runs by hand.",
    );
    sheet().getByText('You can still create a plan, and allow both later in Settings.');
    expect(onNotNow).not.toHaveBeenCalled();
    expect(onAllow).not.toHaveBeenCalled();
  });

  it("the confirm's Not now asks nothing and shows the server page", async () => {
    const { onNotNow, onAllow } = show();
    click('Not now');
    fireEvent.click(sheet().getByRole('button', { name: 'Not now' }));
    await heading(serverPage);
    expect(onNotNow).toHaveBeenCalledOnce();
    expect(onAllow).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it("the confirm's Allow access asks, then shows the server page", async () => {
    const { onNotNow, onAllow } = show();
    click('Not now');
    fireEvent.click(sheet().getByRole('button', { name: 'Allow access' }));
    await heading(serverPage);
    expect(onAllow).toHaveBeenCalledOnce();
    expect(onNotNow).not.toHaveBeenCalled();
  });

  it("a double tap on the confirm's Allow access asks once", async () => {
    const { onAllow } = show();
    click('Not now');
    const allow = sheet().getByRole('button', { name: 'Allow access' });
    fireEvent.click(allow, { detail: 1 });
    fireEvent.click(allow, { detail: 2 });
    await heading(serverPage);
    expect(onAllow).toHaveBeenCalledOnce();
  });

  it('closing the confirm stays on page 1', () => {
    const { onNotNow, onAllow } = show();
    click('Not now');
    fireEvent.keyDown(document, { key: 'Escape' });
    return waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
      screen.getByRole('heading', { level: 1, name: 'How Plan Says Run works' });
      expect(onNotNow).not.toHaveBeenCalled();
      expect(onAllow).not.toHaveBeenCalled();
    });
  });

  it('without Watch support the confirm leaves out the Watch line', () => {
    show({ watchSupported: false });
    click('Not now');
    expect(sheet().queryByText('Without the Watch,')).toBeNull();
    sheet().getByText('Without Health,');
  });

  it('with permissions already asked it opens on the server page', () => {
    show({ permissionsAsked: true });
    screen.getByRole('heading', { level: 1, name: serverPage });
    expect(screen.queryByText('How Plan Says Run works')).toBeNull();
  });

  it('with permissions already asked the one page shows no progress line', () => {
    show({ permissionsAsked: true });
    expect(screen.queryByRole('progressbar')).toBeNull();
  });

  it('after page 1 the server page shows step 2 of 2', async () => {
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await screen.findByRole('heading', { level: 1, name: serverPage });
    screen.getByRole('progressbar', { name: 'Step 2 of 2' });
  });
});

describe('Welcome, where your training lives', () => {
  it('the server page asks where the training lives, with This phone only chosen', () => {
    show({ permissionsAsked: true });
    screen.getByText('Your training');
    screen.getByText('You can change this later in Settings.');
    const group = within(screen.getByRole('radiogroup', { name: 'Where your training lives' }));
    const radios = group.getAllByRole('radio');
    expect(radios.map((r) => r.closest('label')?.textContent)).toEqual([
      'This phone onlyStart fresh. Your training is kept on this iPhone.',
      'My Plan Says Run serverConnect a server you run, so your training stays in sync.',
      'A file from beforeRestore an export from Plan Says Run on another phone.',
    ]);
    expect(radios.map((r) => (r as HTMLInputElement).checked)).toEqual([true, false, false]);
  });

  it('This phone only and Continue end the welcome', () => {
    const { onDone } = show({ permissionsAsked: true });
    click('Continue');
    expect(onDone).toHaveBeenCalledOnce();
  });

  it('My Plan Says Run server and Continue open the connect sheet; a connected server ends the welcome', async () => {
    const { flow, server, onDone } = show();
    flow.connect.mockResolvedValue({ kind: 'connected', state: connectedState });
    await connectWith(flow);
    await waitFor(() => expect(onDone).toHaveBeenCalledOnce());
    expect(server.connect).toHaveBeenCalledWith(connectedState);
  });

  it('a cancelled sign-in stays on the server page with the choice kept', async () => {
    const { flow, server, onDone } = show();
    flow.connect.mockResolvedValue({ kind: 'cancelled' });
    await connectWith(flow);
    fireEvent.click(sheet().getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    screen.getByRole('heading', { level: 1, name: serverPage });
    expect(screen.getByRole('radio', { name: /My Plan Says Run server/ })).toHaveProperty(
      'checked',
      true,
    );
    expect(onDone).not.toHaveBeenCalled();
    expect(server.connect).not.toHaveBeenCalled();
  });

  it('runs on both sides: asks which to keep, and the kept side ends the welcome', async () => {
    const { flow, server, onDone } = show();
    const summary = { plan: planNamed('10K plan'), runs: 2, training: true };
    flow.connect.mockResolvedValue({ kind: 'choose', phone: summary, server: summary });
    flow.finishChoice.mockResolvedValue({ kind: 'connected', state: connectedState });
    await connectWith(flow);
    fireEvent.click(await screen.findByRole('button', { name: /server's/ }));
    await waitFor(() => expect(onDone).toHaveBeenCalledOnce());
    expect(flow.finishChoice).toHaveBeenCalledWith('server');
    expect(server.connect).toHaveBeenCalledWith(connectedState);
  });

  it('A file from before and Continue open the file picker; a cancelled pick stays on the server page', () => {
    const { onDone } = show({ permissionsAsked: true });
    const picker = vi.spyOn(screen.getByLabelText('Choose a file to restore'), 'click');
    fireEvent.click(screen.getByRole('radio', { name: /A file from before/ }));
    click('Continue');
    expect(picker).toHaveBeenCalledOnce();
    screen.getByRole('heading', { level: 1, name: serverPage });
    expect(screen.getByRole('radio', { name: /A file from before/ })).toHaveProperty(
      'checked',
      true,
    );
    expect(onDone).not.toHaveBeenCalled();
  });

  it('Back on the server page returns to page 1 only when page 1 was shown', async () => {
    show();
    await toServerPage();
    click('Back');
    await heading('How Plan Says Run works');
    cleanup();
    show({ permissionsAsked: true });
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
  });

  it('restoring a file marks the welcome done before the app restarts', async () => {
    const restart = vi.fn(() => localStorage.getItem(WELCOME_KEY));
    const { onDone } = show({ permissionsAsked: true, restart });
    fireEvent.click(screen.getByRole('radio', { name: /A file from before/ }));
    fireEvent.change(screen.getByLabelText('Choose a file to restore'), {
      target: {
        files: [
          new File([JSON.stringify(exampleJson)], 'plansays.json', { type: 'application/json' }),
        ],
      },
    });
    fireEvent.click(
      await within(await screen.findByRole('dialog')).findByRole('button', { name: 'Restore' }),
    );
    await waitFor(() => expect(restart).toHaveBeenCalledOnce());
    expect(restart).toHaveReturnedWith('1');
    await act(async () => {});
    expect(localStorage.getItem(WELCOME_KEY)).toBe('1');
    expect(onDone).not.toHaveBeenCalled();
  });

  it('a failed restore leaves the welcome not done, and the server page still ends it', async () => {
    vi.mocked(runRestore).mockResolvedValue('failed');
    const restart = vi.fn();
    const { onDone } = show({ permissionsAsked: true, restart });
    fireEvent.click(screen.getByRole('radio', { name: /A file from before/ }));
    fireEvent.change(screen.getByLabelText('Choose a file to restore'), {
      target: {
        files: [
          new File([JSON.stringify(exampleJson)], 'plansays.json', { type: 'application/json' }),
        ],
      },
    });
    fireEvent.click(
      await within(await screen.findByRole('dialog')).findByRole('button', { name: 'Restore' }),
    );
    await screen.findByText("Couldn't restore. Nothing was changed.");
    expect(localStorage.getItem(WELCOME_KEY)).toBeNull();
    expect(restart).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('radio', { name: /This phone only/ }));
    click('Continue');
    expect(onDone).toHaveBeenCalledOnce();
  });
});
