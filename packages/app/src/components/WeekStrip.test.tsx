import { textFor } from '@plansays/text';
import { logSession } from '@plansays/engine';
import type { IsoDate, Plan, RunSession } from '@plansays/engine';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { addDays, planRange, sessionsOn } from '../lib/dates';
import { barHeight, dayLabel, sessionSeconds } from '../lib/dayState';
import type { DayContext } from '../lib/dayState';
import { fixturePlans, withActivity } from '../test/plans';
import { WeekStrip } from './WeekStrip';

const text = textFor('en');

const plan = fixturePlans.benchmark;
const sessions = plan.weeks.flatMap((w) => w.sessions);
const run = sessions.find((s): s is RunSession => s.kind === 'run');
const both = sessions.find(
  (s): s is RunSession =>
    s.kind === 'run' && sessionsOn(plan, s.date).some((o) => o.kind === 'strength'),
);
if (!run || !both) throw new Error('fixture lacks a session kind');

const MONDAY = '2026-11-23';
const THURSDAY = '2026-11-26';

const ctxOn = (today: IsoDate, over: Partial<DayContext> = {}): DayContext => ({
  plan,
  today,
  pendingIds: [],
  ...over,
});

const logged = (status: 'done' | 'skipped'): Plan =>
  logSession(
    plan,
    {
      sessionId: run.id,
      date: run.date,
      status,
      ...(status === 'skipped' && { skipReason: 'ill' as const }),
    },
    run.date,
  );

const show = (date: IsoDate, ctx: DayContext = ctxOn(THURSDAY)) => {
  const onPick = vi.fn<(date: IsoDate) => void>();
  const view = render(<WeekStrip ctx={ctx} date={date} onPick={onPick} />);
  const update = (next: IsoDate) =>
    view.rerender(<WeekStrip ctx={ctx} date={next} onPick={onPick} />);
  return { onPick, update };
};

const days = () =>
  within(screen.getByRole('group', { name: 'Week' })).getAllByRole<HTMLButtonElement>('button');

const day = (date: IsoDate, ctx: DayContext) =>
  screen.getByRole('button', { name: dayLabel(date, sessionsOn(ctx.plan, date), ctx, 'km', text) });

const bars = (button: HTMLElement) => [...button.querySelectorAll('.week-bar')];
const hasCheck = (bar: Element | undefined) => bar?.querySelector('svg') != null;

describe('WeekStrip', () => {
  it('shows Monday to Sunday, named by date, sessions and state', () => {
    const ctx = ctxOn(THURSDAY);
    show('2026-11-24', ctx);
    expect(days().map((d) => d.getAttribute('aria-label'))).toEqual(
      Array.from({ length: 7 }, (_, i) => {
        const date = addDays(MONDAY, i);
        return dayLabel(date, sessionsOn(plan, date), ctx, 'km', text);
      }),
    );
  });

  it('marks the shown day and today', () => {
    show('2026-11-24');
    expect(days().map((d) => d.getAttribute('aria-pressed') === 'true')).toEqual(
      [1, 2, 3, 4, 5, 6, 7].map((n) => n === 2),
    );
    expect(days().map((d) => d.getAttribute('aria-current'))).toEqual(
      [1, 2, 3, 4, 5, 6, 7].map((n) => (n === 4 ? 'date' : null)),
    );
  });

  it('picks a day that is pressed', () => {
    const { onPick } = show(MONDAY);
    fireEvent.click(days()[5] as HTMLElement);
    expect(onPick.mock.calls).toEqual([['2026-11-28']]);
  });

  it('draws a done run full, with a check', () => {
    const ctx = ctxOn(run.date, { plan: logged('done') });
    show(run.date, ctx);
    const [bar] = bars(day(run.date, ctx));
    expect(bar?.classList.contains('week-bar-full')).toBe(true);
    expect(hasCheck(bar)).toBe(true);
  });

  it.each([
    ['missed', plan],
    ['skipped', logged('skipped')],
  ])('draws a %s run as an outline, with no check, and names it so', (state, p) => {
    const ctx = ctxOn(addDays(run.date, 1), { plan: p });
    show(run.date, ctx);
    const [bar] = bars(day(run.date, ctx));
    expect(bar?.classList.contains('week-bar-outline')).toBe(true);
    expect(hasCheck(bar)).toBe(false);
    const name = day(run.date, ctx).getAttribute('aria-label');
    expect(name?.endsWith(`, ${state}`)).toBe(true);
  });

  it('draws a run that waits for its speeds full, with no check', () => {
    const ctx = ctxOn(addDays(run.date, 1), { pendingIds: [run.id] });
    show(run.date, ctx);
    const [bar] = bars(day(run.date, ctx));
    expect(bar?.classList.contains('week-bar-full')).toBe(true);
    expect(hasCheck(bar)).toBe(false);
  });

  it('draws the run above the strength, in effort colour and in ink', () => {
    const ctx = ctxOn(MONDAY);
    show(both.date, ctx);
    const drawn = bars(day(both.date, ctx)) as HTMLElement[];
    expect(drawn.map((b) => b.style.getPropertyValue('--bar-colour'))).toEqual([
      `var(--effort-${both.effort})`,
      'var(--ink)',
    ]);
  });

  it('draws an easy run with strides in the easy colour', () => {
    const base = fixturePlans.baseOpenEnded;
    const ctx = ctxOn('2026-12-14', { plan: base });
    show('2026-12-14', ctx);
    const [bar] = bars(day('2026-12-14', ctx)) as HTMLElement[];
    expect(bar?.style.getPropertyValue('--bar-colour')).toBe('var(--effort-2)');
  });

  it('sizes the runs by the longest one of the week, whatever the strength takes', () => {
    const ctx = ctxOn(MONDAY);
    show(both.date, ctx);
    const runs = Array.from({ length: 7 }, (_, i) => sessionsOn(plan, addDays(MONDAY, i)))
      .flat()
      .filter((s): s is RunSession => s.kind === 'run');
    const longest = Math.max(...runs.map(sessionSeconds));
    const [runBar, strengthBar] = bars(day(both.date, ctx)) as HTMLElement[];
    expect(runBar?.style.height).toBe(`${barHeight(sessionSeconds(both), longest)}px`);
    expect(strengthBar?.style.height).toBe('');
  });

  it('draws a planned hike in grey by its length, with a check once one is logged', () => {
    const HIKE_DAY = '2026-11-27';
    const hiked = withActivity(
      plan,
      { date: HIKE_DAY, type: 'hike', minutes: 180, effort: 5 },
      MONDAY,
    );
    const logged = {
      id: 'h',
      source: { bundleId: 'com.apple.health.test' },
      start: `${HIKE_DAY}T08:00:00.000Z`,
      end: `${HIKE_DAY}T11:00:00.000Z`,
      date: HIKE_DAY,
      type: 'hike',
      durationS: 10800,
    } as const;
    const longest = Math.max(
      ...Array.from({ length: 7 }, (_, i) => sessionsOn(hiked, addDays(MONDAY, i)))
        .flat()
        .filter((s) => s.kind !== 'strength')
        .map(sessionSeconds),
    );
    const ctx = ctxOn(HIKE_DAY, { plan: hiked, activities: [logged] });
    show(HIKE_DAY, ctx);
    const [bar] = bars(day(HIKE_DAY, ctx)) as HTMLElement[];
    expect(bar?.style.getPropertyValue('--bar-colour')).toBe('var(--ink-2)');
    expect(bar?.style.height).toBe(`${barHeight(180 * 60, longest)}px`);
    expect(bar?.classList.contains('week-bar-strength')).toBe(false);
    expect(hasCheck(bar)).toBe(true);
  });

  it('draws nothing on the days of a week outside the plan', () => {
    show('2026-10-07');
    expect(days()).toHaveLength(7);
    for (const d of days()) {
      expect(d.getAttribute('aria-label')).toMatch(/, outside this plan$/);
      expect(bars(d)).toHaveLength(0);
      expect(d.querySelector('.week-rest')).toBeNull();
    }
  });

  it('draws a line on a rest day of the plan', () => {
    const ctx = ctxOn(MONDAY);
    show(MONDAY, ctx);
    expect(day('2026-11-27', ctx).getAttribute('aria-label')).toBe('Friday 27 November, rest');
    expect(day('2026-11-27', ctx).querySelector('.week-rest')).toBeTruthy();
  });

  it('draws nothing on the days before a plan that starts mid-week', () => {
    const late = fixturePlans.benchmark.weeks.slice(1);
    const first = late[0];
    if (!first) throw new Error('expected a second week');
    const startDate = addDays(first.startDate, 3);
    const partial: Plan = {
      ...plan,
      weeks: [
        { ...first, startDate, sessions: first.sessions.filter((s) => s.date >= startDate) },
        ...late.slice(1),
      ],
    };
    expect(planRange(partial).start).toBe(startDate);
    show(startDate, ctxOn(startDate, { plan: partial }));
    for (const d of days().slice(0, 3)) {
      expect(d.getAttribute('aria-label')).toMatch(/, outside this plan$/);
      expect(d.querySelector('.week-rest')).toBeNull();
    }
  });
});

describe('WeekStrip by button and key', () => {
  it('goes to the same weekday of the previous and next week', () => {
    const { onPick } = show(THURSDAY);
    fireEvent.click(screen.getByRole('button', { name: 'Previous week' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next week' }));
    expect(onPick.mock.calls).toEqual([['2026-11-19'], ['2026-12-03']]);
  });

  it('goes a day back and forward with the arrow keys', () => {
    const { onPick } = show(THURSDAY);
    fireEvent.keyDown(days()[3] as HTMLElement, { key: 'ArrowLeft' });
    fireEvent.keyDown(days()[3] as HTMLElement, { key: 'ArrowRight' });
    expect(onPick.mock.calls).toEqual([['2026-11-25'], ['2026-11-27']]);
  });

  it('leaves the arrow keys of browser shortcuts alone', () => {
    const { onPick } = show(THURSDAY);
    fireEvent.keyDown(days()[3] as HTMLElement, { key: 'ArrowLeft', altKey: true });
    fireEvent.keyDown(days()[3] as HTMLElement, { key: 'ArrowLeft', metaKey: true });
    expect(onPick).not.toHaveBeenCalled();
  });

  it('keeps the focus on the shown day when an arrow key crosses into another week', () => {
    const { update } = show('2026-11-29');
    const sunday = days()[6] as HTMLElement;
    sunday.focus();
    fireEvent.keyDown(sunday, { key: 'ArrowRight' });
    update('2026-11-30');
    expect(document.activeElement).toBe(days()[0]);
  });

  it('moves the focus to the shown day when an arrow key lands on it', () => {
    show(THURSDAY);
    const wednesday = days()[2] as HTMLElement;
    wednesday.focus();
    fireEvent.keyDown(wednesday, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(days()[3]);
  });

  it('leaves the focus on a week button after an arrow key landed on the shown day', () => {
    const { update } = show(THURSDAY);
    fireEvent.keyDown(days()[2] as HTMLElement, { key: 'ArrowRight' });
    const next = screen.getByRole('button', { name: 'Next week' });
    next.focus();
    fireEvent.click(next);
    update('2026-12-03');
    expect(document.activeElement).toBe(next);
  });

  it('does not take the focus when the date changes in another way', () => {
    const { update } = show(THURSDAY);
    update('2026-12-03');
    expect(document.activeElement).toBe(document.body);
  });
});

describe('WeekStrip by swipe', () => {
  const WIDTH = 350;
  const strip = () => {
    const el = screen.getByRole('group', { name: 'Week' }).parentElement;
    if (!el) throw new Error('no scroller');
    return el;
  };
  const scrollTo = (x: number) => {
    strip().scrollLeft = x;
    fireEvent.scroll(strip());
  };
  const wait = () => act(() => vi.advanceTimersByTime(1000));
  const start = (date: IsoDate) => {
    vi.useFakeTimers();
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(WIDTH);
    return show(date);
  };
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('opens on the middle of three pages, with the other two inert', () => {
    start(THURSDAY);
    expect(strip().scrollLeft).toBe(WIDTH);
    expect([...strip().children].map((page) => page.hasAttribute('inert'))).toEqual([
      true,
      false,
      true,
    ]);
  });

  it.each([
    ['next', 2 * WIDTH, '2026-12-03'],
    ['previous', 0, '2026-11-19'],
  ])('picks the %s week once, when the scroll has settled on it', (_, x, date) => {
    const { onPick } = start(THURSDAY);
    scrollTo(x);
    expect(onPick).not.toHaveBeenCalled();
    wait();
    expect(onPick.mock.calls).toEqual([[date]]);
  });

  it('goes back to the middle with the new week, and picks nothing more', () => {
    const { onPick, update } = start(THURSDAY);
    scrollTo(2 * WIDTH);
    wait();
    update('2026-12-03');
    expect(strip().scrollLeft).toBe(WIDTH);
    fireEvent.scroll(strip());
    wait();
    expect(onPick).toHaveBeenCalledTimes(1);
  });

  it('picks nothing when the scroll rests between pages or returns', () => {
    const { onPick } = start(THURSDAY);
    scrollTo(1.6 * WIDTH);
    wait();
    scrollTo(WIDTH);
    wait();
    expect(onPick).not.toHaveBeenCalled();
  });

  it('waits for the finger to lift', () => {
    const { onPick } = start(THURSDAY);
    fireEvent.touchStart(strip(), { touches: [{ identifier: 0, target: strip() }] });
    scrollTo(2 * WIDTH);
    wait();
    expect(onPick).not.toHaveBeenCalled();
    fireEvent.touchEnd(strip());
    wait();
    expect(onPick.mock.calls).toEqual([['2026-12-03']]);
  });

  it('picks the week at once when the next swipe starts on it', () => {
    const { onPick } = start(THURSDAY);
    scrollTo(2 * WIDTH);
    fireEvent.touchStart(strip(), { touches: [{ identifier: 0, target: strip() }] });
    expect(onPick.mock.calls).toEqual([['2026-12-03']]);
  });

  it('keeps a day picked just before the swipe has settled', () => {
    const { onPick, update } = start(THURSDAY);
    scrollTo(2 * WIDTH);
    update('2026-11-27');
    wait();
    expect(onPick.mock.calls).toEqual([['2026-12-04']]);
  });

  it('goes back to the middle and picks nothing when the width changes', () => {
    let resized = () => {};
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          resized = callback;
        }
        observe() {}
        disconnect() {}
      },
    );
    const { onPick } = start(THURSDAY);
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(WIDTH / 2);
    fireEvent.scroll(strip());
    resized();
    expect(strip().scrollLeft).toBe(WIDTH / 2);
    wait();
    expect(onPick).not.toHaveBeenCalled();
  });

  it('picks nothing after it has left the screen', () => {
    vi.useFakeTimers();
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(WIDTH);
    const onPick = vi.fn();
    const { unmount } = render(<WeekStrip ctx={ctxOn(THURSDAY)} date={THURSDAY} onPick={onPick} />);
    scrollTo(2 * WIDTH);
    unmount();
    wait();
    expect(onPick).not.toHaveBeenCalled();
  });
});
