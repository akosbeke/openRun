import { useCallback, useEffect, useState } from 'react';
import type { IsoDate } from '@openrun/engine';
import { parseHash, toHash } from './lib/route';
import type { Route } from './lib/route';

export type Go = (route: Route, date: IsoDate) => void;

export function useHashRoute(): { route: Route; date: IsoDate | undefined; go: Go } {
  const [hash, setHash] = useState(() => window.location.hash);
  useEffect(() => {
    const onChange = () => setHash(window.location.hash);
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  // The route follows at once, not on the async hashchange, so a screen never renders under the old route
  const go = useCallback<Go>((route, date) => {
    window.location.hash = toHash(route, date);
    setHash(window.location.hash);
  }, []);
  const { route, date } = parseHash(hash);
  return { route, date, go };
}
