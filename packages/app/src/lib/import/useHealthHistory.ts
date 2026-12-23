import { useCallback, useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { RunImport } from '@plansays/capacitor-watch';
import type { RunImportStatus } from '@plansays/capacitor-watch';

export type HistoryAccess = 'unavailable' | 'notAsked' | 'asked';

function accessOf({ available, historyAsked }: RunImportStatus): HistoryAccess {
  if (!available) return 'unavailable';
  return historyAsked ? 'asked' : 'notAsked';
}

// Whether the Health read access Progress needs was asked; undefined while it is read
export function useHealthHistory(): {
  access: HistoryAccess | undefined;
  readBackAsked: boolean | undefined;
  ask(): Promise<void>;
  askReadBack(): Promise<void>;
  refresh(): Promise<void>;
} {
  const native = Capacitor.isNativePlatform();
  const [access, setAccess] = useState<HistoryAccess | undefined>(
    native ? undefined : 'unavailable',
  );

  const [readBackAsked, setReadBackAsked] = useState<boolean | undefined>();

  const refresh = useCallback(
    () =>
      RunImport.status().then(
        (status) => {
          setAccess(accessOf(status));
          setReadBackAsked(status.available ? status.asked : undefined);
        },
        (e: unknown) => {
          console.error('Could not read the Health history permission', e);
          // A failed read keeps the last known access, so reading runs is not switched off
          setAccess((prev) => prev ?? 'unavailable');
        },
      ),
    [],
  );

  // Read again on resume: the access may have been asked elsewhere, as by the watch sheet
  useEffect(() => {
    if (!native) return;
    void refresh();
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [native, refresh]);

  // Asks only to read workouts, distance and heart rate, then turns reading runs on, also with
  // the watch loop off
  const ask = useCallback(async () => {
    try {
      const status = await RunImport.requestHistoryAuthorization();
      await RunImport.setEnabled({ enabled: true });
      setAccess(accessOf(status));
    } catch (e) {
      console.error('Could not ask Health for past runs', e);
    }
  }, []);

  // Asks only to read finished runs back from Health, for the Settings screen
  const askReadBack = useCallback(async () => {
    try {
      await RunImport.requestAuthorization();
      await refresh();
    } catch (e) {
      console.error('Could not ask Health to read finished runs', e);
    }
  }, [refresh]);

  return { access, readBackAsked, ask, askReadBack, refresh };
}
