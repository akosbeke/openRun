import { useSyncExternalStore } from 'react';
import { errorName } from './wipe/launch';

export interface DayTarget {
  colour: string;
  rect: DOMRect;
  radius: number;
}

export interface SplashView {
  state(): 'hidden' | 'still' | 'laps';
  // At once when no lap runs
  lapEnd(): Promise<void>;
  finalLap(target: () => DayTarget | undefined): Promise<void>;
  fade(): Promise<void>;
  // Also cancels what still runs
  remove(): void;
}

// The longest ending takes about 2.3 s. WebKit has left an animation unfinished before
const LIMIT = 4000;

let over = !document.getElementById('splash');
let started = false;
const listeners = new Set<() => void>();

function finish() {
  over = true;
  listeners.forEach((listener) => listener());
}

// Called once the first page is drawn. A second call does nothing
export async function endSplash(
  view: SplashView | undefined,
  target: () => DayTarget | undefined,
): Promise<void> {
  if (started) return;
  started = true;
  window.plansaysSplash?.ready();
  if (!view) return finish();

  const splash = document.getElementById('splash');
  let ended = false;
  let limit: ReturnType<typeof setTimeout> | undefined;
  let skip!: () => void;
  const skipped = new Promise<void>((resolve) => (skip = resolve));
  const onVisibility = () => {
    if (document.hidden) skip();
  };
  // Like a click, it must not reach the page under the loading screen
  const onKey = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    e.preventDefault();
    skip();
  };
  const logError = (e: unknown) =>
    console.error(`Could not play the loading screen: ${errorName(e)}`);
  try {
    if (!document.hidden && view.state() !== 'hidden') {
      const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      splash?.addEventListener('click', skip);
      document.addEventListener('keydown', onKey, { capture: true });
      document.addEventListener('visibilitychange', onVisibility);
      const animate = async () => {
        await window.plansaysSplash?.shown?.catch(logError);
        if (ended) return;
        limit = setTimeout(() => {
          logError(new DOMException('The loading screen did not end', 'TimeoutError'));
          skip();
        }, LIMIT);
        if (reduceMotion) return view.fade();
        await view.lapEnd();
        if (!ended) await view.finalLap(target);
      };
      // After a skip, remove() may settle the step that still runs: that is no error
      await Promise.race([animate().catch((e) => ended || logError(e)), skipped]);
    }
  } catch (e) {
    logError(e);
  } finally {
    ended = true;
    clearTimeout(limit);
    splash?.removeEventListener('click', skip);
    document.removeEventListener('keydown', onKey, { capture: true });
    document.removeEventListener('visibilitychange', onVisibility);
    try {
      view.remove();
    } finally {
      finish();
    }
  }
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export const useSplashOver = () => useSyncExternalStore(subscribe, () => over);
