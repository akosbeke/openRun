import { useEffect, useState } from 'react';
import type { Plan, Proposal } from '@openrun/engine';
import { ChangePreview } from './components/ChangePreview';
import { TabBar } from './components/TabBar';
import { WatchPermissionSheet } from './components/WatchPermissionSheet';
import { defaultDate, localToday } from './lib/dates';
import type { Loaded } from './lib/planSource';
import {
  applyProposal,
  loadPlan,
  newPlanState,
  savePlan,
  undoTo,
  updatePlan,
} from './lib/planStore';
import type { LoadedPlan, PlanState, Propose } from './lib/planStore';
import { requestToDraft } from './lib/setup/draft';
import { loadDraft, saveDraft } from './lib/setup/storage';
import { onStorageWriteError, readStorage, readWriteStorage, writeStorage } from './lib/storage';
import { loadIndoor, pruneIndoor, saveIndoor } from './lib/watch/indoor';
import { useWatchSync } from './lib/watch/useWatchSync';
import { Picker } from './screens/Picker';
import { PaceInsights } from './screens/PaceInsights';
import { PlanScreen } from './screens/PlanScreen';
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

// A plan the engine rejects still names its request, so setup starts from it unless a draft is in progress
function loadInitial(): LoadedPlan {
  const loaded = loadPlan(readWriteStorage);
  if (loaded.status === 'invalid' && loaded.request && loadDraft(readStorage) === undefined) {
    saveDraft(writeStorage, requestToDraft(loaded.request));
  }
  return loaded;
}

// Stable identity: the watch sync re-runs when the list changes
const NO_SKIP: readonly string[] = [];

export function App() {
  const [loaded, setLoaded] = useState<LoadedPlan>(loadInitial);
  const [pending, setPending] = useState<Pending>();
  const [unsaved, setUnsaved] = useState(false);
  // A write that failed after store() returned; stays until relaunch
  const [writeFailed, setWriteFailed] = useState(false);
  const [indoor, setIndoor] = useState<readonly string[]>(() => loadIndoor(readStorage));
  const { route, date: routeDate, go } = useHashRoute();
  const loadedPlan = loaded.status === 'ok' ? loaded : undefined;
  const needsSetup = loadedPlan === undefined && route.name !== 'setup' && route.name !== 'plans';
  const {
    state: watch,
    askPermission,
    notNow,
    turnOn,
  } = useWatchSync(loadedPlan?.plan, indoor, NO_SKIP);

  useEffect(() => onStorageWriteError(() => setWriteFailed(true)), []);

  useEffect(() => {
    if (needsSetup) window.location.replace('#/setup/kind');
  }, [needsSetup]);

  const store = (state: PlanState) => {
    setUnsaved(!savePlan(writeStorage, state));
    setLoaded({ status: 'ok', ...state });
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

  const undo = (id: string) => store(undoTo(loadedPlan, id));
  const update = (plan: Plan) => store(updatePlan(loadedPlan, plan));

  const active = route.name === 'today' || route.name === 'plan' ? route.name : null;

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
        {route.name === 'plans' && <Picker current={request} onSelect={selectRequest} />}
        {route.name === 'workout' && (
          <Workout
            plan={plan}
            date={date}
            id={route.id}
            today={today}
            propose={propose}
            go={go}
            update={update}
            indoor={indoor}
            setTreadmill={setTreadmill}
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
