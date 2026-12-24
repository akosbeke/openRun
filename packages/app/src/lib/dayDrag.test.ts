import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HOLD_MS, watchDayDrag } from './dayDrag';

const DAYS = ['2026-12-01', '2026-12-02', '2026-12-03'];
const ROW_PX = 50;

let list: HTMLUListElement;
let stop: () => void;
const on = { lift: vi.fn(), over: vi.fn(), drop: vi.fn(), end: vi.fn() };

// Rows of 50 px from the middle of the window, away from the edges that scroll; the last row can't
// be dragged
const TOP = 200;
const box = (top: number, bottom: number) =>
  ({ left: 0, right: 300, top, bottom, width: 300, height: bottom - top }) as DOMRect;

beforeEach(() => {
  vi.useFakeTimers();
  list = document.createElement('ul');
  DAYS.forEach((day, i) => {
    const row = document.createElement('li');
    row.dataset['day'] = day;
    if (i < 2) row.dataset['dragId'] = `run-${i}`;
    row.innerHTML = '<a href="#/workout/x">Run</a>';
    row.getBoundingClientRect = () => box(TOP + i * ROW_PX, TOP + (i + 1) * ROW_PX);
    list.append(row);
  });
  list.getBoundingClientRect = () => box(TOP, TOP + DAYS.length * ROW_PX);
  document.body.append(list);
  stop = watchDayDrag(list, on);
});

afterEach(() => {
  stop();
  list.remove();
  vi.useRealTimers();
  vi.clearAllMocks();
});

const row = (i: number) => list.children[i] as HTMLElement;
const link = (i: number) => row(i).querySelector('a') as HTMLElement;
const middle = (i: number) => TOP + i * ROW_PX + ROW_PX / 2;

function touch(type: string, i: number, ys: number[]): boolean {
  const touches = ys.map((y, identifier) => ({ identifier, clientX: 100, clientY: y }));
  const e = new Event(type, { bubbles: true, cancelable: true });
  Object.assign(e, { touches });
  return link(i).dispatchEvent(e);
}

const mouse = (type: string, target: EventTarget, y: number, x = 100, init: MouseEventInit = {}) =>
  target.dispatchEvent(
    new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, ...init }),
  );

describe('by touch', () => {
  it('a held row follows the finger and drops on the day under it, without a click', () => {
    touch('touchstart', 0, [middle(0)]);
    expect(on.lift).not.toHaveBeenCalled();
    vi.advanceTimersByTime(HOLD_MS);
    expect(on.lift).toHaveBeenCalledExactlyOnceWith('run-0');
    // The page does not scroll
    expect(touch('touchmove', 0, [middle(1)])).toBe(false);
    expect(row(0).style.translate).toBe(`0 ${ROW_PX}px`);
    expect(on.over).toHaveBeenLastCalledWith(DAYS[1]);
    expect(touch('touchend', 0, [])).toBe(false);
    expect(on.drop).toHaveBeenCalledExactlyOnceWith('run-0', DAYS[1]);
    expect(on.end).toHaveBeenCalledOnce();
    expect(row(0).style.translate).toBe('');
  });

  it('a finger that moves first scrolls the page', () => {
    touch('touchstart', 0, [middle(0)]);
    expect(touch('touchmove', 0, [middle(0) - 20])).toBe(true);
    vi.advanceTimersByTime(HOLD_MS);
    expect(on.lift).not.toHaveBeenCalled();
  });

  it('a page that still scrolls under the finger picks nothing up', () => {
    touch('touchstart', 0, [middle(0)]);
    window.dispatchEvent(new Event('scroll'));
    vi.advanceTimersByTime(HOLD_MS);
    expect(on.lift).not.toHaveBeenCalled();
  });

  it('a tap stays a tap', () => {
    touch('touchstart', 0, [middle(0)]);
    expect(touch('touchend', 0, [])).toBe(true);
    vi.advanceTimersByTime(HOLD_MS);
    expect(on.lift).not.toHaveBeenCalled();
  });

  it('a second finger cancels', () => {
    touch('touchstart', 0, [middle(0)]);
    vi.advanceTimersByTime(HOLD_MS);
    touch('touchmove', 0, [middle(1), 400]);
    touch('touchend', 0, []);
    expect(on.end).toHaveBeenCalledOnce();
    expect(on.drop).not.toHaveBeenCalled();
  });

  it('a held link opens no menu', () => {
    const menu = () =>
      link(0).dispatchEvent(new Event('contextmenu', { bubbles: true, cancelable: true }));
    expect(menu()).toBe(true);
    touch('touchstart', 0, [middle(0)]);
    expect(menu()).toBe(false);
  });

  it('a row that cannot be dragged stays', () => {
    touch('touchstart', 2, [middle(2)]);
    vi.advanceTimersByTime(HOLD_MS);
    expect(on.lift).not.toHaveBeenCalled();
  });
});

describe('by mouse', () => {
  const click = () => mouse('click', link(0), middle(1));

  it('drags at once and swallows only the click that ends the drag', () => {
    mouse('mousedown', link(0), middle(0));
    mouse('mousemove', window, middle(1));
    expect(on.lift).toHaveBeenCalledExactlyOnceWith('run-0');
    mouse('mouseup', window, middle(1));
    expect(on.drop).toHaveBeenCalledExactlyOnceWith('run-0', DAYS[1]);
    expect(click()).toBe(false);
    vi.runOnlyPendingTimers();
    expect(click()).toBe(true);
  });

  it('a click that slips a little stays a click', () => {
    mouse('mousedown', link(0), middle(0));
    mouse('mousemove', window, middle(0) + 3);
    mouse('mouseup', window, middle(0) + 3);
    expect(on.lift).not.toHaveBeenCalled();
    expect(click()).toBe(true);
  });

  it('only the plain main button drags', () => {
    mouse('mousedown', link(0), middle(0), 100, { button: 2 });
    mouse('mousemove', window, middle(1));
    mouse('mousedown', link(0), middle(0), 100, { metaKey: true });
    mouse('mousemove', window, middle(1));
    expect(on.lift).not.toHaveBeenCalled();
  });

  it('another button does not end the drag', () => {
    mouse('mousedown', link(0), middle(0));
    mouse('mousemove', window, middle(1));
    mouse('mouseup', window, middle(1), 100, { button: 2 });
    expect(on.end).not.toHaveBeenCalled();
    mouse('mouseup', window, middle(1));
    expect(on.drop).toHaveBeenCalledOnce();
  });

  it.each([
    ['above the list', TOP - 60, 100],
    ['below the list', TOP + 3 * ROW_PX + 60, 100],
    ['beside the list', middle(1), 360],
  ])('a drop %s cancels', (_, y, x) => {
    mouse('mousedown', link(0), middle(0));
    mouse('mousemove', window, y, x);
    expect(on.over).toHaveBeenLastCalledWith(undefined);
    mouse('mouseup', window, y, x);
    expect(on.drop).not.toHaveBeenCalled();
    expect(on.end).toHaveBeenCalledOnce();
  });

  it('Escape cancels, and letting go then opens nothing', () => {
    mouse('mousedown', link(0), middle(0));
    mouse('mousemove', window, middle(1));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(on.end).toHaveBeenCalledOnce();
    mouse('mouseup', window, middle(1));
    expect(click()).toBe(false);
    expect(on.drop).not.toHaveBeenCalled();
  });
});

// Two weeks, a list each, with the title of the second between them
describe('over several lists', () => {
  const NEXT = ['2026-12-07', '2026-12-08'];
  const GAP_PX = 90;
  const nextTop = TOP + DAYS.length * ROW_PX + GAP_PX;
  const end = nextTop + NEXT.length * ROW_PX;
  let weeks: HTMLElement;

  beforeEach(() => {
    stop();
    weeks = document.createElement('div');
    const next = document.createElement('ul');
    NEXT.forEach((day, i) => {
      const li = document.createElement('li');
      li.dataset['day'] = day;
      li.dataset['dragId'] = `next-${i}`;
      li.getBoundingClientRect = () => box(nextTop + i * ROW_PX, nextTop + (i + 1) * ROW_PX);
      next.append(li);
    });
    document.body.append(weeks);
    weeks.append(list, next);
    weeks.getBoundingClientRect = () => box(TOP, end);
    stop = watchDayDrag(weeks, on);
  });
  afterEach(() => weeks.remove());

  const over = (y: number) => {
    mouse('mousemove', window, y);
    return on.over.mock.lastCall?.[0] as string | undefined;
  };

  it('finds days in several lists', () => {
    mouse('mousedown', link(0), middle(0));
    expect(over(nextTop + 5)).toBe(NEXT[0]);
    expect(over(nextTop + ROW_PX + 5)).toBe(NEXT[1]);
    expect(over(middle(2))).toBe(DAYS[2]);
    mouse('mousemove', window, nextTop + 5);
    mouse('mouseup', window, nextTop + 5);
    expect(on.drop).toHaveBeenCalledExactlyOnceWith('run-0', NEXT[0]);
  });

  it('is over no day in the gap between two weeks', () => {
    mouse('mousedown', link(0), middle(0));
    expect(over(nextTop - 5)).toBeUndefined();
    expect(over(nextTop - GAP_PX + 5)).toBeUndefined();
    mouse('mouseup', window, nextTop - 5);
    expect(on.drop).not.toHaveBeenCalled();
    expect(on.end).toHaveBeenCalledOnce();
  });

  it('keeps the margin above the first day and below the last', () => {
    mouse('mousedown', link(0), middle(0));
    expect(over(TOP - 35)).toBe(DAYS[0]);
    expect(over(TOP - 45)).toBeUndefined();
    expect(over(end + 35)).toBe(NEXT[1]);
    expect(over(end + 45)).toBeUndefined();
  });
});

describe('near an edge of the window', () => {
  let scrollBy: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    scrollBy = vi.spyOn(window, 'scrollBy').mockImplementation(() => undefined);
  });
  afterEach(() => scrollBy.mockRestore());

  const dragTo = (y: number) => {
    mouse('mousedown', link(0), middle(0));
    mouse('mousemove', window, y);
    vi.advanceTimersByTime(50);
  };

  it('scrolls while the list goes on past it', () => {
    list.getBoundingClientRect = () => box(TOP, window.innerHeight + 100);
    dragTo(window.innerHeight - 10);
    expect(scrollBy).toHaveBeenCalledWith({ top: 10, behavior: 'instant' });
  });

  it('stands still once the end of the list shows', () => {
    dragTo(window.innerHeight - 10);
    expect(scrollBy).not.toHaveBeenCalled();
  });
});

it('a row taken off the page while it is held ends the drag', () => {
  touch('touchstart', 0, [middle(0)]);
  vi.advanceTimersByTime(HOLD_MS);
  row(0).remove();
  vi.advanceTimersByTime(50);
  expect(on.end).toHaveBeenCalledOnce();
  expect(on.drop).not.toHaveBeenCalled();
});

it.each([
  ['a touch the system takes over', () => touch('touchcancel', 0, [])],
  ['a window that loses the focus', () => window.dispatchEvent(new Event('blur'))],
])('%s cancels', (_, happens) => {
  touch('touchstart', 0, [middle(0)]);
  vi.advanceTimersByTime(HOLD_MS);
  happens();
  expect(on.end).toHaveBeenCalledOnce();
  expect(on.drop).not.toHaveBeenCalled();
});

it('stops a drag when the list is no longer watched', () => {
  mouse('mousedown', link(0), middle(0));
  mouse('mousemove', window, middle(1));
  stop();
  expect(on.end).toHaveBeenCalledOnce();
});
