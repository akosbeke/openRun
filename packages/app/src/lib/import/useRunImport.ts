import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import type { PluginListenerHandle } from '@capacitor/core';
import { RunImport } from '@openrun/capacitor-watch';
import { logFor } from '@openrun/engine';
import type { Plan } from '@openrun/engine';
import { localToday } from '../dates';
import { PLAN_KEY } from '../planStore';
import { flushStorage, readWriteStorage } from '../storage';
import { forgetSent } from '../watch/sync';
import {
  clearImportFailure,
  isLockedError,
  loadImportFailure,
  saveImportFailure,
} from './importStatus';
import { IMPORT_KEY, loadImportState, saveImportState } from './importState';
import type { ImportState } from './importState';
import { importPass } from './runImport';
import type { PassResult } from './runImport';

type Options = {
  plan: Plan | undefined;
  enabled: boolean;
  // Reports whether the plan was kept
  save: (plan: Plan, moved: PassResult['moved']) => boolean;
};

const listenerFailed = (e: unknown) => console.error('Run import listener failed', e);

// Returns the cleanup; a listener that cannot be added or removed is logged
function listen(add: () => Promise<PluginListenerHandle>): () => void {
  const handle = add().catch((e: unknown) => {
    listenerFailed(e);
    return undefined;
  });
  return () => void handle.then((h) => h?.remove()).catch(listenerFailed);
}

// Logs the runs the watch finished: on start, when HealthKit reports new runs and on resume
export function useRunImport({ plan, enabled, save }: Options): {
  pendingTreadmill: ImportState['treadmill'];
  importFailedAt: string | undefined;
} {
  const native = Capacitor.isNativePlatform();
  const [treadmill, setTreadmill] = useState(() => loadImportState(readWriteStorage).treadmill);
  const [importFailedAt, setImportFailedAt] = useState(() => loadImportFailure(readWriteStorage));

  // The plan a pass starts from: the newest given, or the one the last pass saved before the
  // app re-rendered with it
  const current = useRef(plan);
  const given = useRef(plan);
  if (given.current !== plan) {
    given.current = plan;
    current.current = plan;
  }
  const saveRef = useRef(save);
  saveRef.current = save;

  // True while a pass runs; `again` asks for one more pass once it ends
  const busy = useRef(false);
  const again = useRef(false);

  // Saves before it acknowledges, so a run is only marked handled once its log is kept.
  // Reports whether the pass failed; undefined when it ran no import.
  const pass = useCallback(async (): Promise<boolean | undefined> => {
    const start = current.current;
    if (start === undefined) return undefined;
    const today = localToday(new Date());
    const result = await importPass({ plugin: RunImport, storage: readWriteStorage }, start, today);
    // The runner changed the plan meanwhile: this result would undo that, so pass again
    if (current.current !== start) {
      again.current = true;
      return undefined;
    }
    // First, and on disk before the plan is written (each key has its own write queue): a crash
    // between the saves leaves a log the plan lacks, and the unacked run comes back and
    // rewrites it
    if (!saveImportState(readWriteStorage, result.state)) {
      throw new Error('The import state was not saved');
    }
    await flushStorage([IMPORT_KEY]);
    if (result.plan !== start || result.moved.length > 0) {
      const kept = saveRef.current(result.plan, result.moved);
      current.current = result.plan;
      // Unacknowledged runs come back on a later pass, once the plan can be saved
      if (!kept) throw new Error('The imported runs were not saved');
    }
    // Same content keeps the same list, so the watch sync does not run again for nothing
    setTreadmill((prev) =>
      JSON.stringify(prev) === JSON.stringify(result.state.treadmill)
        ? prev
        : result.state.treadmill,
    );
    await flushStorage([PLAN_KEY, IMPORT_KEY]);
    // A notification that cannot be posted must not hold back the acknowledgement
    for (const notice of result.notices) {
      await RunImport.notify(notice).catch((e: unknown) =>
        console.error('Could not post a run notification', e),
      );
    }
    await RunImport.markHandled({ workoutIds: result.handledWorkoutIds });
    // Only after the ack: a run that comes back must still find its sent workout, or the next
    // pass would report a logged run as one it could not log
    forgetSent(readWriteStorage, result.handledPlanIds);
    return result.waiting || result.failed > 0;
  }, []);

  // One pass at a time; requests made meanwhile run one more pass. finished() releases
  // the background time HealthKit gave the app, also after a failure.
  const run = useCallback(async () => {
    if (busy.current) {
      again.current = true;
      return;
    }
    busy.current = true;
    try {
      do {
        again.current = false;
        const failed = await pass().catch((e: unknown) => {
          // A locked phone cannot be read; the next pass after unlocking is not a retry of a failure
          if (isLockedError(e)) {
            console.info('Run import waits for the phone to unlock');
            return undefined;
          }
          console.error('Run import failed', e);
          return true;
        });
        // Shown even when storage cannot keep it
        if (failed === true) {
          const at = new Date();
          saveImportFailure(readWriteStorage, at);
          setImportFailedAt(at.toISOString());
        } else if (failed === false) {
          clearImportFailure(readWriteStorage);
          setImportFailedAt(undefined);
        }
      } while (again.current);
    } finally {
      busy.current = false;
      await RunImport.finished().catch((e: unknown) =>
        console.error('Could not end the run import', e),
      );
    }
  }, [pass]);

  const active = native && enabled;

  useEffect(() => {
    if (!active) return;
    void run();
    const onVisible = () => {
      if (document.visibilityState === 'visible') void run();
    };
    document.addEventListener('visibilitychange', onVisible);
    const stop = listen(() => RunImport.addListener('runsChanged', () => void run()));
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      stop();
    };
  }, [active, run]);

  useEffect(() => {
    if (!native) return;
    return listen(() =>
      RunImport.addListener('notificationTap', ({ route }) => {
        window.location.hash = route;
      }),
    );
  }, [native]);

  const pendingTreadmill = useMemo(
    () => (plan === undefined ? [] : treadmill.filter((t) => !logFor(plan, t.sessionId))),
    [plan, treadmill],
  );
  // Hidden while off, as no pass runs to update it; kept stored so turning it on shows the truth
  return { pendingTreadmill, importFailedAt: active ? importFailedAt : undefined };
}
