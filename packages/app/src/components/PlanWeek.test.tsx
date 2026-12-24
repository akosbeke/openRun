import { fireEvent, render, screen, within } from '@testing-library/react';
import { InvalidRequestError, generatePlan, logSession } from '@plansays/engine';
import { useState } from 'react';
import { vi } from 'vitest';
import type { Plan } from '@plansays/engine';
import type { Propose } from '../lib/planStore';
import { layOutRows } from '../test/layOutRows';
import { fixturePlans } from '../test/plans';
import { moveDays } from './MoveSheet';
import { PlanWeek } from './PlanWeek';

vi.mock('./MoveSheet', async (load) => {
  const actual = await load<typeof import('./MoveSheet')>();
  return { ...actual, moveDays: vi.fn(actual.moveDays) };
});

const { benchmark, marathon315 } = fixturePlans;
const TODAY = '2026-12-08';
const ALL_WEEKS = '#/weeks?date=2026-12-08';

const planWeek = (
  index: number,
  {
    plan = benchmark,
    onWeek = vi.fn(),
    propose = vi.fn(),
  }: { plan?: Plan; onWeek?: (index: number) => void; propose?: Propose } = {},
) => {
  const week = plan.weeks.find((w) => w.index === index);
  if (!week) throw new Error(`no week ${index}`);
  return (
    <PlanWeek
      plan={plan}
      week={week}
      ctx={{ plan, today: TODAY, pendingIds: [] }}
      activities={[]}
      href={(id) => `#/workout/${id}`}
      drag={{ plan, propose }}
      onWeek={onWeek}
      allWeeks={ALL_WEEKS}
    />
  );
};
const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
const head = () => screen.getByRole('heading', { level: 2 }).parentElement;
const rows = () => [...document.querySelectorAll<HTMLElement>('[data-day]')];

describe('PlanWeek', () => {
  it('has the days of one week, with its volume in the line under the title', () => {
    const [run] = benchmark.weeks[2]?.sessions ?? [];
    if (!run) throw new Error('expected a run');
    const plan = logSession(
      benchmark,
      { sessionId: run.id, date: run.date, status: 'done' },
      run.date,
    );
    render(planWeek(3, { plan }));
    expect(head()?.textContent).toMatch(/^Week 37–13 Dec · Build · 12\.5 of 36\.9\u00a0km$/);
    expect(new Set(rows().map((r) => r.dataset['day'])).size).toBe(7);
    expect(rows()[0]?.dataset['day']).toBe('2026-12-07');
  });

  it('goes to the week before and after', () => {
    const onWeek = vi.fn();
    render(planWeek(3, { onWeek }));
    fireEvent.click(button('Previous week'));
    fireEvent.click(button('Next week'));
    expect(onWeek.mock.calls).toEqual([[2], [4]]);
  });

  it.each([
    ['first', 1, benchmark, true, false],
    ['last', 9, benchmark, false, true],
    ['lead-in', 0, generatePlan({ ...marathon315.request, startDate: '2026-12-09' }), true, false],
  ])('stops at the %s week', (_case, index, plan, first, last) => {
    render(planWeek(index, { plan }));
    expect(button('Previous week').disabled).toBe(first);
    expect(button('Next week').disabled).toBe(last);
  });

  it('keeps the button pressed and the place that tells the week, as the week changes', () => {
    const { rerender } = render(planWeek(3));
    const next = button('Next week');
    const told = head();
    expect(told?.getAttribute('aria-live')).toBe('polite');
    next.focus();
    rerender(planWeek(4));
    expect(document.activeElement).toBe(next);
    expect(head()).toBe(told);
    expect(told?.textContent).toMatch(/^Week 4/);
  });

  // Goes to the week asked for, as Plan does
  function Weeks({ from, plan = benchmark }: { from: number; plan?: Plan }) {
    const [index, setIndex] = useState(from);
    return planWeek(index, { plan, onWeek: setIndex });
  }
  const twoWeeks = { ...benchmark, weeks: benchmark.weeks.slice(0, 2) };

  it.each([
    ['last', 'Next week', 'Previous week', 8, benchmark],
    ['first', 'Previous week', 'Next week', 2, benchmark],
    ['last of two', 'Next week', 'Previous week', 1, twoWeeks],
  ])('moves the focus to the other button at the %s week', (_case, name, other, from, plan) => {
    render(<Weeks from={from} plan={plan} />);
    const focus = vi.spyOn(button(other), 'focus');
    button(name).focus();
    fireEvent.click(button(name));
    expect(button(name).disabled).toBe(true);
    expect(document.activeElement).toBe(button(other));
    // Without a scroll, and with the ring only after a key
    expect(focus.mock.calls).toEqual([[{ preventScroll: true, focusVisible: false }]]);
  });

  it('keeps the focus on the button while there are more weeks', () => {
    render(<Weeks from={3} />);
    button('Next week').focus();
    fireEvent.click(button('Next week'));
    expect(document.activeElement).toBe(button('Next week'));
  });

  it('says why a move is refused until another week is shown', async () => {
    const propose = vi.fn(() => {
      throw new InvalidRequestError('toDate', 'other week', { code: 'move-other-week' });
    });
    const { rerender } = render(planWeek(3, { propose }));
    const { at } = layOutRows();
    fireEvent.mouseDown(
      document.querySelector('[data-day="2026-12-08"] a') as Element,
      at('2026-12-08'),
    );
    fireEvent.mouseMove(window, at('2026-12-09'));
    fireEvent.mouseUp(window, at('2026-12-09'));
    expect(screen.getByRole('alert')).toBeTruthy();
    // A drop swallows the click that follows it, until the next task
    await new Promise((resolve) => setTimeout(resolve));
    rerender(planWeek(4, { propose }));
    expect(screen.queryByRole('alert')).toBeNull();
    rerender(planWeek(3, { propose }));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('opens all weeks from a button under its days', () => {
    render(planWeek(3));
    const link = screen.getByRole('link', { name: 'All weeks' });
    expect(link.getAttribute('href')).toBe(ALL_WEEKS);
    const days = screen.getByRole('list', { name: 'Week 3 days' });
    expect(days.compareDocumentPosition(link)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('works out the days to drag to for its own week only', () => {
    vi.mocked(moveDays).mockClear();
    const { rerender } = render(planWeek(3));
    rerender(planWeek(4));
    const asked = vi.mocked(moveDays).mock.calls.map(([, { date }]) => date);
    expect(asked[0]).toBe('2026-12-07');
    expect(asked.every((date) => date <= '2026-12-20')).toBe(true);
  });

  it('still drags after the week changed', () => {
    const propose = vi.fn();
    const { rerender } = render(planWeek(3, { propose }));
    rerender(planWeek(4, { propose }));
    const { at } = layOutRows();
    const from = rows().find((r) => r.dataset['day'] === '2026-12-15') as HTMLElement;
    fireEvent.mouseDown(within(from).getByRole('link'), at('2026-12-15'));
    fireEvent.mouseMove(window, at('2026-12-16'));
    fireEvent.mouseUp(window, at('2026-12-16'));
    expect(propose).toHaveBeenCalledExactlyOnceWith({
      op: 'moveSession',
      args: { sessionId: '2026-12-15-run-1', toDate: '2026-12-16' },
    });
  });
});
