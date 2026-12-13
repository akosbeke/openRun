import { useEffect, useMemo, useRef, useState } from 'react';
import type { ComponentProps } from 'react';
import { Capacitor } from '@capacitor/core';
import { RunImport } from '@openrun/capacitor-watch';
import {
  InvalidRequestError,
  checkRunRecord,
  logFor,
  resolveZones,
  unlinkRun,
  withRepKph,
} from '@openrun/engine';
import type { HrSetting, IsoDate, Plan, Proposal, RunRecord } from '@openrun/engine';
import { ChangePreview } from './components/ChangePreview';
import { TabBar } from './components/TabBar';
import { WatchPermissionSheet } from './components/WatchPermissionSheet';
import { defaultDate, findSession, localToday } from './lib/dates';
import { loadHrSetting, saveHrSetting } from './lib/hrSetting';
import { ImportInvariantError } from './lib/import/runImport';
import type { PassResult } from './lib/import/runImport';
import { useRunImport } from './lib/import/useRunImport';
import type { Loaded } from './lib/planSource';
import {
  applyProposal,
  loadPlan,
  newPlanState,
  recordChange,
  savePlan,
  undoTo,
  updatePlan,
} from './lib/planStore';
import type { LoadedPlan, PlanState, Propose } from './lib/planStore';
import { deleteRuns, loadRuns, saveRuns } from './lib/runStore';
import { toHash } from './lib/route';
import { requestToDraft } from './lib/setup/draft';
import { loadDraft, saveDraft } from './lib/setup/storage';
import { onStorageWriteError, readStorage, readWriteStorage, writeStorage } from './lib/storage';
import { loadIndoor, pruneIndoor, saveIndoor } from './lib/watch/indoor';
import { isWatchOff, useWatchSync } from './lib/watch/useWatchSync';
import { Activity } from './screens/Activity';
import { Picker } from './screens/Picker';
import { PaceInsights } from './screens/PaceInsights';
import { PlanScreen } from './screens/PlanScreen';
import { RunScreen } from './screens/RunScreen';
import { Zones } from './screens/Zones';
import { SetupRoute } from './screens/setup/SetupRoute';
import { Today } from './screens/Today';
import { Workout } from './screens/Workout';
import { useHashRoute } from './useHashRoute';

type Pending = {
  proposal: Proposal;
  label: string;
  afterApply: ((plan: Plan) => void) | undefined;
};

const INVALID_NOTICE = "Your saved plan couldn't be read, so let's set up a new one.";
const UNSAVED_NOTICE =
  "Couldn't save on this device. This change will be lost when you close the app.";

// The birth date in Health, read on the phone the first time it is wanted; one that gives no
// valid age is dropped
function useHealthBirthDate(wanted: boolean): IsoDate | undefined {
  const [birthDate, setBirthDate] = useState<IsoDate>();
  const asked = useRef(false);
  useEffect(() => {
    if (!wanted || asked.current || !Capacitor.isNativePlatform()) return;
    asked.current = true;
    RunImport.birthDate()
      .then(({ birthDate: found }) => {
        if (found === undefined) return;
        try {
          resolveZones({}, found, localToday(new Date()));
          setBirthDate(found);
        } catch (e) {
          if (!(e instanceof InvalidRequestError)) throw e;
          console.warn(`Ignoring the Health birth date: ${e.message}`);
        }
      })
      .catch((e: unknown) => console.error('Could not read the birth date from Health', e));
  }, [wanted]);
  return birthDate;
}

// A plan the engine rejects still names its request, so setup starts from it unless a draft is in progress
function loadInitial(): LoadedPlan {
  const loaded = loadPlan(readWriteStorage);
  if (loaded.status === 'invalid' && loaded.request && loadDraft(readStorage) === undefined) {
    saveDraft(writeStorage, requestToDraft(loaded.request));
  }
  return loaded;
}

export function App() {
  const [loaded, setLoaded] = useState<LoadedPlan>(loadInitial);
  const [pending, setPending] = useState<Pending>();
  const [unsaved, setUnsaved] = useState(false);
  // A write that failed after store() returned; stays until relaunch
  const [writeFailed, setWriteFailed] = useState(false);
  const [indoor, setIndoor] = useState<readonly string[]>(() => loadIndoor(readStorage));
  // indexReadable false: the stored run list is unreadable and no run can be saved
  const [{ runs, indexReadable }, setRuns] = useState(() => loadRuns(readWriteStorage));
  const runIds = useMemo(() => runs.map((r) => r.id), [runs]);
  // Held in state so the run screen shows new zones as soon as they are saved
  const [hrSetting, setHrSetting] = useState(() =>
    loadHrSetting(readStorage, localToday(new Date())),
  );
  const { route, date: routeDate, go } = useHashRoute();
  // The run the runner opened zones from, so the way back leads there
  const lastRunId = useRef<string | undefined>(undefined);
  if (route.name === 'run') lastRunId.current = route.id;
  const healthBirthDate = useHealthBirthDate(route.name === 'run' || route.name === 'zones');
  const loadedPlan = loaded.status === 'ok' ? loaded : undefined;
  const needsSetup = loadedPlan === undefined && route.name !== 'setup' && route.name !== 'plans';

  // Logs finished watch runs; a move to the day the runner ran it can be undone
  const saveImport = (plan: Plan, moved: PassResult['moved']): boolean => {
    if (loadedPlan === undefined) throw new Error('No plan to log the imported runs in');
    const first = moved[0];
    if (first === undefined) return store(updatePlan(loadedPlan, plan));
    const session = findSession(plan, first.sessionId);
    if (session?.kind !== 'run')
      throw new ImportInvariantError(`No run ${first.sessionId} after the import`);
    const label = `Moved ${session.name} to the day you ran it`;
    return store(recordChange(loadedPlan, plan, label, new Date()));
  };
  const saveRunRecords = (records: readonly RunRecord[]): boolean => {
    if (!saveRuns(readWriteStorage, records)) return false;
    const ids = new Set(records.map((r) => r.id));
    setRuns((prev) => ({
      ...prev,
      runs: [...prev.runs.filter((r) => !ids.has(r.id)), ...records].sort(
        (a, b) => Date.parse(b.end) - Date.parse(a.end),
      ),
    }));
    return true;
  };
  const removeRuns = (ids: readonly string[], plan: Plan): boolean => {
    if (loadedPlan === undefined) throw new Error('No plan to unlink the removed runs from');
    if (!deleteRuns(readWriteStorage, ids)) return false;
    const gone = new Set(ids);
    setRuns((prev) => ({ ...prev, runs: prev.runs.filter((r) => !gone.has(r.id)) }));
    return store(updatePlan(loadedPlan, plan));
  };
  // The watch state re-renders App whenever the loop is turned off or on
  const { pendingTreadmill, importFailedAt } = useRunImport({
    plan: loadedPlan?.plan,
    enabled: !isWatchOff(),
    save: saveImport,
    runIds,
    saveRuns: saveRunRecords,
    removeRuns,
  });
  // A treadmill run waiting for its speeds is done, so it is not sent to the watch again
  const skip = useMemo(() => pendingTreadmill.map((t) => t.sessionId), [pendingTreadmill]);
  const {
    state: watch,
    askPermission,
    notNow,
    turnOn,
  } = useWatchSync(loadedPlan?.plan, indoor, skip);

  useEffect(() => onStorageWriteError(() => setWriteFailed(true)), []);

  useEffect(() => {
    if (needsSetup) window.location.replace('#/setup/kind');
  }, [needsSetup]);

  // Reports whether the plan was saved
  const store = (state: PlanState): boolean => {
    const saved = savePlan(writeStorage, state);
    setUnsaved(!saved);
    setLoaded({ status: 'ok', ...state });
    return saved;
  };

  const selectRequest = (next: Loaded) => {
    store(newPlanState(next.plan));
    go({ name: 'today' }, defaultDate(next.plan, localToday(new Date())));
  };

  if (needsSetup) return null;

  if (loadedPlan === undefined) {
    return (
      <main className="shell">
        {route.name === 'plans' && <Picker onSelect={selectRequest} />}
        {route.name === 'setup' && (
          <SetupRoute
            step={route.step}
            hasPlan={false}
            onCreate={selectRequest}
            notice={loaded.status === 'invalid' ? INVALID_NOTICE : undefined}
          />
        )}
      </main>
    );
  }

  const { plan, history } = loadedPlan;
  const { request } = plan;
  const today = localToday(new Date());
  const date = routeDate ?? defaultDate(plan, today);
  const newPlan = () => {
    saveDraft(writeStorage, requestToDraft(request));
    go({ name: 'setup', step: 'kind' }, date);
  };

  const propose: Propose = (proposal, label, afterApply) =>
    setPending({ proposal, label, afterApply });

  const apply = ({ proposal, label, afterApply }: Pending) => {
    const next = applyProposal(loadedPlan, proposal, label, new Date());
    store(next);
    setPending(undefined);
    afterApply?.(next.plan);
  };

  // The session just set stays even when past, so a run already done can still be marked
  const setTreadmill = (sessionId: string, on: boolean) => {
    const others = pruneIndoor(
      indoor.filter((id) => id !== sessionId),
      plan,
      today,
    );
    const next = on ? [...others, sessionId] : others;
    setUnsaved(!saveIndoor(writeStorage, next));
    setIndoor(next);
  };

  const saveZones = (next: HrSetting): boolean => {
    setHrSetting(next);
    return saveHrSetting(writeStorage, next);
  };

  const undo = (id: string) => store(undoTo(loadedPlan, id));
  const update = (plan: Plan) => store(updatePlan(loadedPlan, plan));

  // Treadmill speeds typed for a recorded run also go into that run's snapshot
  const saveLog = (next: Plan, sessionId: string) => {
    update(next);
    const log = logFor(next, sessionId);
    if (log?.where !== 'treadmill' || log.repKph === undefined) return;
    const record = runs.find((r) => r.id === log.runId);
    if (record?.planned === undefined) return;
    let withSpeeds: RunRecord;
    try {
      withSpeeds = checkRunRecord(withRepKph(record, log.repKph, 'treadmill'));
    } catch (e) {
      if (!(e instanceof InvalidRequestError)) throw e;
      console.warn(`Keeping the run ${record.id} without the typed speeds: ${e.message}`);
      return;
    }
    if (!saveRunRecords([withSpeeds])) setUnsaved(true);
  };

  const deleteRun = (id: string): boolean => {
    if (!removeRuns([id], unlinkRun(plan, id))) return false;
    go({ name: 'activity' }, date);
    return true;
  };

  const active =
    route.name === 'today' || route.name === 'plan' || route.name === 'activity'
      ? route.name
      : null;

  return (
    <>
      <main className="shell">
        {(unsaved || writeFailed) && (
          <p role="status" className="setup-notice">
            {UNSAVED_NOTICE}
          </p>
        )}
        {route.name === 'today' && (
          <Today
            plan={plan}
            date={date}
            today={today}
            go={go}
            propose={propose}
            update={update}
            watch={watch}
            onTurnOn={turnOn}
            {...(importFailedAt !== undefined && { importFailedAt })}
          />
        )}
        {route.name === 'insights' && <PaceInsights plan={plan} date={date} today={today} />}
        {route.name === 'plan' && (
          <PlanScreen
            plan={plan}
            date={date}
            today={today}
            history={history}
            onNewPlan={newPlan}
            onUndo={undo}
            propose={propose}
          />
        )}
        {route.name === 'activity' && (
          <Activity runs={runs} date={date} indexReadable={indexReadable} />
        )}
        {route.name === 'run' && (
          <RunRoute
            run={runs.find((r) => r.id === route.id)}
            zones={resolveZones(hrSetting, healthBirthDate, today)}
            date={date}
            plan={plan}
            onDelete={() => deleteRun(route.id)}
          />
        )}
        {route.name === 'zones' && (
          <Zones
            setting={hrSetting}
            healthBirthDate={healthBirthDate}
            today={today}
            onSave={saveZones}
            back={
              lastRunId.current === undefined
                ? { label: 'Activity', href: toHash({ name: 'activity' }, date) }
                : { label: 'Run', href: toHash({ name: 'run', id: lastRunId.current }, date) }
            }
          />
        )}
        {route.name === 'plans' && <Picker current={request} onSelect={selectRequest} />}
        {route.name === 'workout' && (
          <Workout
            plan={plan}
            date={date}
            id={route.id}
            today={today}
            propose={propose}
            go={go}
            update={(next) => saveLog(next, route.id)}
            indoor={indoor}
            setTreadmill={setTreadmill}
            pendingTreadmill={pendingTreadmill}
            runIds={runIds}
            watch={watch}
            onTurnOn={turnOn}
          />
        )}
        {route.name === 'setup' && (
          <SetupRoute step={route.step} hasPlan onCreate={selectRequest} />
        )}
      </main>
      {route.name !== 'setup' && <TabBar active={active} date={date} />}
      {watch.kind === 'needsPermission' && (
        <WatchPermissionSheet onContinue={() => void askPermission()} onNotNow={notNow} />
      )}
      {pending && (
        <ChangePreview
          proposal={pending.proposal}
          label={pending.label}
          onApply={() => apply(pending)}
          onCancel={() => setPending(undefined)}
        />
      )}
    </>
  );
}

function RunRoute({
  run,
  date,
  ...rest
}: Omit<ComponentProps<typeof RunScreen>, 'run'> & { run: RunRecord | undefined }) {
  if (run === undefined) {
    return (
      <div className="workout">
        <p className="body">This run is no longer here.</p>
        <a className="today-link" href={toHash({ name: 'activity' }, date)}>
          Activity
        </a>
      </div>
    );
  }
  return <RunScreen run={run} date={date} {...rest} />;
}
