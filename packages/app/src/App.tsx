import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ComponentProps } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  InvalidRequestError,
  chainEnd,
  checkRunSummary,
  countedRuns,
  distanceMetres,
  logFor,
  personalRecords,
  resolveZones,
  summarize,
  unlinkRun,
  withRepKph,
} from '@openrun/engine';
import type {
  ActivityRecord,
  DistanceUnit,
  FitnessEntry,
  HrSetting,
  IsoDate,
  LoadHr,
  Plan,
  Proposal,
  RaceResult,
  RunRecord,
  RunSummary,
} from '@openrun/engine';
import { BackLink } from './components/BackLink';
import { ChangePreview } from './components/ChangePreview';
import { SetupData } from './components/ExportRows';
import { HealthHistoryCard } from './components/HealthHistoryCard';
import { GoalTimeSheet } from './components/GoalTimeSheet';
import { ReplaceSheet } from './components/ReplaceSheet';
import { AppNotices } from './components/AppNotices';
import { TabBar } from './components/TabBar';
import type { ProgressView } from './components/VolumeSection';
import { WatchPermissionSheet } from './components/WatchPermissionSheet';
import { Icon } from './components/ui/Icon';
import { Notice } from './components/ui/Notice';
import { archivePlan, loadArchive, loadArchived, setArchivedResult } from './lib/archiveStore';
import {
  LinedStartError,
  advance,
  applyProposal,
  dismissGoal,
  followerStart,
  lineUp,
  newChainState,
  nextFitnessLog,
  rebuildNext,
  recordChange,
  removeLined,
  replaceCurrent,
  seedFitnessLog,
  setRaceResult,
  undoTo,
  updatePlan,
  withCurrent,
  withNext,
} from '@openrun/training';
import type { Archive, ArchivedPlan, ChainState, PlanState } from '@openrun/training';
import { defaultDate, findSession, localToday } from './lib/dates';
import { collectExport, hasOtherData } from './lib/export/collect';
import { loadFitnessLog, saveFitnessLog } from './lib/fitnessLog';
import { loadHrSetting, saveHrSetting } from './lib/hrSetting';
import { pendingTreadmill as waitingTreadmill } from './lib/import/importState';
import { ImportInvariantError } from './lib/import/runImport';
import type { PassResult } from './lib/import/runImport';
import { useBackfill } from './lib/import/useBackfill';
import { useHealthHistory } from './lib/import/useHealthHistory';
import { useRunImport } from './lib/import/useRunImport';
import { goBack, replaceHash } from './lib/navigation';
import type { Loaded } from './lib/planSource';
import { loadPlan, newId, saveChain } from './lib/planStore';
import type { Propose } from './lib/planStore';
import { deleteActivities, loadActivities, saveActivities } from './lib/activityStore';
import { deleteRuns, loadRuns, saveRuns, saveSummaries } from './lib/runStore';
import { parseHash, setupHash, toHash } from './lib/route';
import type { Route } from './lib/route';
import { applyTheme, loadTheme } from './lib/theme';
import { planName } from './lib/session';
import { useSplashOver } from './lib/splash';
import { requestToDraft } from './lib/setup/draft';
import { loadDraft, saveDraft } from './lib/setup/storage';
import {
  onStorageWriteError,
  readStorage,
  readWriteStorage,
  trackStore,
  writeStorage,
} from './lib/storage';
import { UnitContext, deviceUnit, loadUnit, saveUnit } from './lib/unit';
import { useHealthBirthDate } from './lib/useHealthBirthDate';
import { useToday } from './lib/useToday';
import { loadIndoor, pruneIndoor, pruneTakenOver, saveIndoor } from './lib/watch/indoor';
import { isWatchOff, useWatchSync } from './lib/watch/useWatchSync';
import type { Wiped } from './lib/wipe/launch';
import { hasLeftovers } from './lib/wipe/leftovers';
import { Activity } from './screens/Activity';
import { Fitness } from './screens/Fitness';
import { Records } from './screens/Records';
import { Picker } from './screens/Picker';
import { PaceInsights } from './screens/PaceInsights';
import { PlanScreen } from './screens/PlanScreen';
import { RunRoute } from './screens/RunScreen';
import { Settings } from './screens/Settings';
import { Zones } from './screens/Zones';
import { SetupRoute } from './screens/setup/SetupRoute';
import { Today } from './screens/Today';
import { Workout } from './screens/Workout';
import { useHashRoute } from './useHashRoute';

type Pending = {
  proposal: Proposal;
  label: string;
  afterApply: ((plan: Plan) => void) | undefined;
  // What the proposal was made from
  plan: Plan;
  pendingIds: readonly string[];
};

const INVALID_NOTICE = "Your saved plan couldn't be read, so let's set up a new one.";
const WIPE_FAILED_NOTICE = "Couldn't finish deleting your data. Reopen openRun to try again.";
const WATCH_LEFT_NOTICE =
  'Workouts may still be on your Watch. openRun will keep trying to remove them.';
const UNSAVED_NOTICE =
  "Couldn't save on this device. This change will be lost when you close the app.";
const LOG_UNSAVED_NOTICE =
  "Your fitness history couldn't be saved. It will be rebuilt from your plan.";
const RESULT_UNARCHIVED_NOTICE =
  "Your result is saved on your plan but couldn't be added to Past plans.";
// The plan id of the follower in a past workout route
const NEXT = 'next';

// A read-only view never calls what changes a plan
const refuse = () => {
  throw new Error('A read-only plan cannot be changed');
};

// The plan of a read-only view: an archive id, or NEXT for the follower
function viewedId(route: Route): string | undefined {
  switch (route.name) {
    case 'past':
      return route.id;
    case 'next':
      return NEXT;
    case 'pastWorkout':
      return route.plan;
    default:
      return undefined;
  }
}

const sameLog = (a: readonly FitnessEntry[], b: readonly FitnessEntry[]) =>
  a.length === b.length && a.every((e, i) => e === b[i]);

// stored: false when the log was seeded or brought up to the plan, so it still has to be saved.
// A stored log follows the plan, which may have been saved while its log write failed.
// writable: false when an unreadable log could not be copied aside, so it is never overwritten
// rebuilt: the stored log was unreadable and was seeded again
function loadInitialFitness(chain: ChainState | undefined): {
  log: FitnessEntry[];
  stored: boolean;
  writable: boolean;
  rebuilt: boolean;
} {
  const loaded = loadFitnessLog(readWriteStorage);
  if (loaded.kind === 'ok') {
    if (chain === undefined)
      return { log: loaded.log, stored: true, writable: true, rebuilt: false };
    const log = nextFitnessLog(loaded.log, undefined, chain, localToday(new Date()));
    return { log, stored: sameLog(log, loaded.log), writable: true, rebuilt: false };
  }
  return {
    log: seedFitnessLog(loadArchive(readStorage).entries, chain?.current.plan),
    stored: false,
    writable: loaded.kind === 'none' || loaded.kept,
    rebuilt: loaded.kind === 'rejected',
  };
}

const ARCHIVE_FAILED_NOTICE =
  "Your finished plan couldn't be saved under Past plans, so the next plan hasn't started. Free up space on this device or reopen the app to try again.";

// A plan the engine rejects still names its request, so setup starts from it unless a draft is in
// progress. The follower is built again, as a stored one may have been dropped as unreadable
// unit: undefined when there is neither a stored choice nor a plan, so the region suggests one
// linedDropped: why a stored lined-up request was dropped, so another follower was built
function loadInitial(): {
  chain: ChainState | undefined;
  invalid: boolean;
  unit: DistanceUnit | undefined;
  linedDropped?: string;
} {
  const stored = loadUnit(readStorage);
  const loaded = loadPlan(readWriteStorage);
  if (loaded.status === 'ok') {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { status, linedDropped, ...chain } = loaded;
    const unit = stored ?? 'km';
    return {
      chain: rebuildNext(chain, unit),
      invalid: false,
      unit,
      ...(linedDropped !== undefined && { linedDropped }),
    };
  }
  if (loaded.status === 'invalid' && loaded.request && loadDraft(readStorage) === undefined) {
    saveDraft(writeStorage, requestToDraft(loaded.request));
  }
  return { chain: undefined, invalid: loaded.status === 'invalid', unit: stored };
}

// An archive id is the chain's currentId, which a document of version 1 only keeps once saved, so
// the chain goes to disk before its first archive entry. failed: an entry could not be written
function archiveAfterSaving(chain: ChainState): { archive: Archive; failed: () => boolean } {
  let saved = false;
  let failed = false;
  const archive: Archive = (entry) => {
    if (!saved) saved = saveChain(writeStorage, chain);
    failed = !saved || !archivePlan(readWriteStorage, entry);
    return !failed;
  };
  return { archive, failed: () => failed };
}

// After a delete that could not be finished nothing may be shown, read from Health or planned: what
// is left is deleted at the next launch, and nothing can be saved until then
export function App({ wiped }: { wiped?: Wiped | undefined }) {
  if (wiped === 'failed') {
    return (
      <main className="shell">
        <div className="plan">
          <Notice role="status" text={<h1>{WIPE_FAILED_NOTICE}</h1>} />
        </div>
      </main>
    );
  }
  return <OpenApp deleted={wiped} />;
}

// deleted: how the delete of all data before this launch ended; undefined without one
function OpenApp({ deleted }: { deleted: Exclude<Wiped, 'failed'> | undefined }) {
  const [initial] = useState(loadInitial);
  const [loadedPlan, setLoadedPlan] = useState(initial.chain);
  // The newest chain, also before App re-renders with it, so a late save never undoes a newer one
  const latest = useRef(initial.chain);
  const [initialFitness] = useState(() => loadInitialFitness(initial.chain));
  const [fitness, setFitness] = useState(initialFitness.log);
  // The newest fitness log, kept beside latest so stores in one tick build on each other
  const latestFitness = useRef(initialFitness.log);
  // False while the newest log is not on disk, so the next store writes it; an empty log counts as
  // stored, as there is nothing to write
  const logStored = useRef(initialFitness.stored || initialFitness.log.length === 0);
  // The log is not on disk after a save attempt
  const [logUnsaved, setLogUnsaved] = useState(!initialFitness.writable);
  const [pending, setPending] = useState<Pending>();
  // Opened from a preview that warns the race is close
  const [goalTimeOpen, setGoalTimeOpen] = useState(false);
  // A plan picked from the fixtures, waiting for the runner to agree to abandon the current one
  const [replacing, setReplacing] = useState<Loaded>();
  const [unsaved, setUnsaved] = useState(false);
  // The Activity period, kept while the runner opens a run or the records and comes back
  const [progressView, setProgressView] = useState<ProgressView>(() => ({
    period: 'month',
    anchor: localToday(new Date()),
  }));
  // A result given during the recovery that is on the plan but not on the archived race plan
  // The id of the recovery whose race result could not reach Past plans
  const [resultUnarchived, setResultUnarchived] = useState<string>();
  // Cleared once the runner lines up a plan again
  const [linedDropped, setLinedDropped] = useState(initial.linedDropped);
  // Changed to start setup again from the stored draft
  const [setupKey, setSetupKey] = useState(0);
  // The current plan is over, or being replaced, but could not be archived
  const [archiveFailed, setArchiveFailed] = useState(false);
  // A write that failed after store() returned; stays until relaunch
  const [writeFailed, setWriteFailed] = useState(false);
  const [indoor, setIndoor] = useState<readonly string[]>(() => loadIndoor(readStorage));
  // indexReadable false: the stored run list is unreadable and no run can be saved
  const [{ runs, dropped, indexReadable }, setRuns] = useState(() => loadRuns(readWriteStorage));
  const runIds = useMemo(() => runs.map((r) => r.id), [runs]);
  const [{ activities }, setActivities] = useState(() => loadActivities(readWriteStorage));
  const activityIds = useMemo(() => new Set(activities.map((a) => a.id)), [activities]);
  // Held in state so the run screen shows new zones as soon as they are saved
  const [hrSetting, setHrSetting] = useState(() =>
    loadHrSetting(readStorage, localToday(new Date())),
  );
  const { route, date: routeDate, go } = useHashRoute();
  const today = useToday();
  const splashOver = useSplashOver();
  const {
    access: historyAccess,
    readBackAsked,
    ask: askHistory,
    askReadBack,
    refresh: refreshHistory,
  } = useHealthHistory();
  const importOn = !isWatchOff() || historyAccess === 'asked';
  const healthBirthDate = useHealthBirthDate(
    route.name === 'today' ||
      route.name === 'run' ||
      route.name === 'zones' ||
      route.name === 'settings',
    importOn,
  );
  const maxHr = resolveZones(hrSetting, healthBirthDate, today)?.maxHr;
  const loadHr: LoadHr = {
    ...(maxHr !== undefined && { maxHr }),
    ...(hrSetting.restHr !== undefined && { restHr: hrSetting.restHr }),
  };
  const [unit, setUnit] = useState<DistanceUnit>(initial.unit ?? 'km');
  // True until the runner picks a unit or makes the first plan; the region may still set it
  const unitUndecided = useRef(initial.unit === undefined);
  // A unit that is not on disk yet, so the next store writes it
  const unsavedUnit = useRef<DistanceUnit | undefined>(undefined);
  const [theme, setTheme] = useState(() => loadTheme(readStorage));
  const needsSetup = loadedPlan === undefined && route.name !== 'setup' && route.name !== 'plans';
  const noPlan = loadedPlan === undefined;
  // With no plan, stored runs or past plans can still be saved before starting over
  const offerExport = useMemo(
    () => noPlan && hasOtherData(collectExport(readStorage, localToday(new Date()))),
    [noPlan],
  );
  const offerDelete = useMemo(() => noPlan && hasLeftovers(readStorage), [noPlan]);
  // Read again when the chain changes, as a switch adds an entry
  const archive = useMemo(
    () =>
      route.name === 'plan' && loadedPlan
        ? loadArchive(readStorage)
        : { entries: [], dropped: 0, indexReadable: true },
    [route.name, loadedPlan],
  );

  // Reports whether no unit is left to save
  const keepUnit = (): boolean => {
    if (unsavedUnit.current === undefined) return true;
    if (!saveUnit(writeStorage, unsavedUnit.current)) return false;
    unsavedUnit.current = undefined;
    return true;
  };

  // Reports whether the plan was saved; a fitness log that cannot be saved does not hold it back.
  // The log is written only after its plan, so it never names a change the stored plan lacks
  const store = (chain: ChainState): boolean => {
    const log = nextFitnessLog(
      latestFitness.current,
      latest.current,
      chain,
      localToday(new Date()),
    );
    latest.current = chain;
    const saved = saveChain(writeStorage, chain);
    if (!sameLog(log, latestFitness.current)) {
      latestFitness.current = log;
      setFitness(log);
      logStored.current = false;
    }
    if (saved && !logStored.current && initialFitness.writable) {
      logStored.current = saveFitnessLog(writeStorage, log);
    }
    setUnsaved(!saved || !keepUnit());
    setLogUnsaved(!initialFitness.writable || !logStored.current);
    setLoadedPlan(chain);
    return saved;
  };

  const currentChain = (): ChainState => {
    if (latest.current === undefined) throw new Error('No plan to change');
    return latest.current;
  };

  // A change to the current plan also rebuilds the plan that follows it
  const change = (f: (current: PlanState) => PlanState): boolean => {
    const chain = currentChain();
    return store(withCurrent(chain, f(chain.current), unit));
  };

  // Labels follow at once. The plan that follows is built again; of the current plan only one by
  // time takes the unit here
  const chooseUnit = (next: DistanceUnit) => {
    unitUndecided.current = false;
    unsavedUnit.current = next;
    setUnit(next);
    const chain = latest.current;
    if (chain === undefined) setUnsaved(!keepUnit());
    else store(withCurrent(chain, chain.current, next));
  };

  // Moves past every plan boundary today has passed
  const advanceChain = () => {
    const chain = latest.current;
    if (chain === undefined) return;
    const { archive, failed } = archiveAfterSaving(chain);
    const next = advance(chain, localToday(new Date()), archive, new Date().toISOString(), unit);
    setArchiveFailed(failed());
    if (next !== chain) store(next);
  };
  const advanceRef = useRef(advanceChain);
  advanceRef.current = advanceChain;

  // Logs finished watch runs; a move to the day the runner ran it can be undone. A follower the
  // import changed is stored as it is. It is built again at the next launch or change to the
  // current plan, which keeps its logs by planned id, each on its session's planned day, but not a
  // move the import made in it
  const saveImport = (plan: Plan, next: Plan | undefined, moved: PassResult['moved']): boolean => {
    const chain = currentChain();
    let changed = chain;
    const first = moved[0];
    if (first !== undefined) {
      const session = findSession(plan, first.sessionId);
      if (session?.kind !== 'run')
        throw new ImportInvariantError(`No run ${first.sessionId} after the import`);
      const label = `Moved ${session.name} to the day you ran it`;
      changed = withCurrent(
        chain,
        recordChange(
          chain.current,
          plan,
          { id: newId(new Date()), label },
          new Date().toISOString(),
        ),
        unit,
      );
    } else if (plan !== chain.current.plan) {
      changed = withCurrent(chain, updatePlan(chain.current, plan), unit);
    }
    return store(next === undefined ? changed : withNext(changed, next));
  };
  const showSummaries = (summaries: readonly RunSummary[]) => {
    const ids = new Set(summaries.map((r) => r.id));
    setRuns((prev) => ({
      ...prev,
      runs: [...prev.runs.filter((r) => !ids.has(r.id)), ...summaries].sort(
        (a, b) => Date.parse(b.end) - Date.parse(a.end),
      ),
    }));
  };
  const saveRunRecords = async (records: readonly RunRecord[]): Promise<boolean> => {
    if (!(await saveRuns(readWriteStorage, trackStore(), records))) return false;
    showSummaries(records.map(summarize));
    return true;
  };
  const removeRuns = async (ids: readonly string[], plan: Plan): Promise<boolean> => {
    // Plan first, so a failed save leaves the records in place to delete again
    if (!change((current) => updatePlan(current, plan))) return false;
    if (!(await deleteRuns(readWriteStorage, trackStore(), ids))) return false;
    const gone = new Set(ids);
    setRuns((prev) => ({ ...prev, runs: prev.runs.filter((r) => !gone.has(r.id)) }));
    return true;
  };
  const saveActivityRecords = (records: ActivityRecord[]): boolean => {
    if (!saveActivities(readWriteStorage, records)) return false;
    setActivities(loadActivities(readWriteStorage));
    return true;
  };
  const removeActivities = (ids: string[]): boolean => {
    if (!deleteActivities(readWriteStorage, ids)) return false;
    setActivities(loadActivities(readWriteStorage));
    return true;
  };
  // The watch state re-renders App whenever the loop is turned off or on. With the loop off, runs
  // are still recorded for Progress, without logging them in the plan
  const {
    treadmill,
    pendingTreadmill,
    importFailedAt,
    importFailedActivitiesOnly,
    active: importing,
    settled: importSettled,
  } = useRunImport({
    plan: loadedPlan?.current.plan,
    next: loadedPlan?.next?.plan,
    ids: loadedPlan && {
      current: loadedPlan.currentId,
      ...(loadedPlan.next && { next: loadedPlan.next.id }),
    },
    enabled: importOn,
    recordOnly: isWatchOff(),
    save: saveImport,
    runIds,
    saveRuns: saveRunRecords,
    removeRuns,
    activityIds,
    saveActivities: saveActivityRecords,
    removeActivities,
    // A run on the last day of a plan is logged in it before the plan is archived
    onPassEnd: () => advanceRef.current(),
  });
  // A treadmill run waiting for its speeds is done, so it is not sent to the watch again
  const pendingIds = useMemo(() => pendingTreadmill.map((t) => t.sessionId), [pendingTreadmill]);
  const currentPlan = loadedPlan?.current.plan;
  const nextPlan = loadedPlan?.next?.plan;
  // The watch week runs on into the follower
  const watchPlans = useMemo(
    () => currentPlan && (nextPlan ? [currentPlan, nextPlan] : [currentPlan]),
    [currentPlan, nextPlan],
  );
  const {
    state: watch,
    askPermission,
    notNow,
    turnOn,
    turnOff,
    clearFailed,
  } = useWatchSync(
    watchPlans,
    indoor,
    pendingIds,
    historyAccess === undefined ? undefined : historyAccess === 'asked',
    unit,
  );
  const backfill = useBackfill({
    active: historyAccess === 'asked',
    storedIds: runIds,
    saveRuns: saveRunRecords,
  });
  const historyCard = ((): ComponentProps<typeof HealthHistoryCard> | undefined => {
    if (historyAccess === 'notAsked') return { kind: 'ask', onAsk: () => void askHistory() };
    if (historyAccess !== 'asked') return undefined;
    if (backfill.failed) return { kind: 'failed' };
    const { progress, done } = backfill;
    if (!done) return { kind: 'reading', ...progress };
    return progress?.total === 0 && runs.length === 0 && dropped === 0
      ? { kind: 'noneFound' }
      : undefined;
  })();
  const counted = useMemo(() => countedRuns(runs), [runs]);
  const records = useMemo(() => personalRecords(counted), [counted]);
  const recordsPending = historyAccess === 'asked' && !backfill.done && !backfill.failed;

  useEffect(() => onStorageWriteError(() => setWriteFailed(true)), []);

  // Writes a seeded or reconciled log; an empty one is not written. It runs before the launch
  // advance's store
  useEffect(() => {
    if (initialFitness.writable && !initialFitness.stored && initialFitness.log.length > 0) {
      logStored.current = saveFitnessLog(writeStorage, latestFitness.current);
      setLogUnsaved(!logStored.current);
    }
  }, [initialFitness]);

  useEffect(() => {
    if (needsSetup) replaceHash(setupHash('kind'));
  }, [needsSetup]);

  useEffect(() => {
    if (!unitUndecided.current) return;
    void deviceUnit().then((suggested) => {
      if (unitUndecided.current) setUnit(suggested);
    });
  }, []);

  // A page on the day that was today moves to the new one; a day the runner chose stays. Before
  // paint, so the old day is never shown as yesterday. The hash is read, as the rendered route is
  // still the old one while a page transition waits
  const lastToday = useRef(today);
  useLayoutEffect(() => {
    const open = parseHash(window.location.hash);
    if (open.date !== undefined && open.date === lastToday.current && open.date !== today) {
      go(open.route, today, { replace: true });
    }
    lastToday.current = today;
  }, [today, go]);

  // A notification can open another page under a preview, which was made for the page before
  const page = 'id' in route ? `${route.name}/${route.id}` : route.name;
  useLayoutEffect(() => {
    setPending(undefined);
    setGoalTimeOpen(false);
  }, [page]);

  // While runs are imported, the passes advance the chain as they end
  useEffect(() => {
    if (importing) return;
    advanceRef.current();
    const onVisible = () => {
      if (document.visibilityState === 'visible') advanceRef.current();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [importing, today]);

  // A plan that cannot be archived is not replaced
  const selectRequest = (next: Loaded) => {
    const chain = latest.current;
    if (chain === undefined) {
      unitUndecided.current = false;
      unsavedUnit.current = unit;
      store(rebuildNext(newChainState(next.plan, newId(new Date())), unit));
    } else {
      const { archive, failed } = archiveAfterSaving(chain);
      const replaced = replaceCurrent(
        chain,
        next.plan,
        newId(new Date()),
        archive,
        new Date().toISOString(),
        unit,
      );
      setArchiveFailed(failed());
      if (failed()) return;
      store(replaced);
    }
    go({ name: 'today' }, defaultDate(next.plan, localToday(new Date())));
  };

  if (needsSetup) return null;

  if (loadedPlan === undefined) {
    let notice: string | undefined;
    if (deleted) {
      const device = Capacitor.isNativePlatform() ? 'iPhone' : 'browser';
      notice = `Your data is deleted from this ${device}.`;
      if (deleted === 'doneExceptWatch') notice += ` ${WATCH_LEFT_NOTICE}`;
    } else if (initial.invalid) notice = INVALID_NOTICE;
    return (
      <UnitContext.Provider value={unit}>
        <main className="shell">
          {route.name === 'plans' && <Picker onSelect={selectRequest} />}
          {route.name === 'setup' && (
            <SetupRoute
              step={route.step}
              hasPlan={false}
              onCreate={selectRequest}
              onUnit={chooseUnit}
              notice={notice}
              dataActions={
                <SetupData
                  version={__APP_VERSION__}
                  exportable={offerExport}
                  deletable={offerDelete}
                />
              }
            />
          )}
        </main>
      </UnitContext.Provider>
    );
  }

  const { plan, history } = loadedPlan.current;
  const { request } = plan;
  const date = routeDate ?? defaultDate(plan, today);
  const newPlan = () => {
    saveDraft(writeStorage, requestToDraft(request));
    go({ name: 'setup', step: 'kind' }, date);
  };
  // Replacing the fallback base abandons nothing, so it is not asked
  const pickPlan = (next: Loaded) => {
    if (loadedPlan.fallback) selectRequest(next);
    else setReplacing(next);
  };

  const fixedStart = followerStart(plan, loadedPlan.next?.plan);
  // Changing a lined-up plan starts from it, setting one up from the current plan
  const setUpNext = () => {
    saveDraft(writeStorage, {
      ...requestToDraft(loadedPlan.lined ?? request),
      mode: 'next',
      ...(fixedStart !== undefined && { startDate: fixedStart }),
    });
    go({ name: 'setup', step: 'kind' }, date);
  };
  // A plan lined up on an open-ended base takes over on its start day, at the next advance. The
  // base sessions it takes over share their ids with its own, so their treadmill choices go
  const lineUpNext = (next: Loaded): boolean => {
    let chain: ChainState;
    try {
      chain = lineUp(currentChain(), next.request, localToday(new Date()), unit);
    } catch (e) {
      if (!(e instanceof LinedStartError)) throw e;
      // Midnight passed with the preview open. Setup resumes the kept draft without the start that
      // has come, so the runner picks it again
      setSetupKey((k) => k + 1);
      go({ name: 'setup', step: 'start' }, date, { replace: true });
      return false;
    }
    store(chain);
    setLinedDropped(undefined);
    const kept = pruneTakenOver(indoor, chain.current.plan, chain.next?.plan);
    if (kept.length !== indoor.length) {
      if (!saveIndoor(writeStorage, kept)) setUnsaved(true);
      setIndoor(kept);
    }
    go({ name: 'plan' }, date);
    return true;
  };
  // During the recovery the race plan is archived already, so the result also goes onto its entry
  const saveRaceResult = (result: RaceResult) => {
    const chain = currentChain();
    const saved = store(setRaceResult(chain, result, localToday(new Date()), pendingIds, unit));
    if (chain.current.plan.request.kind !== 'recovery') return;
    const archived =
      chain.raceId !== undefined && setArchivedResult(readWriteStorage, chain.raceId, result);
    setResultUnarchived(saved && !archived ? chain.currentId : undefined);
  };
  // After the race the stored result is of the plan before this one
  const goalResult = request.kind === 'race' ? loadedPlan.raceResult : undefined;
  const goal =
    loadedPlan.fallback && !loadedPlan.goalDismissed && loadedPlan.lined === undefined
      ? { onPick: setUpNext, onDismiss: () => store(dismissGoal(currentChain())) }
      : undefined;
  // Asked for during the recovery after a race, until it is given
  const recoveryResult =
    request.kind === 'recovery' && loadedPlan.raceResult === undefined
      ? {
          distanceM: distanceMetres(request.recoveringFrom.distance),
          date: request.recoveringFrom.date,
          onSave: saveRaceResult,
        }
      : undefined;

  const propose: Propose = (proposal, label, afterApply) =>
    setPending({ proposal, label, afterApply, plan, pendingIds });

  const apply = ({ proposal, label, afterApply }: Pending) => {
    change((current) =>
      applyProposal(current, proposal, { id: newId(new Date()), label }, new Date().toISOString()),
    );
    setPending(undefined);
    afterApply?.(currentChain().current.plan);
  };

  // The session just set stays even when past, so a run already done can still be marked
  const setTreadmill = (sessionId: string, on: boolean) => {
    const others = pruneIndoor(
      indoor.filter((id) => id !== sessionId),
      plan,
      today,
    );
    const next = on ? [...others, sessionId] : others;
    setUnsaved(!saveIndoor(writeStorage, next) || !keepUnit());
    setIndoor(next);
  };

  const saveZones = (next: HrSetting): boolean => {
    setHrSetting(next);
    return saveHrSetting(writeStorage, next);
  };

  const undo = (id: string) => change((current) => undoTo(current, id, pendingIds));
  const update = (plan: Plan) => change((current) => updatePlan(current, plan));

  // Treadmill speeds typed for a recorded run also go into that run's snapshot
  const saveLog = (next: Plan, sessionId: string) => {
    update(next);
    const log = logFor(next, sessionId);
    if (log?.where !== 'treadmill' || log.repKph === undefined) return;
    const record = runs.find((r) => r.id === log.runId);
    if (record?.planned === undefined) return;
    let withSpeeds: RunSummary;
    try {
      withSpeeds = checkRunSummary(withRepKph(record, log.repKph, 'treadmill', log.repUnit));
    } catch (e) {
      if (!(e instanceof InvalidRequestError)) throw e;
      console.warn(`Keeping the run ${record.id} without the typed speeds: ${e.message}`);
      return;
    }
    if (!saveSummaries(readWriteStorage, [withSpeeds])) {
      setUnsaved(true);
      return;
    }
    showSummaries([withSpeeds]);
  };

  // The follower (id 'next') or a past plan, for the read-only views; a string says why it is
  // not shown
  const viewed = (
    id: string,
  ):
    | (Pick<ArchivedPlan, 'id' | 'plan' | 'end' | 'raceResult'> & {
        title: string;
        outcome?: ArchivedPlan['outcome'];
        archivedOn?: IsoDate;
      })
    | string => {
    if (id === NEXT) {
      const { next } = loadedPlan;
      return next
        ? { id: next.id, plan: next.plan, title: planName(next.plan.request, unit) }
        : 'No plan follows this one yet.';
    }
    const loaded = loadArchived(readStorage, id);
    if (loaded.kind === 'missing') return 'This plan is not in Past plans.';
    if (loaded.kind === 'unreadable') return "This plan couldn't be read.";
    const { entry } = loaded;
    return {
      id: entry.id,
      plan: entry.plan,
      title: planName(entry.plan.request, unit),
      outcome: entry.outcome,
      archivedOn: localToday(new Date(entry.archivedAt)),
      ...(entry.end !== undefined && { end: entry.end }),
      ...(entry.raceResult && { raceResult: entry.raceResult }),
    };
  };
  const viewId = viewedId(route);
  const viewedPlan = viewId === undefined ? undefined : viewed(viewId);
  const view = typeof viewedPlan === 'string' ? undefined : viewedPlan;
  const notViewed = typeof viewedPlan === 'string' && (
    <div className="plan">
      <Notice text={<h1>{viewedPlan}</h1>}>
        <BackLink
          className="button button-primary"
          href={toHash({ name: 'plan' }, date)}
          label="Plan"
        />
      </Notice>
    </div>
  );

  const deleteRun = async (id: string): Promise<boolean> => {
    if (!(await removeRuns([id], unlinkRun(plan, id)))) return false;
    // The runner may have left the page while the files were deleted
    const { route: open } = parseHash(window.location.hash);
    if (open.name === 'run' && open.id === id) goBack(toHash({ name: 'activity' }, date));
    return true;
  };

  const notices = [
    ...(unsaved || writeFailed ? [UNSAVED_NOTICE] : []),
    // The plan notice already covers a change whose plan was not saved
    ...(logUnsaved && !(unsaved || writeFailed) ? [LOG_UNSAVED_NOTICE] : []),
    ...(resultUnarchived === loadedPlan.currentId ? [RESULT_UNARCHIVED_NOTICE] : []),
    ...(linedDropped === undefined
      ? []
      : [`Your lined-up plan couldn't be restored: ${linedDropped}`]),
    ...(archiveFailed ? [ARCHIVE_FAILED_NOTICE] : []),
  ];

  const warnings = <AppNotices notices={notices} />;
  // A workout shows them itself, under its hero
  const onWorkout =
    route.name === 'workout' || (route.name === 'pastWorkout' && view !== undefined);
  const tabbed = route.name === 'today' || route.name === 'plan' || route.name === 'activity';

  return (
    <UnitContext.Provider value={unit}>
      <main className={tabbed ? 'shell shell-tabs' : 'shell'}>
        {!onWorkout && warnings}
        {route.name === 'today' && (
          <Today
            plan={plan}
            next={loadedPlan.next?.plan}
            date={date}
            today={today}
            go={go}
            runs={runs}
            activities={activities}
            hr={loadHr}
            pendingIds={pendingIds}
            pendingTreadmill={pendingTreadmill}
            indoor={indoor}
            goalResult={goalResult}
            propose={propose}
            update={update}
            saveLog={saveLog}
            watch={watch}
            onTurnOn={turnOn}
            importSettled={importSettled}
            {...(importFailedAt !== undefined && { importFailedAt, importFailedActivitiesOnly })}
            goal={goal}
            raceResult={recoveryResult}
          />
        )}
        {route.name === 'insights' && <PaceInsights plan={plan} date={date} today={today} />}
        {route.name === 'plan' && (
          <PlanScreen
            activities={activities}
            plan={plan}
            date={date}
            today={today}
            history={history}
            onNewPlan={newPlan}
            onUndo={undo}
            pendingIds={pendingIds}
            goalResult={goalResult}
            propose={propose}
            chain={loadedPlan}
            archive={archive}
            onLineUp={setUpNext}
            onRemoveLined={() => store(removeLined(currentChain(), unit))}
          />
        )}
        {notViewed}
        {view && viewId !== undefined && (route.name === 'past' || route.name === 'next') && (
          <PlanScreen
            activities={activities}
            plan={view.plan}
            date={date}
            today={today}
            readOnly={{
              title: view.title,
              id: viewId,
              pendingIds: waitingTreadmill(view.plan, view.id, treadmill).map((t) => t.sessionId),
              ...(view.outcome && { outcome: view.outcome }),
              ...(view.end !== undefined && { end: view.end }),
              ...(view.archivedOn !== undefined && { archivedOn: view.archivedOn }),
              ...(view.raceResult && { goalResult: view.raceResult }),
            }}
          />
        )}
        {view && route.name === 'pastWorkout' && (
          <Workout
            key={`${route.plan}/${route.id}`}
            plan={view.plan}
            date={date}
            id={route.id}
            today={today}
            propose={refuse}
            go={go}
            update={refuse}
            indoor={indoor}
            setTreadmill={refuse}
            pendingTreadmill={[]}
            runs={runs}
            activities={activities}
            notices={warnings}
            watch={watch}
            onTurnOn={refuse}
            readOnly={{
              back: toHash(
                route.plan === NEXT ? { name: 'next' } : { name: 'past', id: route.plan },
                date,
              ),
            }}
          />
        )}
        {route.name === 'activity' && (
          <Activity
            runs={runs}
            counted={counted}
            records={records}
            fitness={fitness}
            activities={activities}
            date={date}
            today={today}
            indexReadable={indexReadable}
            dropped={dropped}
            history={historyCard}
            view={progressView}
            onView={setProgressView}
            recordsPending={recordsPending}
          />
        )}
        {route.name === 'fitness' && (
          <Fitness log={fitness} date={date} today={today} rebuilt={initialFitness.rebuilt} />
        )}
        {route.name === 'records' && (
          <Records records={records} pending={recordsPending} date={date} today={today} />
        )}
        {route.name === 'run' && (
          <RunRoute
            key={route.id}
            run={runs.find((r) => r.id === route.id)}
            zones={resolveZones(hrSetting, healthBirthDate, today)}
            date={date}
            plan={plan}
            {...(!recordsPending && { records })}
            onDelete={() => deleteRun(route.id)}
          />
        )}
        {route.name === 'zones' && (
          <Zones
            setting={hrSetting}
            healthBirthDate={healthBirthDate}
            today={today}
            onSave={saveZones}
            date={date}
          />
        )}
        {route.name === 'settings' && (
          <Settings
            date={date}
            native={Capacitor.isNativePlatform()}
            plan={plan}
            today={today}
            pendingIds={pendingIds}
            propose={propose}
            unit={unit}
            onUnit={chooseUnit}
            zones={resolveZones(hrSetting, healthBirthDate, today)}
            watch={watch}
            clearFailed={clearFailed}
            onWatchOn={turnOn}
            onWatchOff={turnOff}
            health={{
              access: historyAccess,
              readBackAsked,
              onAllow: () => void askReadBack(),
            }}
            theme={theme}
            onTheme={(next) => {
              applyTheme(next);
              setTheme(next);
            }}
            version={__APP_VERSION__}
          />
        )}
        {route.name === 'plans' && (
          <Picker
            back={
              <BackLink className="icon-button" href={toHash({ name: 'plan' }, date)} label="Plan">
                <Icon name="back" />
              </BackLink>
            }
            current={request}
            onSelect={pickPlan}
          />
        )}
        {route.name === 'workout' && (
          <Workout
            // The next plan can have a session of the same id
            key={`${loadedPlan.currentId}/${route.id}`}
            plan={plan}
            date={date}
            id={route.id}
            today={today}
            until={chainEnd(plan, loadedPlan.next?.plan)}
            propose={propose}
            go={go}
            update={(next) => saveLog(next, route.id)}
            indoor={indoor}
            setTreadmill={setTreadmill}
            pendingTreadmill={pendingTreadmill}
            runs={runs}
            activities={activities}
            notices={warnings}
            watch={watch}
            onTurnOn={turnOn}
            onRaceResult={request.kind === 'race' ? saveRaceResult : undefined}
            raceResult={goalResult}
          />
        )}
        {route.name === 'setup' && (
          <SetupRoute
            key={setupKey}
            step={route.step}
            hasPlan
            confirmReplace={!loadedPlan.fallback}
            fixedStart={fixedStart}
            onCreate={selectRequest}
            onLineUp={lineUpNext}
          />
        )}
      </main>
      {tabbed && <TabBar active={route.name} date={date} />}
      {watch.kind === 'needsPermission' && splashOver && (
        <WatchPermissionSheet
          watchDenied={watch.watchDenied === true}
          // The watch sheet asks for more than Progress needs, so it also answers Progress's ask
          onContinue={() => void askPermission().then(refreshHistory)}
          onNotNow={notNow}
        />
      )}
      {replacing && (
        <ReplaceSheet
          onConfirm={() => {
            setReplacing(undefined);
            selectRequest(replacing);
          }}
          onCancel={() => setReplacing(undefined)}
        />
      )}
      {pending && (
        <ChangePreview
          proposal={pending.proposal}
          label={pending.label}
          outdated={pending.plan !== plan || pending.pendingIds !== pendingIds}
          onApply={() => apply(pending)}
          onCancel={() => setPending(undefined)}
          onChangeGoalTime={() => {
            setPending(undefined);
            setGoalTimeOpen(true);
          }}
        />
      )}
      {goalTimeOpen && (
        <GoalTimeSheet plan={plan} propose={propose} onClose={() => setGoalTimeOpen(false)} />
      )}
    </UnitContext.Provider>
  );
}
