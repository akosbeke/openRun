import type { Place } from './navigation';
import { parseHash } from './route';

// The screen with its session, run or step, without the date
const pageOf = (hash: string): string => JSON.stringify(parseHash(hash).route);

// Without scrolling, as each page has its own scroll
const focusOn = (el: HTMLElement) => el.focus({ preventScroll: true });

export function focusTitle() {
  const title = document.querySelector<HTMLElement>('main h1');
  if (!title) return;
  title.tabIndex = -1;
  focusOn(title);
}

// The row or panel that opened the page
const opener = (left: string): HTMLElement | undefined =>
  [...document.querySelectorAll<HTMLElement>('main a[href^="#"]')].find(
    (a) => pageOf(a.getAttribute('href') ?? '') === pageOf(left),
  );

// Moves the focus with the page: to its title, or on the way back to what opened the page left
export function focusPage({ nav, hash, left }: Pick<Place, 'nav' | 'hash' | 'left'>) {
  if (left === undefined || nav === 'tab' || pageOf(left) === pageOf(hash)) return;
  // An open sheet has the focus, or takes it next
  if (document.querySelector('.sheet-backdrop, main :focus')) return;
  const link = nav === 'pop' ? opener(left) : undefined;
  if (link) focusOn(link);
  else focusTitle();
}
