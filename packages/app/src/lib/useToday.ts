import { useEffect, useState } from 'react';
import type { IsoDate } from '@plansays/engine';
import { localToday } from './dates';

const untilMidnight = (now: Date) =>
  new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime() - now.getTime();

// Today, also once midnight has passed with the app open or away. Every render reads the clock; the
// state only makes one happen
export function useToday(): IsoDate {
  const [, setToday] = useState(() => localToday(new Date()));
  useEffect(() => {
    let timer: number;
    const refresh = () => {
      window.clearTimeout(timer);
      const now = new Date();
      timer = window.setTimeout(refresh, untilMidnight(now));
      setToday(localToday(now));
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    refresh();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);
  return localToday(new Date());
}
