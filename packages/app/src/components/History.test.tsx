import { fireEvent, render, screen, within } from '@testing-library/react';
import { vi } from 'vitest';
import type { ChangeNote } from '@plansays/engine';
import type { HistoryEntry } from '@plansays/training';
import { fixturePlans } from '../test/plans';
import { History } from './History';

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

const show = (onUndo = vi.fn()) =>
  render(<History history={history} today="2026-12-11" onUndo={onUndo} />);

const row = (label: string) => {
  const li = screen.getByText(label).closest('li');
  if (!li) throw new Error(`no row for ${label}`);
  return li;
};

describe('History', () => {
  const focus = vi.spyOn(HTMLElement.prototype, 'focus');
  afterEach(() => {
    for (const call of focus.mock.calls)
      expect(call).toEqual([{ preventScroll: true, focusVisible: false }]);
    focus.mockClear();
  });

  it('lists changes newest first with their applied date', () => {
    show();
    const items = within(screen.getByRole('region', { name: 'History' })).getAllByRole('listitem');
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
    const { rerender } = render(<History history={[hot]} today="2026-12-11" onUndo={vi.fn()} />);
    expect(screen.getByText('Hot today: 72 °F')).toBeTruthy();
    rerender(<History history={[hot]} today="2026-12-12" onUndo={vi.fn()} />);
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

  const showOnPlan = () =>
    render(
      <main>
        <h1>Plan</h1>
        <History history={history} today="2026-12-11" onUndo={vi.fn()} />
      </main>,
    );

  it('moves the focus to the title of the page after Undo on the newest change', () => {
    showOnPlan();
    const newest = within(row('Move Long run to Sunday'));
    fireEvent.click(newest.getByRole('button', { name: 'Undo' }));
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1 }));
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
    showOnPlan();
    const oldest = within(row('Move Easy run to Friday'));
    fireEvent.click(oldest.getByRole('button', { name: 'Undo' }));
    fireEvent.click(oldest.getByRole('button', { name: 'Undo all' }));
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1 }));
  });

  it('an empty history renders nothing', () => {
    const { container } = render(<History history={[]} today="2026-12-11" onUndo={vi.fn()} />);
    expect(container.innerHTML).toBe('');
  });
});
