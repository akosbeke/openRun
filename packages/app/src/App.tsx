import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import type { ComponentProps } from 'react';
import { Capacitor } from '@capacitor/core';
import { RunImport, WatchScheduler } from '@plansays/capacitor-watch';
import type { WatchStatus } from '@plansays/capacitor-watch';
import {
  InvalidRequestError,
  chainEnd,
  countedRuns,
  distanceMetres,
  personalRecords,
  resolveZones,
  withCopies,
} from '@plansays/engine';
import type {
  ChangeNote,
  DistanceUnit,
  HrSetting,
  IsoDate,
  LoadHr,
  Plan,
  Proposal,
  RaceResult,
  SessionLog,
} from '@plansays/engine';
import type { LeftByDelete } from '@plansays/text';
import { BackLink } from './components/BackLink';
import { ChangePreview } from './components/ChangePreview';
import { DemoGroup } from './components/DemoGroup';
import { DemoNote } from './components/DemoNote';
import { HealthHistoryCard } from './components/HealthHistoryCard';
import { GoalTimeSheet } from './components/GoalTimeSheet';
import type { RunLinkRequest } from './components/LinkSheet';
import { RecheckPreview } from './components/RecheckCard';
import { ReplaceSheet } from './components/ReplaceSheet';
import { AppNotices } from './components/AppNotices';
import type { AppNotice } from './components/AppNotices';
import { TabBar } from './components/TabBar';
import type { ProgressView } from './components/VolumeSection';
import { WatchPermissionSheet } from './components/WatchPermissionSheet';
import { Icon } from './components/ui/Icon';
import { Notice } from './components/ui/Notice';
import { demoGroupView, demoView, resetExample, startOwnPlan } from './demo/state';
import { loadArchive, loadArchived } from './lib/archiveStore';
import {
  LinedStartError,
  changeNote,
  followerStart,
  linkedRunIds,
  makeOperation,
  proposalOf,
} from '@plansays/training';
import type {
  ArchivedPlan,
  ChainState,
  Operation,
  OperationBody,
  PlanChangeBody,
  StartTime,
  TrainingDocument,
} from '@plansays/training';
import { isStopped, useCalendarSync } from './lib/calendar/useCalendarSync';
import type { UnreadTraining } from './lib/calendar/useCalendarSync';
import { garminRemovalText } from './lib/intervals/removalText';
import { isGarminStopped, useIntervalsSync } from './lib/intervals/useIntervalsSync';
import { defaultDate, localToday } from './lib/dates';
import { pendingTreadmill as waitingTreadmill } from './lib/import/importState';
import { useBackfill } from './lib/import/useBackfill';
import { useHealthHistory } from './lib/import/useHealthHistory';
import { useRunImport } from './lib/import/useRunImport';
import { goBack, leaveSetup, replaceHash } from './lib/navigation';
import type { Loaded } from './lib/planSource';
import { newId } from './lib/planStore';
import type { DismissArgs, Propose } from './lib/planStore';
import { parseHash, toHash } from './lib/route';
import type { Route } from './lib/route';
import { applyTheme, loadTheme } from './lib/theme';
import { useSplashOver } from './lib/splash';
import { requestToDraft } from './lib/setup/draft';
import { saveDraft } from './lib/setup/storage';
import {
  flushStorage,
  onStorageWriteError,
  readStorage,
  readWriteStorage,
  savingBlocked,
  storageHeld,
  trackStore,
  writeStorage,
} from './lib/storage';
import { retryStoredFormat } from './lib/storedFormat';
import { appConnectFlow } from './lib/sync/appSync';
import type { RefusedChange } from './lib/sync/queue';
import { useSync } from './lib/sync/useSync';
import { useLanguageSetting, useText } from './lib/text';
import { createTrainingStore, loadTrainingDocument } from './lib/trainingStore';
import type { Saved, TrainingStore } from './lib/trainingStore';
import { UnitContext, deviceUnit } from './lib/unit';
import { useHealthBirthDate } from './lib/useHealthBirthDate';
import { useToday } from './lib/useToday';
import { loadIndoor, pruneIndoor, pruneTakenOver, saveIndoor } from './lib/watch/indoor';
import { isWatchOff, useWatchSync } from './lib/watch/useWatchSync';
import { WELCOME_KEY, isWelcomed, markWelcomed } from './lib/welcome';
import { errorName } from './lib/wipe/launch';
import type { Wiped } from './lib/wipe/launch';
import { Activity } from './screens/Activity';
import { AllActivities } from './screens/AllActivities';
import { AllWeeks } from './screens/AllWeeks';
import { Changes } from './screens/Changes';
import { Fitness } from './screens/Fitness';
import { Records } from './screens/Records';
import { Picker } from './screens/Picker';
import { PaceInsights } from './screens/PaceInsights';
import { Paces } from './screens/Paces';
import { PlanEmpty, PlanScreen } from './screens/PlanScreen';
import { RunRoute } from './screens/RunScreen';
import { Settings } from './screens/Settings';
import { SettingsData } from './screens/SettingsData';
import { SettingsCalendar } from './screens/SettingsCalendar';
import { SettingsGarmin } from './screens/SettingsGarmin';
import { SettingsServer } from './screens/SettingsServer';
import { Zones } from './screens/Zones';
import { SetupRoute } from './screens/setup/SetupRoute';
import { Today } from './screens/Today';
import { TodayNoPlan } from './screens/TodayNoPlan';
import { Welcome } from './screens/Welcome';
import { Workout } from './screens/Workout';
import { YourPlans } from './screens/YourPlans';
import { ServedGroup } from './served/ServedGroup';
import { act, actionLabel, servedNotice } from './served/status';
import { useServedSession } from './served/useServedSession';
import { useWide } from './lib/wide';
import { useHashRoute } from './useHashRoute';

// The changes the server doesn't have; only the web view of a server asks
const useUnsent: typeof useServedSession = __SERVED__ ? useServedSession : () => 0;

type Pending = {
  body: PlanChangeBody;
  proposal: Proposal;
  note: ChangeNote;
  afterApply: ((plan: Plan) => void) | undefined;
  // What the proposal was made from
  plan: Plan;
  pendingIds: readonly string[];
  // The engine refused the change at the tap, such as after midnight
  refused?: true;
};

// How long the welcome waits for the Watch and Health permissions before it shows page 1
const WELCOME_READ_LIMIT_MS = 10_000;
// The plan id of the follower in a past workout route
const NEXT = 'next';

// Pages of the current plan or its follower; a past plan opens without a current plan
const needsPlan = (route: Route): boolean =>
  route.name === 'workout' ||
  route.name === 'insights' ||
  route.name === 'next' ||
  route.name === 'weeks' ||
  route.name === 'plans' ||
  route.name === 'paces' ||
  route.name === 'changes' ||
  (route.name === 'pastWorkout' && route.plan === NEXT);

const notice = (code: AppNotice['code'], text: string): AppNotice => ({ code, text });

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

// After a delete that could not be finished nothing may be shown, read from Health or planned: what
// is left is deleted at the next launch, and nothing can be saved until then
export function App({ wiped }: { wiped?: Wiped | undefined }) {
  const { deleteFailed } = useText().data.notice;
  if (wiped === 'failed') {
    return (
      <main className="shell">
        <div className="plan">
          <Notice role="status" text={<h1>{deleteFailed}</h1>} />
        </div>
      </main>
    );
  }
  return <OpenApp deleted={wiped} />;
}

const LEFT_BY_DELETE = {
  done: undefined,
  doneExceptWatch: 'watch',
  doneExceptCalendar: 'calendar',
  doneExceptWatchAndCalendar: 'watchAndCalendar',
} as const satisfies Record<Exclude<Wiped, 'failed'>, LeftByDelete | undefined>;

// deleted: how the delete of all data before this launch ended; undefined without one
function OpenApp({ deleted }: { deleted: Exclude<Wiped, 'failed'> | undefined }) {
  const [loaded] = useState(() => loadTrainingDocument(readWriteStorage, localToday(new Date())));
  const [store] = useState(() =>
    createTrainingStore(loaded.doc, {
      storage: readWriteStorage,
      tracks: trackStore,
      flush: flushStorage,
      fitnessWritable: loaded.fitnessWritable,
      fitnessStored: loaded.fitnessStored,
      held: storageHeld,
    }),
  );
  const doc = useSyncExternalStore(store.subscribe, store.doc);
  const { chain: loadedPlan, fitness, runs, activities, hr: hrSetting } = doc;
  // A stored file could not be read, so what is shown is not all there is and no plan is set up
  const [unreadable] = useState(() => !readStorage.loaded());
  // The format could not be saved at launch, and nothing is saved before it
  const [blocked, setBlocked] = useState<'blocked' | 'changed' | undefined>(() =>
    savingBlocked() ? 'blocked' : undefined,
  );
  // The log is not on disk after a save attempt
  const [logUnsaved, setLogUnsaved] = useState(!loaded.fitnessWritable);
  const [pending, setPending] = useState<Pending>();
  // Opened from a preview that warns the race is close
  const [goalTimeOpen, setGoalTimeOpen] = useState(false);
  // A plan picked from the fixtures, waiting for the runner to agree to abandon the current one
  const [replacing, setReplacing] = useState<Loaded>();
  const [unsaved, setUnsaved] = useState(false);
  // Its own, as a later save of the training doesn't save the language, nor the other way round
  const [languageUnsaved, setLanguageUnsaved] = useState(false);
  // The Activity period, kept while the runner opens a run or the records and comes back
  const [progressView, setProgressView] = useState<ProgressView>(() => ({
    period: 'month',
    anchor: localToday(new Date()),
  }));
  // A result given during the recovery that is on the plan but not on the archived race plan
  // The id of the recovery whose race result could not reach Past plans
  const [resultUnarchived, setResultUnarchived] = useState<string>();
  // Cleared once the runner lines up a plan again
  const [linedDropped, setLinedDropped] = useState(loaded.linedDropped);
  // Changed to start setup again from the stored draft
  const [setupKey, setSetupKey] = useState(0);
  // Without a plan the watch is asked about only once the runner turns it on in Settings
  const [watchTurnedOn, setWatchTurnedOn] = useState(false);
  // A past plan is not on disk, so neither are the plans after it
  const [archiveFailed, setArchiveFailed] = useState(false);
  // A write that failed after a save reported success; stays until relaunch
  const [writeFailed, setWriteFailed] = useState(false);
  const [indoor, setIndoor] = useState<readonly string[]>(() => loadIndoor(readStorage));
  // iPhone only, once per install. A restore from the welcome marks it done and restarts, so it
  // stays until then
  const [welcoming, setWelcoming] = useState(
    () => Capacitor.getPlatform() === 'ios' && !unreadable && !isWelcomed(readStorage),
  );
  // How the welcome starts; undefined while the Watch and Health permissions are read
  const [welcomeStart, setWelcomeStart] = useState<{
    watchSupported: boolean;
    // With WorkoutKit, also when no Watch is paired
    schedules: boolean;
    permissionsAsked: boolean;
  }>();
  const runIds = useMemo(() => runs.map((r) => r.id), [runs]);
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
  // Before any plan or choice, the region suggests the unit
  const [regionUnit, setRegionUnit] = useState<DistanceUnit>('km');
  const unit = doc.unit ?? regionUnit;
  const [theme, setTheme] = useState(() => loadTheme(readStorage));
  const { choice: language, choose: chooseLanguage, locale } = useLanguageSetting();
  const localeRef = useRef(locale);
  localeRef.current = locale;
  const localeNow = useCallback(() => localeRef.current, []);
  const native = Capacitor.isNativePlatform();
  const noPage =
    (loadedPlan === undefined && needsPlan(route)) || (unreadable && route.name === 'setup');
  // Read again when the chain changes, as a switch adds an entry
  const archive = useMemo(
    () =>
      route.name === 'plan' || route.name === 'plans'
        ? loadArchive(readStorage)
        : { entries: [], dropped: 0, indexReadable: true },
    [route.name, loadedPlan],
  );

  // The archive notice covers a plan held back behind its past plan. failed: another write failed
  const report = ({ saved, archiveFailed: blocked, logUnsaved: log }: Saved, failed = false) => {
    setUnsaved(failed || (!saved && !blocked));
    setArchiveFailed(blocked);
    setLogUnsaved(log);
  };
  // A save that throws, such as a flush that did not reach the disk, is reported unsaved
  const reported = async <S extends Saved>(saving: Promise<S>): Promise<S> => {
    let result;
    try {
      result = await saving;
    } catch (e) {
      setUnsaved(true);
      throw e;
    }
    report(result);
    return result;
  };
  // What the server changed is saved and reported as a change made here
  const waitingRef = useRef<readonly string[]>([]);
  const forgetTreadmillRef = useRef<(runId: string) => void>(() => undefined);
  const server = useSync(
    {
      doc: store.doc,
      replace: (next, tracks) => reported(store.replace(next, tracks)),
      forgetTreadmill: (runId) => {
        store.forgetTreadmill(runId);
        forgetTreadmillRef.current(runId);
      },
    },
    localeNow,
    useCallback(() => waitingRef.current, []),
  );
  const { sync, status: syncStatus } = server;
  const unsent = useUnsent(sync, syncStatus);
  const wide = useWide();
  const text = useText();
  const words = text.data.notice;
  // The changes left behind it, as the card said when the re-check preview opened
  const [rechecking, setRechecking] = useState<number>();
  const [refused, setRefused] = useState<readonly RefusedChange[]>([]);
  const { connecting } = server;
  const connectFlow = useMemo(
    () => (onGaps: () => void) =>
      connecting(appConnectFlow(store, __APP_VERSION__, localeNow)(onGaps)),
    [connecting, store, localeNow],
  );
  // An operation that left the training as it was, such as an advance with nothing to pass, is
  // not sent
  const send = (before: TrainingDocument, op: Operation) => {
    if (store.doc() !== before) server.changed(op);
  };
  const dispatchOp: typeof store.dispatch = (op) => {
    const before = store.doc();
    const result = store.dispatch(op);
    send(before, op);
    report(result);
    return result;
  };
  // Sent once applied, before its save ends, so changes go to the server in the order they apply
  const dispatchRuns: TrainingStore['dispatchRuns'] = (op) => {
    const before = store.doc();
    const saving = store.dispatchRuns(op);
    send(before, op);
    return reported(saving);
  };

  // The watch state re-renders App whenever the loop is turned off or on. With the loop off, runs
  // are still recorded for Progress, without logging them in the plan
  const {
    treadmill,
    pendingTreadmill,
    forgetTreadmill,
    importFailedAt,
    importFailedActivitiesOnly,
    active: importing,
    settled: importSettled,
  } = useRunImport({
    chain: loadedPlan,
    enabled: importOn && !welcoming,
    recordOnly: isWatchOff(),
    doc: store.doc,
    dispatch: dispatchOp,
    dispatchRuns,
    unsavedImport: store.unsavedImport,
    // A run on the last day of a plan is logged in it before the plan is archived
    onPassEnd: () => advanceRef.current(),
  });
  // A treadmill run waiting for its speeds is done, so it is not sent to the watch again
  const pendingIds = useMemo(() => pendingTreadmill.map((t) => t.sessionId), [pendingTreadmill]);
  waitingRef.current = pendingIds;
  forgetTreadmillRef.current = forgetTreadmill;
  // The runs that can't be linked: those linked or waiting for their treadmill speeds, and every copy
  const takenRunIds = useMemo(() => {
    const linked = linkedRunIds({
      ...(loadedPlan && { chain: loadedPlan }),
      pastPlans: doc.pastPlans,
    });
    const waiting = pendingTreadmill.flatMap((t) => t.workoutId ?? []);
    return withCopies(runs, new Set([...linked, ...waiting]));
  }, [loadedPlan, doc.pastPlans, pendingTreadmill, runs]);

  // An operation made now; a change's entry id is made at the same instant
  const operation = <B extends OperationBody>(body: B, now = new Date()) =>
    makeOperation(body, { today: localToday(now), at: now.toISOString() }, pendingIds);
  const dispatch = (body: OperationBody, now = new Date()) => dispatchOp(operation(body, now));

  const currentChain = (): ChainState => {
    const { chain } = store.doc();
    if (chain === undefined) throw new Error('No plan to change');
    return chain;
  };

  // Labels follow at once. The plan that follows is built again; of the current plan only one by
  // time takes the unit here
  const chooseUnit = (next: DistanceUnit) => dispatch({ op: 'setUnit', args: { unit: next } });

  // Moves past every plan boundary today has passed
  const advanceChain = () => {
    if (store.doc().chain !== undefined) dispatch({ op: 'advance', args: {} });
  };
  const advanceRef = useRef(advanceChain);
  advanceRef.current = advanceChain;

  const plan = loadedPlan?.current.plan;
  const request = plan?.request;
  const nextPlan = loadedPlan?.next?.plan;
  const date = routeDate ?? (plan ? defaultDate(plan, today) : today);
  // The watch week runs on into the follower
  const watchPlans = useMemo(
    () => plan && (nextPlan ? [plan, nextPlan] : [plan]),
    [plan, nextPlan],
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
  const planUnread = loaded.invalid && loadedPlan === undefined;
  // With part of the training unread the calendar stays as it is: sending the rest would remove
  // entries or their times. A new plan and new start times take the place of unreadable ones
  const unread = ((): UnreadTraining | undefined => {
    const { archiveReadable, runsReadable, activitiesReadable } = loaded;
    if (unreadable || !archiveReadable || !runsReadable || !activitiesReadable) return 'records';
    if (planUnread) return 'plan';
    return loaded.startTimesReadable || doc.startTimes !== undefined ? undefined : 'startTimes';
  })();
  const calendar = useCalendarSync(unread ?? doc, unit);
  const calendarStopped = isStopped(calendar.state);
  // The start times play no part in what goes to the watch
  const garmin = useIntervalsSync(
    unread === undefined || unread === 'startTimes' ? doc : unread,
    indoor,
    pendingIds,
    unit,
  );
  const garminStopped = isGarminStopped(garmin.state);
  const backfill = useBackfill({
    active: historyAccess === 'asked' && !welcoming,
    storedIds: runIds,
    dispatchRuns,
    runsUnwritten: store.runsUnwritten,
  });
  const historyCard = ((): ComponentProps<typeof HealthHistoryCard> | undefined => {
    if (historyAccess === 'notAsked') return { kind: 'ask', onAsk: () => void askHistory() };
    if (historyAccess !== 'asked') return undefined;
    if (backfill.failed) return { kind: 'failed' };
    const { progress, done } = backfill;
    if (!done) return { kind: 'reading', ...progress };
    return progress?.total === 0 && runs.length === 0 && loaded.runsDropped === 0
      ? { kind: 'noneFound' }
      : undefined;
  })();
  const counted = useMemo(() => countedRuns(runs), [runs]);
  const records = useMemo(() => personalRecords(counted), [counted]);
  const recordsPending = historyAccess === 'asked' && !backfill.done && !backfill.failed;

  useEffect(() => onStorageWriteError(() => setWriteFailed(true)), []);

  // A failed read counts as not asked, so page 1 shows and its ask goes to iOS. Nothing shows until
  // both are read, so a read that never answers must not keep the launch screen
  useEffect(() => {
    if (!welcoming) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const expired = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new DOMException('The permission read did not answer', 'TimeoutError')),
        WELCOME_READ_LIMIT_MS,
      );
    });
    const logFailure = (what: string, e: unknown) =>
      console.error(`Could not read the ${what} permission for the welcome: ${errorName(e)}`);
    const watchRead = Promise.race([WatchScheduler.status(), expired]).catch(
      (e: unknown): WatchStatus => {
        logFailure('Watch', e);
        return { supported: true, authorization: 'notDetermined' };
      },
    );
    const healthAsked = Promise.race([RunImport.status(), expired]).then(
      ({ available, asked }) => !available || asked,
      (e: unknown) => {
        logFailure('Health', e);
        return false;
      },
    );
    void Promise.all([watchRead, healthAsked])
      .then(([{ supported, paired, authorization }, health]) => {
        const watchSupported = supported && paired !== false;
        return {
          watchSupported,
          schedules: supported,
          permissionsAsked: (!watchSupported || authorization !== 'notDetermined') && health,
        };
      })
      .catch((e: unknown) => {
        console.error(`Could not start the welcome: ${errorName(e)}`);
        return { watchSupported: true, schedules: true, permissionsAsked: false };
      })
      .then(setWelcomeStart)
      .finally(() => clearTimeout(timer));
    return () => clearTimeout(timer);
  }, [welcoming]);

  // Writes a seeded or reconciled log; an empty one is not written. It runs before the launch
  // advance
  useEffect(() => {
    const { logUnsaved: log } = store.saveDirty();
    setLogUnsaved(log);
  }, [store]);

  // Room may have been made while Plan Says Run was in the background
  useEffect(() => {
    if (!blocked) return;
    const retry = async () => {
      if (document.visibilityState !== 'visible') return;
      const result = await retryStoredFormat();
      if (result !== 'saved') {
        setBlocked(result);
        return;
      }
      try {
        const saved = await store.saveAll();
        await flushStorage();
        // Of an earlier try: everything is saved now
        setWriteFailed(false);
        setLanguageUnsaved(false);
        report(saved);
      } finally {
        setBlocked(undefined);
      }
    };
    const onVisible = () =>
      void retry().catch((e: unknown) => {
        setUnsaved(true);
        console.error(`Could not save the changes made meanwhile: ${errorName(e)}`);
      });
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [blocked, store]);

  useEffect(() => {
    if (noPage) replaceHash(toHash({ name: 'today' }, date));
  }, [noPage, date]);

  // A plan picked in the developer view would take the place of one that could not be read
  const developer = !__DEMO__ && !unreadable && !planUnread;
  // Pages this device doesn't have; it shows Settings
  const onIPhone = Capacitor.getPlatform() === 'ios';
  const noSettingsPage =
    (route.name === 'settingsServer' && !native) ||
    (route.name === 'settingsCalendar' && !onIPhone) ||
    (route.name === 'settingsGarmin' && !garmin.available) ||
    (route.name === 'settingsDeveloper' && !developer);
  useEffect(() => {
    if (noSettingsPage) replaceHash(toHash({ name: 'settings' }, date));
  }, [noSettingsPage, date]);

  useEffect(() => {
    if (store.doc().unit === undefined) void deviceUnit().then(setRegionUnit);
  }, [store]);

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
  const lastPage = useRef(page);
  useLayoutEffect(() => {
    // The first page closes nothing: StrictMode runs this again after a tap can have opened a preview
    if (lastPage.current === page) return;
    lastPage.current = page;
    setPending(undefined);
    setGoalTimeOpen(false);
  }, [page]);

  // Before the launch advance, so the server's changes come in before it is sent. Again when the
  // language changes, which the server hears with a sync. An error is reported through the
  // controller's onError
  useEffect(() => {
    if (sync === undefined) return;
    const syncNow = () => void sync.syncNow().catch(() => undefined);
    syncNow();
    const onVisible = () => {
      if (document.visibilityState === 'visible') syncNow();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [sync, locale]);

  // Each change the server refused shows once, until the app restarts
  useEffect(() => {
    if (sync === undefined) return;
    const take = () => {
      const taken = sync.refusals();
      if (taken.length === 0) return;
      sync.dismissRefusals();
      setRefused((shown) => [...shown, ...taken]);
    };
    take();
    return sync.subscribe(take);
  }, [sync]);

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

  // The current plan, if any, is archived as abandoned; the archive notice says when it could not
  // be written
  const selectRequest = (next: Loaded) => {
    const now = new Date();
    dispatch({ op: 'startPlan', args: { request: next.request, id: newId(now), unit } }, now);
    leaveSetup(toHash({ name: 'today' }, defaultDate(next.plan, localToday(now))));
  };

  if (noPage) return null;

  if (welcoming) {
    // Nothing until both answers are known, so page 1 does not flash before it is skipped
    if (welcomeStart === undefined) return null;
    const { watchSupported, schedules, permissionsAsked } = welcomeStart;
    return (
      <UnitContext.Provider value={unit}>
        <main className="shell">
          <Welcome
            watchSupported={watchSupported}
            permissionsAsked={permissionsAsked}
            // As the Watch sheet's Continue: the Watch if one is paired, then Health; without WorkoutKit
            // only Health
            onAllow={schedules ? () => askPermission().then(refreshHistory) : askReadBack}
            onNotNow={notNow}
            server={{ ...server, flow: connectFlow }}
            // On disk before Today shows, so a relaunch straight after does not welcome again
            onDone={() => {
              markWelcomed(writeStorage);
              void flushStorage([WELCOME_KEY])
                .catch((e: unknown) =>
                  console.error(`Could not save that the welcome was seen: ${errorName(e)}`),
                )
                .finally(() => setWelcoming(false));
            }}
          />
        </main>
      </UnitContext.Provider>
    );
  }

  // Setup starts from the current plan's answers when there is one, otherwise it resumes the stored
  // draft
  const startPlan = () => {
    if (request) saveDraft(writeStorage, requestToDraft(request));
    go({ name: 'setup', step: 'kind' }, date);
  };
  // Without a plan, or with the fallback base, nothing is abandoned, so it is not asked
  const pickPlan = (next: Loaded) => {
    const { chain } = store.doc();
    if (chain === undefined || chain.fallback) selectRequest(next);
    else setReplacing(next);
  };

  const fixedStart = plan && followerStart(plan, nextPlan);
  // Changing a lined-up plan starts from it, setting one up from the current plan
  const setUpNext = () => {
    const chain = currentChain();
    saveDraft(writeStorage, {
      ...requestToDraft(chain.lined ?? chain.current.plan.request),
      mode: 'next',
      ...(fixedStart !== undefined && { startDate: fixedStart }),
    });
    go({ name: 'setup', step: 'kind' }, date);
  };
  // A plan lined up on an open-ended base takes over on its start day, at the next advance. The
  // base sessions it takes over share their ids with its own, so their treadmill choices go
  const lineUpNext = (next: Loaded): boolean => {
    try {
      dispatch({ op: 'lineUp', args: { request: next.request } });
    } catch (e) {
      if (!(e instanceof LinedStartError)) throw e;
      // Midnight passed with the preview open. Setup resumes the kept draft without the start that
      // has come, so the runner picks it again
      setSetupKey((k) => k + 1);
      go({ name: 'setup', step: 'start' }, date, { replace: true });
      return false;
    }
    setLinedDropped(undefined);
    const chain = currentChain();
    const kept = pruneTakenOver(indoor, chain.current.plan, chain.next?.plan);
    if (kept.length !== indoor.length) {
      if (!saveIndoor(writeStorage, kept)) setUnsaved(true);
      setIndoor(kept);
    }
    leaveSetup(toHash({ name: 'plan' }, date));
    return true;
  };
  // During the recovery the race plan is archived already, so the result also goes onto its entry
  const saveRaceResult = (result: RaceResult) => {
    const chain = currentChain();
    const { raceId } = chain;
    const onArchive = store.doc().pastPlans.some((e) => e.id === raceId);
    const op = operation({ op: 'setRaceResult', args: { result } });
    const before = store.doc();
    const written = store.dispatch(op);
    send(before, op);
    const pending = store.pendingArchive();
    // A result mark its past plan could not take holds nothing back, so it is not the archive
    // notice: alone it has its own notice, beside other unwritten keys the unsaved one. Any other
    // past plan holds the plan back, which the archive notice says
    const markOnly = raceId !== undefined && pending.size === 1 && pending.get(raceId) === 'result';
    const resultOnly = markOnly && store.savedButArchive();
    report(markOnly ? { ...written, saved: resultOnly, archiveFailed: false } : written);
    if (chain.current.plan.request.kind !== 'recovery') return;
    setResultUnarchived((written.saved && !onArchive) || resultOnly ? chain.currentId : undefined);
  };
  // After the race the stored result is of the plan before this one
  const goalResult = request?.kind === 'race' ? loadedPlan?.raceResult : undefined;
  const goal =
    loadedPlan?.fallback && !loadedPlan.goalDismissed && loadedPlan.lined === undefined
      ? { onPick: setUpNext, onDismiss: () => dispatch({ op: 'dismissGoal', args: {} }) }
      : undefined;
  // Asked for during the recovery after a race, until it is given
  const recoveryResult =
    request?.kind === 'recovery' && loadedPlan?.raceResult === undefined
      ? {
          distanceM: distanceMetres(request.recoveringFrom.distance),
          date: request.recoveringFrom.date,
          onSave: saveRaceResult,
        }
      : undefined;

  // The preview of the newest plan; an engine refusal goes back to the sheet that asked
  const propose: Propose = (body, { afterApply, note: given, ...extra } = {}) => {
    const { plan: from } = currentChain().current;
    const proposal = proposalOf(store.doc(), body, { today: localToday(new Date()) }, pendingIds);
    const note = given ?? changeNote(body, from, unit, extra);
    setPending({ body, proposal, note, afterApply, plan: from, pendingIds });
  };

  // The change runs again on the newest plan, made at the tap. One the engine refuses then shows as
  // outdated, so the runner makes it again
  const apply = (shown: Pending) => {
    const { body, note, afterApply } = shown;
    const now = new Date();
    try {
      dispatch({ ...body, entry: { id: newId(now), note } }, now);
    } catch (e) {
      if (!(e instanceof InvalidRequestError)) throw e;
      setPending({ ...shown, refused: true });
      return;
    }
    setPending(undefined);
    afterApply?.(currentChain().current.plan);
  };

  // The session just set stays even when past, so a run already done can still be marked. Keys
  // left unwritten are written again with it
  const setTreadmill = (sessionId: string, on: boolean) => {
    const others = pruneIndoor(
      indoor.filter((id) => id !== sessionId),
      currentChain().current.plan,
      today,
    );
    const next = on ? [...others, sessionId] : others;
    const indoorSaved = saveIndoor(writeStorage, next);
    report(store.saveDirty(), !indoorSaved);
    setIndoor(next);
  };

  const saveZones = (setting: HrSetting): boolean =>
    dispatch({ op: 'setHr', args: { setting } }).saved;

  const undo = (entryId: string) => dispatch({ op: 'undo', args: { entryId } });
  const dismiss = (args: DismissArgs) => dispatch({ op: 'dismissSuggestion', args });

  // Typed treadmill speeds the run's snapshot cannot take are left out of it, with a warning
  const log = (entry: SessionLog) => {
    const { outcome } = dispatch({ op: 'logSession', args: { entry } });
    if (outcome.kind === 'log') for (const warning of outcome.warnings) console.warn(warning);
  };

  // Not a plan change: no preview and nothing to undo
  const setStartTime = (plannedId: string, time?: StartTime) =>
    void dispatch({
      op: 'setStartTime',
      args: {
        planId: currentChain().currentId,
        plannedId,
        ...(time !== undefined && { time }),
      },
    });

  // Returns the session's id after the link, as a move to the day of the run changes it
  const linkRun = (link: RunLinkRequest): string => {
    const now = new Date();
    dispatch({ op: 'linkRun', args: { ...link, moveEntryId: newId(now) } }, now);
    const linked = currentChain().current.plan.log?.find((l) => l.runId === link.runId);
    if (!linked) throw new Error(`No log for the linked run ${link.runId}`);
    return linked.sessionId;
  };
  const unlinkRun = (runId: string) => {
    dispatch({ op: 'unlinkRun', args: { runId } });
    forgetTreadmill(runId);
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
      const next = loadedPlan?.next;
      return next
        ? { id: next.id, plan: next.plan, title: text.shared.planName(next.plan.request, unit) }
        : text.plan.next.missing;
    }
    const loaded = loadArchived(readStorage, id);
    if (loaded.kind === 'missing') return text.plan.past.missing;
    if (loaded.kind === 'unreadable') return text.plan.past.notRead;
    const { entry } = loaded;
    return {
      id: entry.id,
      plan: entry.plan,
      title: text.shared.planName(entry.plan.request, unit),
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
          label={text.shared.place.plan}
        />
      </Notice>
    </div>
  );

  // Gone from the app even when it could not be saved, which the unsaved notice says
  const deleteRun = async (id: string): Promise<void> => {
    try {
      await dispatchRuns(operation({ op: 'deleteRuns', args: { ids: [id] } }));
    } catch (e) {
      console.error('Could not delete the run', e);
    }
    // The runner may have left the page while the files were deleted
    const { route: open } = parseHash(window.location.hash);
    if (open.name === 'run' && open.id === id) goBack(toHash({ name: 'activity' }, date));
  };

  // What every page says without a plan: the delete before this launch, or a plan that could not
  // be read
  const noPlanNotice = ((): string | undefined => {
    if (!deleted) return loaded.invalid ? words.planUnreadable : undefined;
    const said = words.deleted(native ? 'iPhone' : 'browser', LEFT_BY_DELETE[deleted]);
    const { removal } = garmin;
    // The runs at intervals.icu are removed after the launch
    const runs = removal === 'pending' ? undefined : garminRemovalText(removal, text.garmin);
    return runs === undefined ? said : `${said} ${runs}`;
  })();
  const resultNotice = resultUnarchived !== undefined && resultUnarchived === loadedPlan?.currentId;
  const context = { unit, today };
  const saves = !unreadable && blocked === undefined;
  const serverNotice = ((): AppNotice | undefined => {
    if (!__SERVED__ || sync === undefined || syncStatus === undefined) return undefined;
    const shown = servedNotice(syncStatus, unsent, new Date(), text);
    if (shown === undefined) return undefined;
    const { action } = shown;
    return {
      ...notice('server', shown.text),
      ...(action !== undefined && {
        action: { label: actionLabel(action, text), onPress: () => act(action, sync) },
      }),
    };
  })();
  const notices: AppNotice[] = [
    ...(serverNotice ? [serverNotice] : []),
    ...(unreadable ? [notice('unreadable', words.unreadable)] : []),
    ...(blocked !== undefined ? [notice('notSaving', words.notSaving[blocked])] : []),
    ...(!unreadable && !loadedPlan && noPlanNotice !== undefined
      ? [notice('noPlan', noPlanNotice)]
      : []),
    // The notices above say that nothing is saved
    ...(saves && (unsaved || languageUnsaved || writeFailed)
      ? [notice('unsaved', words.unsaved)]
      : []),
    // The plan and archive notices already cover a change whose plan was not saved
    ...(saves && logUnsaved && !(unsaved || writeFailed || archiveFailed)
      ? [notice('logUnsaved', words.logUnsaved)]
      : []),
    // Gone once the runner has set one, or a server has brought them back
    ...(saves && loadedPlan && !loaded.startTimesReadable && doc.startTimes === undefined
      ? [notice('startTimesUnreadable', words.startTimesUnreadable)]
      : []),
    ...(saves && resultNotice ? [notice('resultUnarchived', words.resultUnarchived)] : []),
    ...(linedDropped === undefined
      ? []
      : [notice('nextNotRestored', text.plan.next.notRestored(linedDropped, unit))]),
    // A race result that misses Past plans has its own notice
    ...(saves && archiveFailed && !resultNotice
      ? [notice('archiveFailed', words.archiveFailed)]
      : []),
    // Each text once. The list only grows, so a notice keeps its place
    ...[
      ...new Set(
        refused.map(({ change, reason }) =>
          words.refused(change, reason, context, native ? 'iPhone' : 'browser'),
        ),
      ),
    ].map((shown, i) => notice(`refused-${i}`, shown)),
  ];

  // The session ended with changes unsent: whoever is at the computer now sees only that
  if (serverNotice && (syncStatus?.kind === 'disconnected' || syncStatus?.kind === 'choose')) {
    return (
      <main className="shell">
        <AppNotices notices={[serverNotice]} />
      </main>
    );
  }

  const warnings = <AppNotices notices={notices} />;
  // A workout shows them itself, under its hero
  const onWorkout =
    route.name === 'workout' || (route.name === 'pastWorkout' && view !== undefined);
  const tabbed = route.name === 'today' || route.name === 'plan' || route.name === 'activity';

  return (
    <UnitContext.Provider value={unit}>
      <main className={tabbed ? 'shell shell-tabs' : 'shell'}>
        {!onWorkout && warnings}
        {route.name === 'today' && !plan && (
          <TodayNoPlan
            date={date}
            today={today}
            runs={runs}
            activities={activities}
            {...(importFailedAt !== undefined && { importFailedAt, importFailedActivitiesOnly })}
            calendarStopped={calendarStopped}
            garminStopped={garminStopped}
            onStart={unreadable ? undefined : startPlan}
          />
        )}
        {route.name === 'today' && plan && (
          <Today
            plan={plan}
            next={nextPlan}
            date={date}
            today={today}
            go={go}
            runs={runs}
            activities={activities}
            startTimes={doc.startTimes}
            hr={loadHr}
            pendingIds={pendingIds}
            pendingTreadmill={pendingTreadmill}
            indoor={indoor}
            goalResult={goalResult}
            propose={propose}
            onDismiss={dismiss}
            onLog={log}
            counted={counted}
            takenRunIds={takenRunIds}
            onLink={linkRun}
            watch={watch}
            onTurnOn={turnOn}
            calendarStopped={calendarStopped}
            garminStopped={garminStopped}
            importSettled={importSettled}
            {...(importFailedAt !== undefined && { importFailedAt, importFailedActivitiesOnly })}
            goal={goal}
            raceResult={recoveryResult}
            note={
              __DEMO__ && demoView(doc) === 'example' ? (
                <DemoNote onStart={() => startOwnPlan('example')} />
              ) : undefined
            }
            recheck={
              syncStatus?.kind === 'recheck'
                ? {
                    change: syncStatus.change,
                    behind: syncStatus.behind,
                    onOpen: () => setRechecking(syncStatus.behind),
                  }
                : undefined
            }
          />
        )}
        {route.name === 'insights' && plan && (
          <PaceInsights plan={plan} date={date} today={today} />
        )}
        {route.name === 'plan' && !loadedPlan && (
          <PlanEmpty date={date} archive={archive} onStart={unreadable ? undefined : startPlan} />
        )}
        {route.name === 'plan' && loadedPlan && (
          <PlanScreen
            // An open sheet is about the plan it was opened on
            key={loadedPlan.currentId}
            activities={activities}
            planId={loadedPlan.currentId}
            plan={loadedPlan.current.plan}
            date={date}
            today={today}
            history={loadedPlan.current.history}
            onNewPlan={unreadable ? undefined : startPlan}
            pendingIds={pendingIds}
            goalResult={goalResult}
            startTimes={doc.startTimes}
            propose={propose}
            chain={loadedPlan}
            archive={archive}
          />
        )}
        {route.name === 'weeks' && loadedPlan && (
          <AllWeeks
            activities={activities}
            plan={loadedPlan.current.plan}
            date={date}
            today={today}
            pendingIds={pendingIds}
            goalResult={goalResult}
            startTimes={doc.startTimes}
            propose={propose}
            chain={loadedPlan}
          />
        )}
        {route.name === 'plans' && loadedPlan && (
          <YourPlans
            plan={loadedPlan.current.plan}
            date={date}
            today={today}
            chain={loadedPlan}
            archive={archive}
            onNewPlan={unreadable ? undefined : startPlan}
            onLineUp={unreadable ? undefined : setUpNext}
            onRemoveLined={() => dispatch({ op: 'removeLined', args: {} })}
          />
        )}
        {route.name === 'paces' && plan && <Paces plan={plan} date={date} today={today} />}
        {route.name === 'changes' && loadedPlan && (
          <Changes history={loadedPlan.current.history} date={date} today={today} onUndo={undo} />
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
            onStartTime={refuse}
            go={go}
            onLog={refuse}
            indoor={indoor}
            setTreadmill={refuse}
            pendingTreadmill={[]}
            runs={runs}
            counted={counted}
            takenRunIds={takenRunIds}
            onLink={refuse}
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
            indexReadable={loaded.runsReadable}
            dropped={loaded.runsDropped}
            history={historyCard}
            view={progressView}
            onView={setProgressView}
            recordsPending={recordsPending}
          />
        )}
        {route.name === 'activities' && (
          <AllActivities counted={counted} activities={activities} date={date} />
        )}
        {route.name === 'fitness' && (
          <Fitness log={fitness} date={date} today={today} rebuilt={loaded.fitnessRebuilt} />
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
            {...(plan && { plan, until: chainEnd(plan, nextPlan) })}
            {...(!recordsPending && { records })}
            onDelete={() => deleteRun(route.id)}
            pendingTreadmill={pendingTreadmill}
            takenRunIds={takenRunIds}
            copies={withCopies(runs, new Set([route.id]))}
            onLink={linkRun}
            onUnlink={unlinkRun}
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
        {(route.name === 'settings' || noSettingsPage) && (
          <Settings
            date={date}
            native={native}
            plan={plan}
            today={today}
            pendingIds={pendingIds}
            propose={propose}
            unit={unit}
            onUnit={chooseUnit}
            zones={resolveZones(hrSetting, healthBirthDate, today)}
            watch={watch}
            clearFailed={clearFailed}
            onWatchOn={() => {
              setWatchTurnedOn(true);
              turnOn();
            }}
            onWatchOff={turnOff}
            calendar={onIPhone ? calendar : undefined}
            garmin={garmin.available ? garmin : undefined}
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
            language={language}
            onLanguage={(next) => {
              setLanguageUnsaved(!chooseLanguage(next));
            }}
            version={__APP_VERSION__}
            developer={developer}
            server={{ ...server, flow: connectFlow }}
            demo={
              __DEMO__ ? (
                <DemoGroup
                  view={demoGroupView({ doc, invalid: loaded.invalid })}
                  onStart={startOwnPlan}
                  onReset={resetExample}
                />
              ) : undefined
            }
            served={
              __SERVED__ && sync && syncStatus ? (
                <ServedGroup sync={sync} status={syncStatus} unsent={unsent} />
              ) : undefined
            }
          />
        )}
        {route.name === 'settingsCalendar' && onIPhone && (
          <SettingsCalendar
            date={date}
            calendar={calendar}
            connected={server.sync?.connection() !== undefined}
          />
        )}
        {route.name === 'settingsGarmin' && garmin.available && (
          <SettingsGarmin date={date} garmin={garmin} />
        )}
        {route.name === 'settingsServer' && native && (
          <SettingsServer date={date} server={{ ...server, flow: connectFlow }} />
        )}
        {route.name === 'settingsData' && (
          <SettingsData
            date={date}
            version={__APP_VERSION__}
            serverAddress={server.sync?.connection()?.address}
            exportOnly={__SERVED__}
          />
        )}
        {!__DEMO__ && route.name === 'settingsDeveloper' && developer && (
          <Picker
            back={
              <BackLink className="icon-button" href={toHash({ name: 'settings' }, date)}>
                <Icon name="back" />
              </BackLink>
            }
            current={request}
            onSelect={pickPlan}
            {...(__INTERVALS_KEY__ && { onIntervalsKey: garmin.useKey })}
          />
        )}
        {route.name === 'workout' && loadedPlan && (
          <Workout
            // The next plan can have a session of the same id
            key={`${loadedPlan.currentId}/${route.id}`}
            plan={loadedPlan.current.plan}
            date={date}
            id={route.id}
            today={today}
            until={chainEnd(loadedPlan.current.plan, nextPlan)}
            propose={propose}
            startTimes={doc.startTimes}
            onStartTime={setStartTime}
            go={go}
            onLog={log}
            indoor={indoor}
            setTreadmill={setTreadmill}
            pendingTreadmill={pendingTreadmill}
            runs={runs}
            counted={counted}
            takenRunIds={takenRunIds}
            onLink={linkRun}
            activities={activities}
            notices={warnings}
            watch={watch}
            onTurnOn={turnOn}
            onRaceResult={request?.kind === 'race' ? saveRaceResult : undefined}
            raceResult={goalResult}
          />
        )}
        {route.name === 'setup' && (
          <SetupRoute
            key={setupKey}
            step={route.step}
            hasPlan={loadedPlan !== undefined}
            confirmReplace={loadedPlan !== undefined && !loadedPlan.fallback}
            fixedStart={fixedStart}
            currentPlan={plan}
            onCreate={selectRequest}
            onLineUp={lineUpNext}
          />
        )}
      </main>
      {(tabbed || (wide && route.name !== 'setup')) && (
        <TabBar active={tabbed ? route.name : undefined} date={date} />
      )}
      {/* Asked once there is a plan to put on the watch, or the watch is turned on without one */}
      {watch.kind === 'needsPermission' && splashOver && (plan || watchTurnedOn) && (
        <WatchPermissionSheet
          watchDenied={watch.watchDenied === true}
          noWatch={watch.noWatch === true}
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
          label={text.change(pending.note, context)}
          outdated={
            pending.refused === true || pending.plan !== plan || pending.pendingIds !== pendingIds
          }
          onApply={() => apply(pending)}
          onCancel={() => setPending(undefined)}
          onChangeGoalTime={() => {
            setPending(undefined);
            setGoalTimeOpen(true);
          }}
        />
      )}
      {rechecking !== undefined && sync && (
        <RecheckPreview
          sync={sync}
          behind={rechecking}
          today={today}
          onClose={() => setRechecking(undefined)}
        />
      )}
      {goalTimeOpen && plan && (
        <GoalTimeSheet plan={plan} propose={propose} onClose={() => setGoalTimeOpen(false)} />
      )}
    </UnitContext.Provider>
  );
}
