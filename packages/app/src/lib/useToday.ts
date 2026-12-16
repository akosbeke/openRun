import { useEffect, useState } from 'react';
import type { IsoDate } from '@openrun/engine';
import { localToday } from './dates';

const untilMidnight = (now: Date) =>
  new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime() - now.getTime();

// Today, also once midnight has passed with the app open or away
export function useToday(): IsoDate {
  const [today, setToday] = useState(() => localToday(new Date()));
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
  return today;
}
