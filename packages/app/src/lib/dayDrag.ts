import type { IsoDate } from '@plansays/engine';
import { isPlainClick } from './navigation';

// A finger that rests this long picks the row up; one that moves first scrolls the page
export const HOLD_MS = 400;
// A resting finger may shake this much. iOS starts its own scroll at 10
const SLOP_PX = 8;
const MOUSE_SLOP_PX = 6;
// A drop further than this outside the weeks cancels
const OUTSIDE_PX = 40;
// The page scrolls while the pointer is this near its top or bottom, where the tab bar lies
const EDGE_PX = { top: 80, bottom: 140 };
const SCROLL_PX_PER_FRAME = 10;

type Point = { x: number; y: number };
type Row = { day: IsoDate; top: number; bottom: number };

type Press = Point & { row: HTMLElement; id: string; touch: boolean; timer?: number };
type Lifted = Press & { at: Point; startScrollY: number; rows: Row[]; frame: number };

export type DayDragEvents = {
  lift(id: string): void;
  // undefined: on no day
  over(day: IsoDate | undefined): void;
  drop(id: string, day: IsoDate): void;
  // After a drop and after a cancel
  end(): void;
};

const pointOf = ({ clientX: x, clientY: y }: MouseEvent | Touch): Point => ({ x, y });

const movedBy = (a: Point, b: Point): number => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

// Where the days are on the page, which does not change as it scrolls
const rowsOf = (weeks: HTMLElement): Row[] =>
  [...weeks.querySelectorAll<HTMLElement>('[data-day]')].map((el) => {
    const { top, bottom } = el.getBoundingClientRect();
    return {
      day: el.dataset['day'] as IsoDate,
      top: top + window.scrollY,
      bottom: bottom + window.scrollY,
    };
  });

function dropClick() {
  const stop = (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
  };
  window.addEventListener('click', stop, { capture: true, once: true });
  // The browser sends the click, if any, right after the mouse button
  window.setTimeout(() => window.removeEventListener('click', stop, { capture: true }));
}

// Lets a row in the weeks with a data-drag-id be dragged to another row's data-day. Touch and mouse
// events, as the browser cancels pointer events once it could scroll
export function watchDayDrag(weeks: HTMLElement, on: DayDragEvents): () => void {
  let pressed: Press | undefined;
  let lifted: Lifted | undefined;

  const dayAt = ({ rows, at: { x, y } }: Lifted): IsoDate | undefined => {
    const { left, right } = weeks.getBoundingClientRect();
    const pageY = y + window.scrollY;
    const [first, last] = [rows[0], rows.at(-1)];
    if (!first || !last || x < left - OUTSIDE_PX || x > right + OUTSIDE_PX) return undefined;
    if (pageY < first.top - OUTSIDE_PX || pageY > last.bottom + OUTSIDE_PX) return undefined;
    const row = rows.find((r) => pageY < r.bottom) ?? last;
    // Between two weeks
    if (row !== first && pageY < row.top) return undefined;
    return row.day;
  };

  const follow = (drag: Lifted) => {
    const dy = drag.at.y - drag.y + window.scrollY - drag.startScrollY;
    drag.row.style.translate = `0 ${dy}px`;
    on.over(dayAt(drag));
  };

  // Only as far as the weeks reach
  const scrollAtEdge = (drag: Lifted) => {
    // Taken off the page, as when a sync moves its session; its touches no longer reach the weeks
    if (!drag.row.isConnected) return cancel();
    const { top, bottom } = weeks.getBoundingClientRect();
    const low = window.innerHeight - EDGE_PX.bottom;
    const moved = movedBy(drag, drag.at) > SLOP_PX;
    const by = !moved
      ? 0
      : drag.at.y < EDGE_PX.top && top < EDGE_PX.top
        ? -SCROLL_PX_PER_FRAME
        : drag.at.y > low && bottom > low
          ? SCROLL_PX_PER_FRAME
          : 0;
    if (by !== 0) {
      window.scrollBy({ top: by, behavior: 'instant' });
      follow(drag);
    }
    drag.frame = requestAnimationFrame(() => scrollAtEdge(drag));
  };

  const lift = (press: Press, at: Point) => {
    window.clearTimeout(press.timer);
    pressed = undefined;
    lifted = { ...press, at, startScrollY: window.scrollY, rows: rowsOf(weeks), frame: 0 };
    on.lift(press.id);
    follow(lifted);
    scrollAtEdge(lifted);
  };

  const letGo = (drops: boolean) => {
    window.clearTimeout(pressed?.timer);
    pressed = undefined;
    if (!lifted) return;
    const { row, id, frame } = lifted;
    const day = drops && row.isConnected ? dayAt(lifted) : undefined;
    lifted = undefined;
    cancelAnimationFrame(frame);
    row.style.translate = '';
    if (day !== undefined) on.drop(id, day);
    on.end();
  };
  const cancel = () => letGo(false);

  const press = (target: EventTarget | null, at: Point, touch: boolean): Press | undefined => {
    const row = target instanceof Element ? target.closest<HTMLElement>('[data-drag-id]') : null;
    const id = row?.dataset['dragId'];
    return row && id !== undefined ? { ...at, row, id, touch } : undefined;
  };

  const onTouchStart = (e: TouchEvent) => {
    cancel();
    const [finger] = e.touches;
    if (!finger || e.touches.length > 1) return;
    const next = press(e.target, pointOf(finger), true);
    if (!next) return;
    next.timer = window.setTimeout(() => lift(next, next), HOLD_MS);
    pressed = next;
  };
  const onTouchMove = (e: TouchEvent) => {
    const [finger] = e.touches;
    if (!finger) return;
    if (e.touches.length > 1) return cancel();
    if (pressed && movedBy(pressed, pointOf(finger)) > SLOP_PX) return cancel();
    if (!lifted) return;
    // The page stays where it is
    e.preventDefault();
    lifted.at = pointOf(finger);
    follow(lifted);
  };
  const onTouchEnd = (e: TouchEvent) => {
    // No click on the row
    if (lifted) e.preventDefault();
    letGo(true);
  };

  const onMouseDown = (e: MouseEvent) => {
    if (lifted || !isPlainClick(e)) return;
    pressed = press(e.target, pointOf(e), false);
  };
  const onMouseMove = (e: MouseEvent) => {
    const at = pointOf(e);
    if (pressed && !pressed.touch && movedBy(pressed, at) > MOUSE_SLOP_PX) lift(pressed, at);
    else if (lifted && !lifted.touch) {
      lifted.at = at;
      follow(lifted);
    }
  };
  const onMouseUp = (e: MouseEvent) => {
    if (e.button !== 0 || lifted?.touch || pressed?.touch) return;
    if (lifted) dropClick();
    letGo(true);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || !lifted) return;
    // The button is still down, and its click would open the row
    if (!lifted.touch) window.addEventListener('mouseup', dropClick, { once: true });
    cancel();
  };
  // A page that scrolls under a resting finger is being scrolled
  const onScroll = () => {
    if (pressed) cancel();
  };
  // A held link opens a menu of the browser, and a dragged one takes its address along
  const onContextMenu = (e: Event) => {
    if (pressed?.touch || lifted) e.preventDefault();
  };
  const onDragStart = (e: Event) => {
    if (pressed || lifted) e.preventDefault();
  };

  weeks.addEventListener('touchstart', onTouchStart, { passive: true });
  weeks.addEventListener('touchmove', onTouchMove, { passive: false });
  weeks.addEventListener('touchend', onTouchEnd);
  weeks.addEventListener('touchcancel', cancel);
  weeks.addEventListener('mousedown', onMouseDown);
  weeks.addEventListener('contextmenu', onContextMenu);
  weeks.addEventListener('dragstart', onDragStart);
  window.addEventListener('mousemove', onMouseMove);
  window.addEventListener('mouseup', onMouseUp);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('blur', cancel);
  return () => {
    cancel();
    weeks.removeEventListener('touchstart', onTouchStart);
    weeks.removeEventListener('touchmove', onTouchMove);
    weeks.removeEventListener('touchend', onTouchEnd);
    weeks.removeEventListener('touchcancel', cancel);
    weeks.removeEventListener('mousedown', onMouseDown);
    weeks.removeEventListener('contextmenu', onContextMenu);
    weeks.removeEventListener('dragstart', onDragStart);
    window.removeEventListener('mousemove', onMouseMove);
    window.removeEventListener('mouseup', onMouseUp);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('scroll', onScroll);
    window.removeEventListener('blur', cancel);
  };
}
