import { useCallback, useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { RunImport } from '@openrun/capacitor-watch';
import type { RunImportStatus } from '@openrun/capacitor-watch';

export type HistoryAccess = 'unavailable' | 'notAsked' | 'asked';

const accessOf = ({ available, historyAsked }: RunImportStatus): HistoryAccess =>
  !available ? 'unavailable' : historyAsked ? 'asked' : 'notAsked';

// Whether the Health read access Progress needs was asked; undefined while it is read
export function useHealthHistory(): { access: HistoryAccess | undefined; ask(): Promise<void> } {
  const native = Capacitor.isNativePlatform();
  const [access, setAccess] = useState<HistoryAccess | undefined>(
    native ? undefined : 'unavailable',
  );

  useEffect(() => {
    if (!native) return;
    RunImport.status().then(
      (status) => setAccess(accessOf(status)),
      (e: unknown) => {
        console.error('Could not read the Health history permission', e);
        setAccess('unavailable');
      },
    );
  }, [native]);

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

  return { access, ask };
}
