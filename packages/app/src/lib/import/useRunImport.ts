import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import type { PluginListenerHandle } from '@capacitor/core';
import { RunImport } from '@plansays/capacitor-watch';
import type { NativeActivity } from '@plansays/capacitor-watch';
import { ImportInvariantError, makeOperation, renamedIn } from '@plansays/training';
import type {
  ChainState,
  ImportInput,
  ImportState,
  OperationBody,
  TrainingDocument,
} from '@plansays/training';
import { localToday } from '../dates';
import { goToHash } from '../navigation';
import { ACTIVITIES_KEY } from '../activityStore';
import { PLAN_KEY, newId } from '../planStore';
import { RUN_SUMMARIES_KEY } from '../runStore';
import { flushStorage, readWriteStorage } from '../storage';
import { useText } from '../text';
import type { TrainingStore } from '../trainingStore';
import { forgetSent, withSentRenamed } from '../watch/sync';
import { activityRecordsOf } from './activityImport';
import {
  clearImportFailure,
  isLockedError,
  loadActivitiesOnlyFailure,
  loadImportFailure,
  saveImportFailure,
} from './importStatus';
import {
  IMPORT_KEY,
  loadImportState,
  pendingTreadmill,
  withRenamed,
  withoutTreadmillRun,
} from './importState';
import type { PendingTreadmill } from './importState';
import { gatherImport, noticesOf } from './runImport';

type Options = {
  // The chain the app shows
  chain: ChainState | undefined;
  enabled: boolean;
  // Records the runs without logging them in the plan
  recordOnly: boolean;
  // The newest document, also before the app re-renders with it
  doc: () => TrainingDocument;
  dispatch: TrainingStore['dispatch'];
  dispatchRuns: TrainingStore['dispatchRuns'];
  unsavedImport: TrainingStore['unsavedImport'];
  // Runs once the passes of a trigger have ended, before the background time is released; not
  // after a pass the locked phone stopped
  onPassEnd?: () => void;
};

// An operation made now; the import needs no waiting treadmill runs
function operationOf<T extends OperationBody>(body: (now: Date) => T) {
  const now = new Date();
  return makeOperation(body(now), { today: localToday(now), at: now.toISOString() }, []);
}

const treadmillAfter = (
  treadmill: ImportState['treadmill'],
  before: ChainState | undefined,
  after: ChainState | undefined,
): ImportState['treadmill'] =>
  after === undefined
    ? treadmill
    : withRenamed(
        { fromWatch: [], treadmill },
        after.currentId,
        renamedIn({ chain: before }, { chain: after }),
      ).treadmill;

// What an import read before a change made while it waited for Health
function followingChanges(
  input: Omit<ImportInput, 'moveEntryId'>,
  before: TrainingDocument,
  after: TrainingDocument,
): Omit<ImportInput, 'moveEntryId'> {
  const renames = renamedIn(before, after);
  if (after.chain === undefined || renames.length === 0) return input;
  return {
    ...input,
    ...withRenamed(input, after.chain.currentId, renames),
    sent: input.sent === 'unreadable' ? input.sent : withSentRenamed(input.sent, renames),
  };
}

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
// active: passes run, on start, on resume and when Health reports runs
// settled: no pass runs, or the first pass since launch has ended, however it ended
export function useRunImport({
  chain,
  enabled,
  recordOnly,
  doc,
  dispatch,
  dispatchRuns,
  unsavedImport,
  onPassEnd,
}: Options): {
  treadmill: ImportState['treadmill'];
  pendingTreadmill: PendingTreadmill[];
  // For an unlinked run, whose session is open again. The store drops it from the saved state
  forgetTreadmill: (runId: string) => void;
  importFailedAt: string | undefined;
  // The runs were imported; only the activities were not
  importFailedActivitiesOnly: boolean;
  active: boolean;
  settled: boolean;
} {
  const native = Capacitor.isNativePlatform();
  const [treadmill, setTreadmill] = useState(() => loadImportState(readWriteStorage).treadmill);
  // The store renames the saved notes when a change gives a moved run another planned day; the list
  // shown follows in the same render
  const [listChain, setListChain] = useState(chain);
  if (chain !== listChain) {
    setListChain(chain);
    setTreadmill((prev) => treadmillAfter(prev, listChain, chain));
  }
  const [importFailedAt, setImportFailedAt] = useState(() => loadImportFailure(readWriteStorage));
  const [activitiesOnly, setActivitiesOnly] = useState(() =>
    loadActivitiesOnlyFailure(readWriteStorage),
  );
  const [passEnded, setPassEnded] = useState(false);

  const docRef = useRef(doc);
  docRef.current = doc;
  const dispatchRef = useRef(dispatch);
  dispatchRef.current = dispatch;
  const dispatchRunsRef = useRef(dispatchRuns);
  dispatchRunsRef.current = dispatchRuns;
  const unsavedImportRef = useRef(unsavedImport);
  unsavedImportRef.current = unsavedImport;
  const onPassEndRef = useRef(onPassEnd);
  onPassEndRef.current = onPassEnd;
  const recordOnlyRef = useRef(recordOnly);
  recordOnlyRef.current = recordOnly;
  const text = useText();
  const textRef = useRef(text);
  textRef.current = text;

  // True while a pass runs; `again` asks for one more pass once it ends
  const busy = useRef(false);
  const again = useRef(false);
  // Unlinked runs, as a pass may have read the import state before
  const forgotten = useRef(new Set<string>());
  const withoutForgotten = useCallback(
    (list: ImportState['treadmill']) => [...forgotten.current].reduce(withoutTreadmillRun, list),
    [],
  );
  const forgetTreadmill = useCallback((runId: string) => {
    forgotten.current.add(runId);
    setTreadmill((prev) => withoutTreadmillRun(prev, runId));
  }, []);

  // Removes the records of runs deleted from Health. The anchor is confirmed only once they are
  // gone, so deletions that could not be applied are reported again.
  const followDeletions = useCallback(async () => {
    const { workoutIds, anchor } = await RunImport.deletedRuns();
    const held = docRef.current();
    if (held.chain === undefined) return;
    const deleted = new Set(workoutIds);
    const goneActivities = held.activities.filter((a) => deleted.has(a.id)).map((a) => a.id);
    if (goneActivities.length > 0) {
      const op = operationOf(() => ({
        op: 'deleteActivities' as const,
        args: { ids: goneActivities },
      }));
      if (!dispatchRef.current(op).saved) {
        throw new Error('The activities deleted from Health were not removed');
      }
      await flushStorage([ACTIVITIES_KEY]);
    }
    const goneRuns = held.runs.filter((r) => deleted.has(r.id)).map((r) => r.id);
    if (goneRuns.length > 0) {
      const op = operationOf(() => ({ op: 'deleteRuns' as const, args: { ids: goneRuns } }));
      if (!(await dispatchRunsRef.current(op)).saved) {
        throw new Error('The runs deleted from Health were not removed');
      }
      await flushStorage([RUN_SUMMARIES_KEY, PLAN_KEY]);
    }
    await RunImport.confirmDeleted({ anchor });
  }, []);

  // Records the activities Health found; returns the ids to acknowledge. A failure is logged and
  // reported, and does not hold back the runs: the activities are read again on a later pass.
  const saveActivityPass = useCallback(async (): Promise<{
    handled: string[];
    failed: boolean;
  }> => {
    let activities: NativeActivity[];
    try {
      ({ activities } = await RunImport.foundActivities());
    } catch (e) {
      if (isLockedError(e)) throw e;
      console.error('Could not read the activities', e);
      return { handled: [], failed: true };
    }
    const held = new Set(docRef.current().activities.map((a) => a.id));
    const fresh = activityRecordsOf(activities).filter((a) => !held.has(a.id));
    // Acknowledged with the rest: one that cannot be recorded would only come back
    const handled = activities.map((a) => a.workoutId);
    if (fresh.length > 0) {
      const op = operationOf(() => ({ op: 'recordActivities' as const, args: { records: fresh } }));
      if (!dispatchRef.current(op).saved) {
        console.error('The activities were not saved');
        return { handled: [], failed: true };
      }
    }
    // Always, so an activity recorded earlier is not acknowledged before its write reached the disk
    await flushStorage([ACTIVITIES_KEY]);
    return { handled, failed: false };
  }, []);

  // Saves before it acknowledges, so a run is only marked handled once its log is kept. A save
  // that failed leaves its changes to be written with the next one, so a later pass acknowledges
  // the runs once everything is on disk. Reports whether the pass failed; undefined when it ran no
  // import.
  const pass = useCallback(async (): Promise<boolean | 'activities' | undefined> => {
    if (docRef.current().chain === undefined) return undefined;
    // Until the runner answers the Health history prompt the read types (tracks, heart rate) read as
    // empty, and a run imported then would keep an empty track for good. Authorizing starts the
    // observers, whose first runsChanged runs the pass.
    if (!(await RunImport.status()).historyAsked) return undefined;
    const read = docRef.current();
    const { input: gathered, failed } = await gatherImport(
      { plugin: RunImport, storage: readWriteStorage, unsaved: unsavedImportRef.current() },
      localToday(new Date()),
      recordOnlyRef.current,
    );
    const input = followingChanges(gathered, read, docRef.current());
    const op = operationOf((now) => ({
      op: 'importRuns' as const,
      args: {
        ...input,
        treadmill: withoutForgotten(input.treadmill),
        moveEntryId: newId(now),
      },
    }));
    const before = docRef.current();
    // Applied at once; the records, the import state and the plan are saved in that order
    const saving = dispatchRunsRef.current(op);
    const after = docRef.current();
    const { outcome, saved } = await saving;
    if (outcome.kind !== 'import') {
      throw new ImportInvariantError('The import gave no import outcome');
    }
    for (const warning of outcome.warnings) console.warn(warning);
    // Unacknowledged runs come back on a later pass
    if (!saved) throw new Error('The imported runs were not saved');
    // Same content keeps the same list, so the watch sync does not run again for nothing
    const waiting = treadmillAfter(
      withoutForgotten(outcome.state.treadmill),
      after.chain,
      docRef.current().chain,
    );
    setTreadmill((prev) => (JSON.stringify(prev) === JSON.stringify(waiting) ? prev : waiting));
    await flushStorage([PLAN_KEY, IMPORT_KEY]);
    const activities = await saveActivityPass();
    // A notification that cannot be posted must not hold back the acknowledgement
    for (const notice of noticesOf(before, after, outcome, op.today, textRef.current)) {
      await RunImport.notify(notice).catch((e: unknown) =>
        console.error('Could not post a run notification', e),
      );
    }
    await RunImport.markHandled({
      workoutIds: [...outcome.handledWorkoutIds, ...activities.handled],
    });
    // Only after the ack: a run that comes back must still find its sent workout, or the next
    // pass would report a logged run as one it could not log
    forgetSent(readWriteStorage, outcome.handledPlanIds);
    await followDeletions();
    if (outcome.waiting || failed > 0) return true;
    return activities.failed ? 'activities' : false;
  }, [followDeletions, saveActivityPass, withoutForgotten]);

  // One pass at a time; requests made meanwhile run one more pass. finished() releases
  // the background time HealthKit gave the app, also after a failure.
  const run = useCallback(async () => {
    if (busy.current) {
      again.current = true;
      return;
    }
    busy.current = true;
    try {
      // A locked phone cannot be read, so a run on a plan's last day may still be unread
      let locked = false;
      do {
        again.current = false;
        locked = false;
        const failed = await pass().catch((e: unknown) => {
          // The next pass after unlocking is not a retry of a failure
          if (isLockedError(e)) {
            console.info('Run import waits for the phone to unlock');
            locked = true;
            return undefined;
          }
          console.error('Run import failed', e);
          return true;
        });
        // Shown even when storage cannot keep it
        if (failed === true || failed === 'activities') {
          const at = new Date();
          saveImportFailure(readWriteStorage, at, failed === 'activities');
          setImportFailedAt(at.toISOString());
          setActivitiesOnly(failed === 'activities');
        } else if (failed === false) {
          clearImportFailure(readWriteStorage);
          setImportFailedAt(undefined);
          setActivitiesOnly(false);
        }
      } while (again.current);
      if (!locked) onPassEndRef.current?.();
    } finally {
      busy.current = false;
      setPassEnded(true);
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
        if (route.startsWith('#/')) goToHash(route);
        else console.error('Ignoring a notification whose route is not a page of the app');
      }),
    );
  }, [native]);

  const plan = chain?.current.plan;
  const planId = chain?.currentId;
  const pending = useMemo(
    () =>
      plan === undefined || planId === undefined ? [] : pendingTreadmill(plan, planId, treadmill),
    [plan, planId, treadmill],
  );
  // Hidden while off, as no pass runs to update it; kept stored so turning it on shows the truth
  return {
    treadmill,
    pendingTreadmill: pending,
    forgetTreadmill,
    importFailedAt: active ? importFailedAt : undefined,
    importFailedActivitiesOnly: activitiesOnly,
    active,
    settled: !active || plan === undefined || passEnded,
  };
}
