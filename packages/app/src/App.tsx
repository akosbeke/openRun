import { useState } from 'react';
import type { Plan, PlanRequest } from '@openrun/engine';
import { TabBar } from './components/TabBar';
import { defaultDate, localToday } from './lib/dates';
import { loadRequest, saveRequest } from './lib/planSource';
import { Picker } from './screens/Picker';
import { PlanScreen } from './screens/PlanScreen';
import { Today } from './screens/Today';
import { Workout } from './screens/Workout';
import { useHashRoute } from './useHashRoute';

const isStorageDenied = (e: unknown) =>
  e instanceof DOMException && (e.name === 'SecurityError' || e.name === 'QuotaExceededError');

const readStorage = {
  getItem(key: string): string | null {
    try {
      return localStorage.getItem(key);
    } catch (e) {
      if (isStorageDenied(e)) return null;
      throw e;
    }
  },
};

const writeStorage = {
  setItem(key: string, value: string): void {
    try {
      localStorage.setItem(key, value);
    } catch (e) {
      if (!isStorageDenied(e)) throw e;
    }
  },
};

export function App() {
  const [loaded, setLoaded] = useState(() => loadRequest(readStorage));
  const { route, date: routeDate, go } = useHashRoute();
  const { plan, request, fellBack } = loaded;
  const date = routeDate ?? defaultDate(plan, localToday(new Date()));

  const selectRequest = (next: PlanRequest, nextPlan: Plan) => {
    saveRequest(writeStorage, next);
    setLoaded({ request: next, plan: nextPlan, fellBack: false });
    go({ name: 'today' }, defaultDate(nextPlan, localToday(new Date())));
  };

  const active = route.name === 'today' || route.name === 'plan' ? route.name : null;

  return (
    <>
      <main className="shell">
        {route.name === 'today' && <Today plan={plan} date={date} go={go} />}
        {route.name === 'plan' && <PlanScreen plan={plan} date={date} go={go} />}
        {route.name === 'plans' && (
          <Picker current={request} fellBack={fellBack} onSelect={selectRequest} />
        )}
        {route.name === 'workout' && <Workout plan={plan} date={date} go={go} id={route.id} />}
      </main>
      <TabBar active={active} date={date} go={go} />
    </>
  );
}
