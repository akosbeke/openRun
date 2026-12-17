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
  window.openrunSplash?.ready();
  if (!view) return finish();
  if (document.hidden || view.state() === 'hidden') {
    view.remove();
    return finish();
  }

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const splash = document.getElementById('splash');
  let skip!: () => void;
  const skipped = new Promise<void>((resolve) => (skip = resolve));
  const onVisibility = () => {
    if (document.hidden) skip();
  };
  splash?.addEventListener('click', skip);
  document.addEventListener('visibilitychange', onVisibility);

  const animate = async () => {
    if (reduceMotion) return view.fade();
    await view.lapEnd();
    await view.finalLap(target);
  };
  try {
    await Promise.race([
      animate().catch((e) => console.error(`Could not play the loading screen: ${errorName(e)}`)),
      skipped,
    ]);
  } finally {
    splash?.removeEventListener('click', skip);
    document.removeEventListener('visibilitychange', onVisibility);
    view.remove();
    finish();
  }
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export const useSplashOver = () => useSyncExternalStore(subscribe, () => over);
