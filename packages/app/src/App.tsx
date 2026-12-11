import { useState } from 'react';
import { TabBar } from './components/TabBar';
import { defaultDate, localToday } from './lib/dates';
import { loadRequest, saveRequest } from './lib/planSource';
import type { Loaded, LoadedRequest } from './lib/planSource';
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
      console.warn('Storage is unavailable; the plan choice will not persist.', e);
    }
  },
};

export function App() {
  const [loaded, setLoaded] = useState<LoadedRequest>(() => loadRequest(readStorage));
  const { route, date: routeDate, go } = useHashRoute();
  const { plan, request, fallbackReason } = loaded;
  const date = routeDate ?? defaultDate(plan, localToday(new Date()));

  const selectRequest = (next: Loaded) => {
    saveRequest(writeStorage, next.request);
    setLoaded(next);
    go({ name: 'today' }, defaultDate(next.plan, localToday(new Date())));
  };

  const active = route.name === 'today' || route.name === 'plan' ? route.name : null;

  return (
    <>
      <main className="shell">
        {route.name === 'today' && <Today plan={plan} date={date} go={go} />}
        {route.name === 'plan' && <PlanScreen plan={plan} date={date} />}
        {route.name === 'plans' && (
          <Picker current={request} fallbackReason={fallbackReason} onSelect={selectRequest} />
        )}
        {route.name === 'workout' && <Workout plan={plan} date={date} id={route.id} />}
      </main>
      <TabBar active={active} date={date} />
    </>
  );
}
