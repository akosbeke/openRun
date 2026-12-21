import { Capacitor } from '@capacitor/core';
import { followSwipeBack } from './navigation';

declare global {
  interface Window {
    // Only the iOS app has these handlers (CapacitorView)
    webkit?: { messageHandlers?: { swipeBack?: { postMessage(allowed: boolean): void } } };
  }
}

// The iOS app turns its swipe from the left edge on and off by what this sends. Returns a function
// that ends it
export function sendSwipeBack(): () => void {
  if (Capacitor.getPlatform() !== 'ios') return () => undefined;
  const handler = window.webkit?.messageHandlers?.swipeBack;
  // Without it the swipe stays off, which is no reason to stop the app
  if (!handler) {
    console.error('The iOS app has no swipeBack handler');
    return () => undefined;
  }
  return followSwipeBack((allowed) => handler.postMessage(allowed));
}
