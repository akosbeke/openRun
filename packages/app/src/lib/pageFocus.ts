import type { Place } from './navigation';
import { parseHash } from './route';

// The screen with its session, run or step, without the date
const pageOf = (hash: string): string => JSON.stringify(parseHash(hash).route);

// The last input was a key, not a tap or a click
let byKey = false;

// Without scrolling, as each page has its own scroll. After a tap also without the keyboard's ring,
// which an iPhone would draw
export const focusOn = (el: HTMLElement) =>
  el.focus({ preventScroll: true, ...(!byKey && { focusVisible: false }) });

export function focusTitle() {
  const title = document.querySelector<HTMLElement>('main h1');
  if (!title) return;
  title.tabIndex = -1;
  focusOn(title);
}

// The row or panel that opened the page. The page's own Back can lead there too
function opener(left: string): HTMLElement | undefined {
  const page = pageOf(left);
  return [...document.querySelectorAll<HTMLElement>('main a[href^="#"]:not([data-back])')].find(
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

const INPUTS = ['pointerdown', 'keydown'];

// Safari gives a tapped button or link no focus, so nothing would know what opened a sheet. Returns
// a function that ends it. Also keeps the last input for focusOn: a swipe back sends none of its own
export function focusPressed(): () => void {
  const onInput = ({ type }: Event) => {
    byKey = type === 'keydown';
  };
  const onClick = ({ target }: MouseEvent) => {
    if (!(target instanceof Element)) return;
    const control = target.closest<HTMLElement>('button, a[href]');
    if (!control || control === document.activeElement) return;
    focusOn(control);
  };
  // Before React's own handlers
  document.addEventListener('click', onClick, { capture: true });
  for (const type of INPUTS) document.addEventListener(type, onInput, { capture: true });
  return () => {
    document.removeEventListener('click', onClick, { capture: true });
    for (const type of INPUTS) document.removeEventListener(type, onInput, { capture: true });
    byKey = false;
  };
}
