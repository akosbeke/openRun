import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { textFor } from '@plansays/text';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConnectResult } from '../lib/sync/connect';
import { TextContext } from '../lib/text';
import { KeepWhichSheet } from './KeepWhichSheet';
import { planNamed } from '../test/plans';

const phone = {
  plan: planNamed('10K plan'),
  race: '2027-04-11' as const,
  runs: 12,
  training: true,
};
const server = {
  plan: planNamed('Half marathon'),
  race: '2027-05-02' as const,
  runs: 1,
  training: true,
  updatedAt: '2026-12-16T09:00:00Z',
};

function show(over: Partial<Parameters<typeof KeepWhichSheet>[0]> = {}) {
  const fns = {
    choose: vi.fn<(keep: 'phone' | 'server') => Promise<ConnectResult>>(() =>
      Promise.resolve({ kind: 'cancelled' }),
    ),
    onConnected: vi.fn(),
    onCancel: vi.fn(() => Promise.resolve()),
  };
  render(
    <KeepWhichSheet
      phone={phone}
      server={server}
      cancelFailed="Couldn't cancel. Try again."
      {...fns}
      {...over}
    />,
  );
  return fns;
}

const choice = (name: RegExp) => screen.getByRole<HTMLButtonElement>('button', { name });
const cancel = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Cancel' });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-16T12:00:00Z'));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  cleanup();
});

describe('KeepWhichSheet', () => {
  it('names both sides with their plan, race date and runs', () => {
    show();
    screen.getByRole('heading', { name: 'Which training to keep?' });
    screen.getByText('This phone and your server both have training. One replaces the other.');
    expect(choice(/This phone's/).textContent?.trim()).toBe(
      "This phone's 10K plan, Sun 11 Apr 2027 · 12 runsReplaces what's on the server.",
    );
    expect(choice(/The server's/).textContent?.trim()).toBe(
      "The server's Half marathon, Sun 2 May 2027 · 1 run · changed 3\u00a0hours agoReplaces what's on this phone.",
    );
    screen.getByText(
      "The one you don't keep is saved as an export file first, through the share sheet.",
    );
  });

  it('says it all in Hungarian', () => {
    render(
      <TextContext.Provider value={textFor('hu')}>
        <KeepWhichSheet
          phone={{ ...phone, plan: planNamed('Balaton') }}
          server={{ ...server, plan: planNamed('Velence') }}
          choose={vi.fn()}
          onConnected={vi.fn()}
          onCancel={vi.fn()}
          cancelFailed=""
        />
      </TextContext.Provider>,
    );
    screen.getByRole('dialog', { name: 'Melyik edzésadatokat tartod meg?' });
    screen.getByText(/^Ezen a telefonon és a szervereden is vannak edzésadatok\./);
    expect(choice(/^A telefonon lévőket/).textContent?.trim()).toBe(
      'A telefonon lévőket Balaton, 2027. ápr.\u00a011., vasárnap · 12 futásEzek felülírják a szerveren lévőket.',
    );
    expect(choice(/^A szerveren lévőket/).textContent?.trim()).toBe(
      'A szerveren lévőket Velence, 2027. máj.\u00a02., vasárnap · 1 futás · módosítva: 3\u00a0órájaEzek felülírják a telefonon lévőket.',
    );
    screen.getByText(/^Amelyiket nem tartod meg, azt előbb exportfájlba mentjük/);
    screen.getByRole('button', { name: 'Mégse' });
  });

  it('which-to-keep calls finishChoice with the picked side', async () => {
    const fns = show();
    fireEvent.click(choice(/The server's/));
    await waitFor(() => expect(fns.choose).toHaveBeenCalledWith('server'));
    fireEvent.click(choice(/This phone's/));
    await waitFor(() => expect(fns.choose).toHaveBeenLastCalledWith('phone'));
  });

  it('hands over the connected state', async () => {
    const state = {} as never;
    const fns = show({
      choose: vi.fn(() => Promise.resolve<ConnectResult>({ kind: 'connected', state })),
    });
    fireEvent.click(choice(/This phone's/));
    await waitFor(() => expect(fns.onConnected).toHaveBeenCalledWith(state));
  });

  it('shows why it failed', async () => {
    show({
      choose: vi.fn(() => Promise.resolve<ConnectResult>({ kind: 'failed', problem: 'busy' })),
    });
    fireEvent.click(choice(/This phone's/));
    await screen.findByText('Plan Says Run is already connecting. Wait for it to finish.');
  });

  it('Cancel is off while a choice runs', async () => {
    let finish: (r: ConnectResult) => void = () => undefined;
    const fns = show({ choose: vi.fn(() => new Promise<ConnectResult>((r) => (finish = r))) });
    fireEvent.click(choice(/This phone's/));
    expect(choice(/This phone's/).textContent).toContain('Working…');
    expect(cancel().disabled).toBe(true);
    expect(choice(/The server's/).disabled).toBe(true);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(fns.onCancel).not.toHaveBeenCalled();
    finish({ kind: 'cancelled' });
    await waitFor(() => expect(cancel().disabled).toBe(false));
    fireEvent.click(cancel());
    expect(fns.onCancel).toHaveBeenCalledOnce();
  });

  it('a failed Cancel says why', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    show({
      cancelFailed: "Couldn't disconnect. Try again.",
      onCancel: vi.fn(() => Promise.reject(new Error('keychain'))),
    });
    fireEvent.click(cancel());
    await screen.findByText("Couldn't disconnect. Try again.");
  });
});
