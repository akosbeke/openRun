// Further than this, or faster than this, closes
const CLOSE_PX = 120;
const FLICK_PX_PER_MS = 0.5;
// A tap that slips can be as fast as a flick, but is shorter
const FLICK_MIN_PX = 30;
// The speed of a flick is that of its last moments
const FLICK_WINDOW_MS = 100;
// A tap may shake this much. iOS starts its own scroll at 10
const SLOP_PX = 8;

// Radios and check boxes are only tapped; every other field has its own use for a drag
const FIELDS = 'select, textarea, input:not([type="radio"], [type="checkbox"])';

const selectedText = () => document.getSelection()?.toString() ?? '';

function canPull(target: EventTarget | null, panel: HTMLElement): boolean {
  if (!(target instanceof Element) || target.closest(FIELDS)) return false;
  if (target.closest('[data-pull-handle]')) return true;
  for (let el: Element | null = target; el && panel.contains(el); el = el.parentElement) {
    if (el.scrollTop > 0) return false;
  }
  return true;
}

type Pull = {
  x: number;
  y: number;
  selected: string;
  // Following the finger, so the browser no longer scrolls with it
  held: boolean;
  path: { y: number; ms: number }[];
};

// Tells when a finger pulls the panel down: from its top, or from a handle inside it. Touch events,
// as the browser cancels pointer events once it scrolls, and WebKit has no touch-action that leaves
// it only the scroll in one direction
export function watchPullDown(
  panel: HTMLElement,
  on: { pull(px: number): void; letGo(closes: boolean): void },
): () => void {
  let current: Pull | undefined;

  const drop = () => {
    const held = current?.held;
    current = undefined;
    if (held) on.letGo(false);
  };

  const start = (e: TouchEvent) => {
    drop();
    const [finger] = e.touches;
    if (!finger || e.touches.length > 1 || !canPull(e.target, panel)) return;
    const { clientX: x, clientY: y } = finger;
    current = { x, y, selected: selectedText(), held: false, path: [{ y, ms: e.timeStamp }] };
  };

  const move = (e: TouchEvent) => {
    const [finger] = e.touches;
    if (!current || !finger) return;
    if (e.touches.length > 1) return drop();
    const down = finger.clientY - current.y;
    const aside = Math.abs(finger.clientX - current.x);
    if (!current.held) {
      if (Math.max(Math.abs(down), aside) < SLOP_PX) return;
      // Not cancelable: the browser already scrolls
      if (down <= aside || !e.cancelable || selectedText() !== current.selected) return drop();
      current.held = true;
    }
    e.preventDefault();
    current.path.push({ y: finger.clientY, ms: e.timeStamp });
    on.pull(Math.max(0, down));
  };

  const end = (e: TouchEvent) => {
    if (!current?.held) return drop();
    const { y, path } = current;
    current = undefined;
    // No click on what lies under the finger
    e.preventDefault();
    const last = path.at(-1)?.y ?? y;
    const down = last - y;
    const from = path.find((p) => e.timeStamp - p.ms <= FLICK_WINDOW_MS);
    const speed = from ? (last - from.y) / (e.timeStamp - from.ms) : 0;
    const flicked = speed > FLICK_PX_PER_MS && down >= FLICK_MIN_PX;
    // A flick back up takes the pull back
    on.letGo(flicked || (down > CLOSE_PX && speed > -FLICK_PX_PER_MS));
  };

  panel.addEventListener('touchstart', start, { passive: true });
  panel.addEventListener('touchmove', move, { passive: false });
  panel.addEventListener('touchend', end);
  panel.addEventListener('touchcancel', drop);
  return () => {
    panel.removeEventListener('touchstart', start);
    panel.removeEventListener('touchmove', move);
    panel.removeEventListener('touchend', end);
    panel.removeEventListener('touchcancel', drop);
  };
}
