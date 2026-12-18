import { useEffect } from 'react';
import { endSplash } from '../lib/splash';
import { dayTarget, splashView } from '../lib/splashView';
import { errorName } from '../lib/wipe/launch';

const end = () =>
  void endSplash(splashView(), dayTarget).catch((e: unknown) =>
    console.error(`Could not remove the loading screen: ${errorName(e)}`),
  );

// Ends the loading screen once the first page is drawn
export function SplashEnd() {
  useEffect(() => {
    let frame = 0;
    let drawn = 0;
    const stop = () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('visibilitychange', onVisibility);
    };
    // A hidden page gets no frames, and nothing may play when the runner comes back
    const onVisibility = () => {
      if (!document.hidden) return;
      stop();
      end();
    };
    const onFrame = () => {
      drawn++;
      // Setup renders nothing at first
      if (drawn < 2 || !document.getElementById('root')?.textContent) {
        frame = requestAnimationFrame(onFrame);
        return;
      }
      stop();
      end();
    };
    document.addEventListener('visibilitychange', onVisibility);
    frame = requestAnimationFrame(onFrame);
    onVisibility();
    return stop;
  }, []);
  return null;
}
