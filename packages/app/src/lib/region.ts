import { Capacitor } from '@capacitor/core';
import { AppSettings } from '@plansays/capacitor-watch';

// The phone's region setting, or the region of the browser's language; undefined when there is none
export async function deviceRegion(): Promise<string | undefined> {
  try {
    const { region } = Capacitor.isNativePlatform()
      ? await AppSettings.region()
      : new Intl.Locale(navigator.language);
    return region;
  } catch (e) {
    console.error('Could not read the region of this device', e);
    return undefined;
  }
}

// Starts the read and returns what gives the region if it has arrived by then, so nothing waits for
// a phone that does not answer
export function readRegion(): () => string | undefined {
  let arrived: string | undefined;
  let asked = false;
  void deviceRegion().then((region) => {
    arrived = region;
    if (asked && region !== undefined) {
      console.warn('The region of this device came too late for this launch');
    }
  });
  return () => {
    asked = true;
    return arrived;
  };
}
