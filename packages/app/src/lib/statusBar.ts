import { Capacitor } from '@capacitor/core';
import { AppSettings, type StatusBarStyle } from '@plansays/capacitor-watch';

function barHeight(): number {
  const { documentElement } = document;
  return parseFloat(getComputedStyle(documentElement).getPropertyValue('--safe-top')) || 0;
}

// The effort colours are too light for the white text of the dark theme, and behind a sheet too
// dark for black text. The loading screen has the colours of the theme, whatever lies under it
function styleNow(): StatusBarStyle {
  if (document.querySelector('#splash:not([data-state="hidden"])')) return 'default';
  const hero = document.querySelector('.effort-hero.on-fill');
  if (!hero || hero.getBoundingClientRect().bottom < barHeight() / 2) return 'default';
  return document.querySelector('.sheet-backdrop') ? 'light' : 'dark';
}

// Keeps the phone's status bar readable over the top of a workout. Returns a function that ends it
export function watchStatusBar(): () => void {
  if (!Capacitor.isNativePlatform()) return () => undefined;
  let shown: StatusBarStyle | undefined;
  const update = () => {
    const style = styleNow();
    if (style === shown) return;
    shown = style;
    AppSettings.setStatusBar({ style }).catch((e: unknown) => {
      console.error('Could not set the status bar style', e);
      // The next update tries again
      if (shown === style) shown = undefined;
    });
  };
  update();
  const observer = new MutationObserver(update);
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['class', 'data-state'],
  });
  // A scroll sends an event for every frame, sometimes more: measure once a frame
  let frame: number | undefined;
  const onScroll = () => {
    frame ??= requestAnimationFrame(() => {
      frame = undefined;
      update();
    });
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  return () => {
    observer.disconnect();
    window.removeEventListener('scroll', onScroll);
    if (frame !== undefined) cancelAnimationFrame(frame);
  };
}
