import { useCallback, useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { RunImport } from '@openrun/capacitor-watch';
import type { RunImportStatus } from '@openrun/capacitor-watch';

export type HistoryAccess = 'unavailable' | 'notAsked' | 'asked';

function accessOf({ available, historyAsked }: RunImportStatus): HistoryAccess {
  if (!available) return 'unavailable';
  return historyAsked ? 'asked' : 'notAsked';
}

// Whether the Health read access Progress needs was asked; undefined while it is read
export function useHealthHistory(): {
  access: HistoryAccess | undefined;
  ask(): Promise<void>;
  refresh(): Promise<void>;
} {
  const native = Capacitor.isNativePlatform();
  const [access, setAccess] = useState<HistoryAccess | undefined>(
    native ? undefined : 'unavailable',
  );

  const refresh = useCallback(
    () =>
      RunImport.status().then(
        (status) => setAccess(accessOf(status)),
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

  return { access, ask, refresh };
}
