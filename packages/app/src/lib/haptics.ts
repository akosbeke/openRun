import { Capacitor } from '@capacitor/core';
import { AppSettings } from '@plansays/capacitor-watch';

// A light tap under the finger; nothing on the web
export function tapHaptic() {
  if (!Capacitor.isNativePlatform()) return;
  AppSettings.tap().catch((e: unknown) => console.error('Could not give a haptic tap', e));
}
