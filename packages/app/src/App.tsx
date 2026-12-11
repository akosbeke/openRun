import { useEffect, useState } from 'react';
import { TabBar } from './components/TabBar';
import { defaultDate, localToday } from './lib/dates';
import type { Loaded } from './lib/planSource';
import { loadPlan, newPlanState, savePlan } from './lib/planStore';
import type { LoadedPlan } from './lib/planStore';
import { requestToDraft } from './lib/setup/draft';
import { loadDraft, saveDraft } from './lib/setup/storage';
import { readStorage, readWriteStorage, writeStorage } from './lib/storage';
import { Picker } from './screens/Picker';
import { PlanScreen } from './screens/PlanScreen';
import { SetupRoute } from './screens/setup/SetupRoute';
import { Today } from './screens/Today';
import { Workout } from './screens/Workout';
import { useHashRoute } from './useHashRoute';

const INVALID_NOTICE = "Your saved plan couldn't be read, so let's set up a new one.";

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
  const { route, date: routeDate, go } = useHashRoute();
  const loadedPlan = loaded.status === 'ok' ? loaded : undefined;
  const needsSetup = loadedPlan === undefined && route.name !== 'setup' && route.name !== 'plans';

  useEffect(() => {
    if (needsSetup) window.location.replace('#/setup/kind');
  }, [needsSetup]);

  const selectRequest = (next: Loaded) => {
    const state = newPlanState(next.plan);
    savePlan(writeStorage, state);
    setLoaded({ status: 'ok', ...state });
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

  const { plan } = loadedPlan;
  const { request } = plan;
  const date = routeDate ?? defaultDate(plan, localToday(new Date()));
  const newPlan = () => {
    saveDraft(writeStorage, requestToDraft(request));
    go({ name: 'setup', step: 'kind' }, date);
  };

  const active = route.name === 'today' || route.name === 'plan' ? route.name : null;

  return (
    <>
      <main className="shell">
        {route.name === 'today' && <Today plan={plan} date={date} go={go} />}
        {route.name === 'plan' && <PlanScreen plan={plan} date={date} onNewPlan={newPlan} />}
        {route.name === 'plans' && <Picker current={request} onSelect={selectRequest} />}
        {route.name === 'workout' && <Workout plan={plan} date={date} id={route.id} />}
        {route.name === 'setup' && (
          <SetupRoute step={route.step} hasPlan onCreate={selectRequest} />
        )}
      </main>
      {route.name !== 'setup' && <TabBar active={active} date={date} />}
    </>
  );
}
