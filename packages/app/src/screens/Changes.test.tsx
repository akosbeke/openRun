import { fireEvent, render, screen, within } from '@testing-library/react';
import { vi } from 'vitest';
import type { ChangeNote } from '@plansays/engine';
import type { HistoryEntry } from '@plansays/training';
import { fixturePlans } from '../test/plans';
import { toHash } from '../lib/route';
import { Changes } from './Changes';

const entry = (id: string, note: ChangeNote, appliedAt: Date): HistoryEntry => ({
  id,
  note,
  appliedAt: appliedAt.toISOString(),
  before: fixturePlans.benchmark,
});

// Newest first, as the plan state keeps it
const history = [
  entry(
    'c',
    { kind: 'move', session: 'long-easy', fromDate: '2026-12-12', toDate: '2026-12-13' },
    new Date(2026, 11, 10, 23, 30),
  ),
  entry('b', { kind: 'raceTime', distanceM: 10_000, timeS: 2910 }, new Date(2026, 11, 8, 9, 0)),
  entry(
    'a',
    { kind: 'move', session: 'easy', fromDate: '2026-12-05', toDate: '2026-12-04' },
    new Date(2026, 11, 2, 0, 15),
  ),
];

const DATE = '2026-12-11';

const changes = (entries: readonly HistoryEntry[], today = DATE, onUndo = vi.fn()) => (
  <main>
    <Changes history={entries} date={DATE} today={today} onUndo={onUndo} />
  </main>
);

const show = (onUndo = vi.fn()) => render(changes(history, DATE, onUndo));

const title = () => screen.getByRole('heading', { level: 1, name: 'Changes' });

const row = (label: string) => {
  const li = screen.getByText(label).closest('li');
  if (!li) throw new Error(`no row for ${label}`);
  return li;
};

describe('Changes', () => {
  const focus = vi.spyOn(HTMLElement.prototype, 'focus');
  afterEach(() => {
    for (const call of focus.mock.calls)
      expect(call).toEqual([{ preventScroll: true, focusVisible: false }]);
    focus.mockClear();
  });

  it('goes back to Plan', () => {
    show();
    expect(title()).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back to Plan' }).getAttribute('href')).toBe(
      toHash({ name: 'plan' }, DATE),
    );
  });

  it('lists changes newest first with their applied date', () => {
    show();
    const items = screen.getAllByRole('listitem');
    expect(items.map((li) => li.textContent)).toEqual([
      expect.stringContaining('Move Long run to Sunday 10 Dec'),
      expect.stringContaining('Update race time: 10\u00a0km in 48:30 8 Dec'),
      expect.stringContaining('Move Easy run to Friday 2 Dec'),
    ]);
  });

  it('says today for a hot day only on that day', () => {
    const hot = entry(
      'h',
      { kind: 'hotDay', date: '2026-12-11', value: 72, unit: 'F' },
      new Date(),
    );
    const { rerender } = render(changes([hot]));
    expect(screen.getByText('Hot today: 72 °F')).toBeTruthy();
    rerender(changes([hot], '2026-12-12'));
    expect(screen.getByText('Hot on 11 Dec: 72 °F')).toBeTruthy();
  });

  it('undoing the newest change undoes it at once', () => {
    const onUndo = vi.fn();
    show(onUndo);
    fireEvent.click(within(row('Move Long run to Sunday')).getByRole('button', { name: 'Undo' }));
    expect(onUndo).toHaveBeenCalledExactlyOnceWith('c');
  });

  it('undoing an older change asks first and names how many later changes go too', () => {
    const onUndo = vi.fn();
    show(onUndo);
    const oldest = row('Move Easy run to Friday');
    fireEvent.click(within(oldest).getByRole('button', { name: 'Undo' }));
    expect(onUndo).not.toHaveBeenCalled();
    expect(within(oldest).getByText('This also undoes 2 later changes.')).toBeTruthy();
    fireEvent.click(within(oldest).getByRole('button', { name: 'Undo all' }));
    expect(onUndo).toHaveBeenCalledExactlyOnceWith('a');
  });

  it('keeping an older change closes the question without undoing', () => {
    const onUndo = vi.fn();
    show(onUndo);
    const middle = row('Update race time: 10 km in 48:30');
    fireEvent.click(within(middle).getByRole('button', { name: 'Undo' }));
    expect(within(middle).getByText('This also undoes 1 later change.')).toBeTruthy();
    fireEvent.click(within(middle).getByRole('button', { name: 'Keep' }));
    expect(screen.queryByText(/^This also undoes/)).toBeNull();
    expect(onUndo).not.toHaveBeenCalled();
  });

  it('moves the focus to the question, and back to Undo when the change is kept', () => {
    show();
    const oldest = within(row('Move Easy run to Friday'));
    const undo = oldest.getByRole('button', { name: 'Undo' });
    fireEvent.click(undo);
    expect(document.activeElement).toBe(
      oldest.getByRole('group', { name: 'This also undoes 2 later changes.' }),
    );
    fireEvent.click(oldest.getByRole('button', { name: 'Keep' }));
    expect(document.activeElement).toBe(undo);
  });

  it('moves the focus to the question of another change', () => {
    show();
    for (const [label, text] of [
      ['Move Easy run to Friday', 'This also undoes 2 later changes.'],
      ['Update race time: 10 km in 48:30', 'This also undoes 1 later change.'],
    ] as const) {
      fireEvent.click(within(row(label)).getByRole('button', { name: 'Undo' }));
      expect(document.activeElement).toBe(screen.getByRole('group', { name: text }));
    }
  });

  it('moves the focus to the title of the page after Undo on the newest change', () => {
    show();
    const newest = within(row('Move Long run to Sunday'));
    fireEvent.click(newest.getByRole('button', { name: 'Undo' }));
    expect(document.activeElement).toBe(title());
  });

  it('closes the question of another change when the newest is undone', () => {
    show();
    const undo = (label: string) =>
      fireEvent.click(within(row(label)).getByRole('button', { name: 'Undo' }));
    undo('Update race time: 10 km in 48:30');
    undo('Move Long run to Sunday');
    expect(screen.queryByText(/^This also undoes/)).toBeNull();
  });

  it('moves the focus to the title of the page after Undo all', () => {
    show();
    const oldest = within(row('Move Easy run to Friday'));
    fireEvent.click(oldest.getByRole('button', { name: 'Undo' }));
    fireEvent.click(oldest.getByRole('button', { name: 'Undo all' }));
    expect(document.activeElement).toBe(title());
  });

  it('says when nothing is left to undo, with the focus on the title', () => {
    const { rerender } = render(changes(history.slice(0, 1)));
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    rerender(changes([]));
    expect(screen.getByText('No changes to undo.')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
    expect(document.activeElement).toBe(title());
  });
});
