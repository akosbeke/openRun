import { textFor } from '@plansays/text';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { IsoDate } from '@plansays/engine';
import {
  applyOperation,
  changeNote,
  emptyDocument,
  makeOperation,
  newChainState,
  proposalOf,
} from '@plansays/training';
import type { Operation, PlanChangeBody, TrainingDocument } from '@plansays/training';
import { vi } from 'vitest';
import type { Sync } from '../lib/sync/controller';
import type { QueueEntry } from '../lib/sync/types';
import { fixturePlans } from '../test/plans';
import { RecheckCard, RecheckPreview, heldOn } from './RecheckCard';

const text = textFor('en');

vi.mock('../lib/haptics', () => ({ tapHaptic: vi.fn() }));

const today = '2026-12-20' as IsoDate;
const make = (body: PlanChangeBody, id: string) =>
  makeOperation(
    { ...body, entry: { id, note: changeNote(body, fixturePlans.benchmark, 'km') } },
    { today, at: '2026-12-20T09:00:00.000Z' },
    [],
  );

const phone: TrainingDocument = {
  ...emptyDocument,
  chain: newChainState(fixturePlans.benchmark, 'plan-1'),
  unit: 'km',
};
// Thursday 31 Dec (800 m intervals) to Saturday 2 Jan; on the server Saturday's easy run went to
// Friday first
const heldBody = {
  op: 'moveSession',
  args: { sessionId: '2026-12-31-run-1', toDate: '2027-01-02' },
} satisfies PlanChangeBody;
const held = make(heldBody, 'e1');
const server = applyOperation(
  phone,
  make(
    { op: 'moveSession', args: { sessionId: '2027-01-02-run-1', toDate: '2027-01-01' as IsoDate } },
    'o1',
  ),
).doc;

type Fake = Pick<Sync, 'recheck' | 'applyRecheck' | 'dropRecheck'>;
// As the server answers: the plan after the change; before: the plan the phone caught up to
const fakeSync = (
  operation: Operation = held,
  before = server,
  after = applyOperation(server, operation).doc,
) => {
  const entry: QueueEntry = { id: 'q1', base: 3, operation };
  return {
    recheck: vi.fn<Fake['recheck']>(() => ({ entry, before, after })),
    applyRecheck: vi.fn<Fake['applyRecheck']>(() => Promise.resolve()),
    dropRecheck: vi.fn<Fake['dropRecheck']>(() => Promise.resolve()),
  };
};

const showPreview = (sync: Fake = fakeSync(), behind = 2, onClose = vi.fn()) => {
  render(<RecheckPreview sync={sync} behind={behind} today={today} onClose={onClose} />);
  return { sync, onClose };
};

const button = (name: string) => screen.queryByRole('button', { name });

describe('RecheckCard', () => {
  it.each([
    [
      2,
      'Your plan has changed since “Logged session”, so this change has another result now. 2 changes wait behind it.',
    ],
    [
      1,
      'Your plan has changed since “Logged session”, so this change has another result now. 1 change waits behind it.',
    ],
    [0, 'Your plan has changed since “Logged session”, so this change has another result now.'],
  ])('names the change and the %i waiting behind it', (behind, text) => {
    const onOpen = vi.fn();
    render(
      <RecheckCard change={{ op: 'logSession' }} behind={behind} today={today} onOpen={onOpen} />,
    );
    const card = screen.getByRole('region', { name: 'Check a change again' });
    expect(within(card).getByText(text)).toBeTruthy();
    fireEvent.click(within(card).getByRole('button', { name: 'Check a change again' }));
    expect(onOpen).toHaveBeenCalledOnce();
  });
});

describe('RecheckPreview', () => {
  it("the preview shows the server's result with Apply and Drop it", () => {
    showPreview();
    const expected = proposalOf(server, heldBody, { today }, []);
    const rows = screen.getAllByRole('listitem');
    expect(rows.map((row) => row.querySelector('.preview-date')?.textContent)).toEqual(
      expected.diff.days.map(
        (d) => `${text.format.date(d.date, 'weekday')} ${text.format.date(d.date, 'day')}`,
      ),
    );
    // On the phone's plan Saturday's easy run would come to Thursday; on the server's it is gone
    expect(proposalOf(phone, heldBody, { today }, []).diff.days[0]?.after).not.toEqual([]);
    expect(rows[0]?.querySelector('.preview-after')?.textContent).toBe('Rest');
    expect(
      screen.getByRole('heading', { name: 'Move 800\u00a0m intervals to Saturday' }),
    ).toBeTruthy();
    expect(
      screen.getByText(
        'Your plan changed on another device since you made this. This is what it does now.',
      ),
    ).toBeTruthy();
    expect(
      screen.getByText('2 changes made after it wait until you choose. Dropping it keeps them.'),
    ).toBeTruthy();
    expect(button('Apply')).toBeTruthy();
    expect(button('Drop it')).toBeTruthy();
    expect(button('Cancel')).toBeNull();
  });

  it('says nothing of changes behind it when none wait', () => {
    showPreview(fakeSync(), 0);
    expect(screen.queryByText(/made after it/)).toBeNull();
  });

  it('says one change waits behind it', () => {
    showPreview(fakeSync(), 1);
    expect(
      screen.getByText(
        '1 change made after it waits until you choose. Dropping it keeps that change.',
      ),
    ).toBeTruthy();
  });

  it('Apply calls applyRecheck; Drop it calls dropRecheck', async () => {
    const apply = showPreview();
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    await act(() => Promise.resolve());
    expect(apply.sync.applyRecheck).toHaveBeenCalledOnce();
    expect(apply.sync.dropRecheck).not.toHaveBeenCalled();
    expect(apply.onClose).toHaveBeenCalledOnce();

    document.body.innerHTML = '';
    const drop = showPreview();
    fireEvent.click(screen.getByRole('button', { name: 'Drop it' }));
    await act(() => Promise.resolve());
    expect(drop.sync.dropRecheck).toHaveBeenCalledOnce();
    expect(drop.sync.applyRecheck).not.toHaveBeenCalled();
    expect(drop.onClose).toHaveBeenCalledOnce();
  });

  it.each([
    [
      'Apply',
      'applyRecheck',
      "Couldn't apply the change. Try again.",
      'Could not apply the change again',
    ],
    ['Drop it', 'dropRecheck', "Couldn't drop the change. Try again.", 'Could not drop the change'],
  ] as const)(
    '%s turns both buttons off while the call runs, and stays open with the error after a failure',
    async (name, call, shown, logged) => {
      const sync = fakeSync();
      let fail: (e: Error) => void = () => undefined;
      sync[call].mockReturnValue(new Promise<void>((_, reject) => (fail = reject)));
      const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const { onClose } = showPreview(sync);

      fireEvent.click(screen.getByRole('button', { name }));
      expect((button('Apply') as HTMLButtonElement).disabled).toBe(true);
      expect((button('Drop it') as HTMLButtonElement).disabled).toBe(true);

      await act(async () => fail(new Error('disk full')));
      expect(screen.getByRole('alert').textContent).toBe(shown);
      expect((button(name) as HTMLButtonElement).disabled).toBe(false);
      expect(onClose).not.toHaveBeenCalled();
      expect(error).toHaveBeenCalledWith(logged, 'Error');
      error.mockRestore();
    },
  );

  it.each(['apply', 'drop'] as const)(
    'closes after a failed %s once the choice was recorded, leaving the error to Settings',
    async (choice) => {
      const sync = fakeSync();
      const call = choice === 'apply' ? sync.applyRecheck : sync.dropRecheck;
      // The hold is released before the sync that then fails
      call.mockImplementation(() => {
        sync.recheck.mockReturnValue(undefined);
        return Promise.reject(new Error('broken'));
      });
      const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const { onClose } = showPreview(sync);
      fireEvent.click(
        screen.getByRole('button', { name: choice === 'apply' ? 'Apply' : 'Drop it' }),
      );
      await act(() => Promise.resolve());
      expect(onClose).toHaveBeenCalledOnce();
      expect(screen.queryByRole('alert')).toBeNull();
      error.mockRestore();
    },
  );

  it('a held new plan says what it starts and offers Apply and Drop it', async () => {
    const start = makeOperation(
      {
        op: 'startPlan',
        args: { request: fixturePlans.benchmark.request, id: 'plan-2', unit: 'km' },
      },
      { today, at: '2026-12-20T09:00:00.000Z' },
      [],
    );
    const sync = fakeSync(start, server, server);
    const { onClose } = showPreview(sync, 0);
    expect(
      screen.getByText(
        'Your plan changed on another device since you made this. This is what it does now.',
      ),
    ).toBeTruthy();
    expect(
      screen.getByText(
        'This starts a new plan for a 10 km race in place of the plan on your server.',
      ),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    await act(() => Promise.resolve());
    expect(sync.applyRecheck).toHaveBeenCalledOnce();
    expect(onClose).toHaveBeenCalledOnce();
    expect(button('Drop it')).toBeTruthy();
  });

  it('offers only Drop it when the change cannot be shown on the server’s plan', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { chain, ...noPlan } = server;
    showPreview(fakeSync(held, noPlan, server));
    expect(
      screen.getByText(
        "Your plan changed on another device since you made this. This change can't be shown on your server's plan.",
      ),
    ).toBeTruthy();
    expect(button('Apply')).toBeNull();
    expect(button('Drop it')).toBeTruthy();
    expect(warn).toHaveBeenCalledWith(
      'The change cannot be previewed on the server’s plan',
      'NoPlanError',
    );
    warn.mockRestore();
  });

  it('a bug while working out the preview is thrown, not shown as a change it cannot show', () => {
    const broken = { ...held, args: undefined } as unknown as Operation;
    expect(() => heldOn(server, server, broken)).toThrow(TypeError);
  });

  it('offers only Drop it when the change on the caught-up plan is not what the server made', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    // Another device changed the plan again after the server's answer
    showPreview(fakeSync(held, phone, applyOperation(server, held).doc));
    expect(
      screen.getByText(
        "Your plan changed on another device since you made this. This change can't be shown on your server's plan.",
      ),
    ).toBeTruthy();
    expect(button('Apply')).toBeNull();
    expect(button('Drop it')).toBeTruthy();
    warn.mockRestore();
  });
});
