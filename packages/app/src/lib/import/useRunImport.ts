import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import type { PluginListenerHandle } from '@capacitor/core';
import { RunImport } from '@openrun/capacitor-watch';
import type { NativeActivity } from '@openrun/capacitor-watch';
import type { ActivityRecord, Plan, RunRecord } from '@openrun/engine';
import { applyDeletions } from '@openrun/training';
import type { ImportState } from '@openrun/training';
import { localToday } from '../dates';
import { goToHash } from '../navigation';
import { ACTIVITIES_KEY } from '../activityStore';
import { PLAN_KEY } from '../planStore';
import { RUN_SUMMARIES_KEY } from '../runStore';
import { flushStorage, readWriteStorage } from '../storage';
import { forgetSent } from '../watch/sync';
import { activityRecordsOf } from './activityImport';
import {
  clearImportFailure,
  isLockedError,
  loadActivitiesOnlyFailure,
  loadImportFailure,
  saveImportFailure,
} from './importStatus';
import { IMPORT_KEY, loadImportState, pendingTreadmill, saveImportState } from './importState';
import type { PendingTreadmill } from './importState';
import { importPass } from './runImport';
import type { ChainIds, PassResult } from './runImport';

type Options = {
  plan: Plan | undefined;
  // The plan that follows `plan`, where a run on its sessions is logged
  next?: Plan | undefined;
  // Given with `plan`
  ids: ChainIds | undefined;
  enabled: boolean;
  // Records the runs without logging them in the plan
  recordOnly: boolean;
  // Reports whether the plans were kept; next is the follower when the pass changed it
  save: (plan: Plan, next: Plan | undefined, moved: PassResult['moved']) => boolean;
  // The ids of the stored run records
  runIds: readonly string[];
  // Reports whether all the records were kept.
  saveRuns: (records: readonly RunRecord[]) => Promise<boolean>;
  // Saves the plan and deletes the records; reports whether both were kept.
  removeRuns: (ids: readonly string[], plan: Plan) => Promise<boolean>;
  // The ids of the stored activity records
  activityIds: ReadonlySet<string>;
  // Reports whether all the records were kept
  saveActivities: (records: ActivityRecord[]) => boolean;
  // Reports whether the records were removed
  removeActivities: (ids: string[]) => boolean;
  // Runs once the passes of a trigger have ended, before the background time is released; not
  // after a pass the locked phone stopped
  onPassEnd?: () => void;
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
// active: passes run, on start, on resume and when Health reports runs
// settled: no pass runs, or the first pass since launch has ended, however it ended
export function useRunImport({
  plan,
  next,
  ids,
  enabled,
  recordOnly,
  save,
  runIds,
  saveRuns,
  removeRuns,
  activityIds,
  saveActivities,
  removeActivities,
  onPassEnd,
}: Options): {
  treadmill: ImportState['treadmill'];
  pendingTreadmill: PendingTreadmill[];
  importFailedAt: string | undefined;
  // The runs were imported; only the activities were not
  importFailedActivitiesOnly: boolean;
  active: boolean;
  settled: boolean;
} {
  const native = Capacitor.isNativePlatform();
  const [treadmill, setTreadmill] = useState(() => loadImportState(readWriteStorage).treadmill);
  const [importFailedAt, setImportFailedAt] = useState(() => loadImportFailure(readWriteStorage));
  const [activitiesOnly, setActivitiesOnly] = useState(() =>
    loadActivitiesOnlyFailure(readWriteStorage),
  );
  const [passEnded, setPassEnded] = useState(false);

  // The plans a pass starts from: the newest given, or the ones the last pass saved before the
  // app re-rendered with them
  const current = useRef({ plan, next, ids });
  const given = useRef(current.current);
  if (given.current.plan !== plan || given.current.next !== next) {
    given.current = { plan, next, ids };
    current.current = given.current;
  }
  const saveRef = useRef(save);
  saveRef.current = save;
  const saveRunsRef = useRef(saveRuns);
  saveRunsRef.current = saveRuns;
  const removeRunsRef = useRef(removeRuns);
  removeRunsRef.current = removeRuns;
  const activityIdsRef = useRef(activityIds);
  activityIdsRef.current = activityIds;
  const saveActivitiesRef = useRef(saveActivities);
  saveActivitiesRef.current = saveActivities;
  const removeActivitiesRef = useRef(removeActivities);
  removeActivitiesRef.current = removeActivities;
  const onPassEndRef = useRef(onPassEnd);
  onPassEndRef.current = onPassEnd;
  const recordOnlyRef = useRef(recordOnly);
  recordOnlyRef.current = recordOnly;
  const runIdsRef = useRef(runIds);
  runIdsRef.current = runIds;
  // Records saved by passes the app may not have re-rendered with yet
  const recorded = useRef(new Set<string>());
  // Records this hook saved whose run is not acknowledged yet. A write that failed in the
  // background shows only at the flush, so until the ack they do not count as stored.
  const unacked = useRef(new Set<string>());

  // Activities this hook saved, which the app may not have re-rendered with yet
  const savedActivities = useRef(new Set<string>());
  const holdsActivity = (id: string) =>
    activityIdsRef.current.has(id) || savedActivities.current.has(id);

  // True while the app holds plans its last save did not keep. A later pass finds their runs already
  // logged, so it must save them even when it changes nothing
  const unsaved = useRef(false);

  // True while a pass runs; `again` asks for one more pass once it ends
  const busy = useRef(false);
  const again = useRef(false);

  // Removes the records of runs deleted from Health. The anchor is confirmed only once they are
  // gone, so deletions that could not be applied are reported again.
  const followDeletions = useCallback(async () => {
    const { workoutIds, anchor } = await RunImport.deletedRuns();
    const latest = current.current.plan;
    if (latest === undefined) return;
    const goneActivities = workoutIds.filter(holdsActivity);
    if (goneActivities.length > 0) {
      if (!removeActivitiesRef.current(goneActivities)) {
        throw new Error('The activities deleted from Health were not removed');
      }
      for (const id of goneActivities) savedActivities.current.delete(id);
      await flushStorage([ACTIVITIES_KEY]);
    }
    const { plan: unlinked, removed } = applyDeletions(
      latest,
      [...runIdsRef.current, ...recorded.current],
      workoutIds,
    );
    if (removed.length > 0) {
      if (!(await removeRunsRef.current(removed, unlinked))) {
        throw new Error('The runs deleted from Health were not removed');
      }
      current.current = { ...current.current, plan: unlinked };
      for (const id of removed) recorded.current.delete(id);
      await flushStorage([RUN_SUMMARIES_KEY, PLAN_KEY]);
    }
    await RunImport.confirmDeleted({ anchor });
  }, []);

  // Saves the activities Health found; returns the ids to acknowledge. A failure is logged and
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
    const fresh = activityRecordsOf(activities).filter((a) => !holdsActivity(a.id));
    // Acknowledged with the rest: one that cannot be recorded would only come back
    const handled = activities.map((a) => a.workoutId);
    if (fresh.length > 0) {
      if (!saveActivitiesRef.current(fresh)) {
        console.error('The activities were not saved');
        return { handled: [], failed: true };
      }
      for (const a of fresh) savedActivities.current.add(a.id);
    }
    // Always, so an id this hook saved earlier is not acknowledged before its write reached the disk
    await flushStorage([ACTIVITIES_KEY]);
    return { handled, failed: false };
  }, []);

  // Saves before it acknowledges, so a run is only marked handled once its log is kept.
  // Reports whether the pass failed; undefined when it ran no import.
  const pass = useCallback(async (): Promise<boolean | 'activities' | undefined> => {
    const start = current.current;
    if (start.plan === undefined || start.ids === undefined) return undefined;
    // Until the runner answers the Health history prompt the read types (tracks, heart rate) read as
    // empty, and a run imported then would keep an empty track for good. Authorizing starts the
    // observers, whose first runsChanged runs the pass.
    if (!(await RunImport.status()).historyAsked) return undefined;
    const today = localToday(new Date());
    const chain = { current: start.plan, ...(start.next && { next: start.next }) };
    const storedIds = new Set(
      [...runIdsRef.current, ...recorded.current].filter((id) => !unacked.current.has(id)),
    );
    const result = await importPass(
      { plugin: RunImport, storage: readWriteStorage },
      chain,
      start.ids,
      today,
      { recordOnly: recordOnlyRef.current, storedIds },
    );
    // The runner changed the plans meanwhile: this result would undo that, so pass again
    if (current.current !== start) {
      again.current = true;
      return undefined;
    }
    // A record before the log that links it: a crash in between leaves an unlinked run, never a
    // log pointing at nothing
    if (result.records.length > 0) {
      for (const r of result.records) if (!storedIds.has(r.id)) unacked.current.add(r.id);
      if (!(await saveRunsRef.current(result.records))) {
        throw new Error('The run records were not saved');
      }
      for (const r of result.records) recorded.current.add(r.id);
      await flushStorage([RUN_SUMMARIES_KEY]);
    }
    // First, and on disk before the plan is written (each key has its own write queue): a crash
    // between the saves leaves a log the plan lacks, and the unacked run comes back and
    // rewrites it
    if (!saveImportState(readWriteStorage, result.state)) {
      throw new Error('The import state was not saved');
    }
    await flushStorage([IMPORT_KEY]);
    if (
      unsaved.current ||
      result.plan !== start.plan ||
      result.next !== undefined ||
      result.moved.length > 0
    ) {
      const kept = saveRef.current(result.plan, result.next, result.moved);
      unsaved.current = !kept;
      current.current = { ...start, plan: result.plan, next: result.next ?? start.next };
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
    const activities = await saveActivityPass();
    // A notification that cannot be posted must not hold back the acknowledgement
    for (const notice of result.notices) {
      await RunImport.notify(notice).catch((e: unknown) =>
        console.error('Could not post a run notification', e),
      );
    }
    await RunImport.markHandled({
      workoutIds: [...result.handledWorkoutIds, ...activities.handled],
    });
    for (const id of result.handledWorkoutIds) unacked.current.delete(id);
    // Only after the ack: a run that comes back must still find its sent workout, or the next
    // pass would report a logged run as one it could not log
    forgetSent(readWriteStorage, result.handledPlanIds);
    await followDeletions();
    if (result.waiting || result.failed > 0) return true;
    return activities.failed ? 'activities' : false;
  }, [followDeletions, saveActivityPass]);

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

  const planId = ids?.current;
  const pending = useMemo(
    () =>
      plan === undefined || planId === undefined ? [] : pendingTreadmill(plan, planId, treadmill),
    [plan, planId, treadmill],
  );
  // Hidden while off, as no pass runs to update it; kept stored so turning it on shows the truth
  return {
    treadmill,
    pendingTreadmill: pending,
    importFailedAt: active ? importFailedAt : undefined,
    importFailedActivitiesOnly: activitiesOnly,
    active,
    settled: !active || plan === undefined || passEnded,
  };
}
