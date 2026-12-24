import type { IsoDate } from '@plansays/engine';

const ROW_PX = 50;

// Gives the days of the weeks on the page rows of 50 px, as jsdom has no layout. at: the middle of a
// day's first row
export function layOutRows() {
  const rows = [...document.querySelectorAll<HTMLElement>('[data-day]')];
  const box = (top: number, bottom: number) => ({ left: 0, right: 300, top, bottom }) as DOMRect;
  rows.forEach((r, i) => (r.getBoundingClientRect = () => box(i * ROW_PX, (i + 1) * ROW_PX)));
  const weeks = document.querySelector<HTMLElement>('.plan-weeks');
  if (!weeks) throw new Error('no weeks on the page');
  weeks.getBoundingClientRect = () => box(0, rows.length * ROW_PX);
  const at = (day: IsoDate) => {
    const row = rows.findIndex((r) => r.dataset['day'] === day);
    if (row < 0) throw new Error(`no row on ${day}`);
    return { clientX: 100, clientY: (row + 0.5) * ROW_PX };
  };
  return { rows, at };
}
