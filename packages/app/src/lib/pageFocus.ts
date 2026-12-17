import type { Place } from './navigation';
import { parseHash } from './route';

// The screen with its session, run or step, without the date
const pageOf = (hash: string): string => JSON.stringify(parseHash(hash).route);

// Without scrolling, as each page has its own scroll
export const focusOn = (el: HTMLElement) => el.focus({ preventScroll: true });

export function focusTitle() {
  const title = document.querySelector<HTMLElement>('main h1');
  if (!title) return;
  title.tabIndex = -1;
  focusOn(title);
}

// The row or panel that opened the page
function opener(left: string): HTMLElement | undefined {
  const page = pageOf(left);
  return [...document.querySelectorAll<HTMLElement>('main a[href^="#"]')].find(
    (a) => pageOf(a.getAttribute('href') ?? '') === page,
  );
}

// Moves the focus with the page: to its title, or on the way back to what opened the page left. The
// tab bar stays, and keeps it
export function focusPage({
  nav,
  hash,
  left,
  byTabBar,
}: Pick<Place, 'nav' | 'hash' | 'left' | 'byTabBar'>) {
  if (left === undefined || byTabBar || pageOf(left) === pageOf(hash)) return;
  // A sheet is open, or something on the page already has the focus
  if (document.querySelector('.sheet-backdrop, main :focus')) return;
  const link = nav === 'pop' ? opener(left) : undefined;
  if (link) focusOn(link);
  else focusTitle();
}

// Safari gives a tapped button or link no focus, so nothing would know what opened a sheet. Returns
// a function that ends it
export function focusPressed(): () => void {
  const onClick = ({ target }: MouseEvent) => {
    if (!(target instanceof Element)) return;
    const control = target.closest<HTMLElement>('button, a[href]');
    if (!control || control === document.activeElement) return;
    // On an iPhone the first tap would draw the keyboard's ring
    control.focus({ preventScroll: true, focusVisible: false });
  };
  // Before React's own handlers
  document.addEventListener('click', onClick, { capture: true });
  return () => document.removeEventListener('click', onClick, { capture: true });
}
