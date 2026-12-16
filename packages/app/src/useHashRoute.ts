import { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import type { IsoDate } from '@openrun/engine';
import { followPlace, openPlace, pushHash, replaceHash, staysOnTabs } from './lib/navigation';
import type { NavKind } from './lib/navigation';
import { parseHash, toHash } from './lib/route';
import type { Route } from './lib/route';

export type Go = (route: Route, date: IsoDate, how?: { replace?: boolean }) => void;

export function useHashRoute(): {
  route: Route;
  date: IsoDate | undefined;
  go: Go;
  nav: NavKind;
} {
  const [place, setPlace] = useState(openPlace);
  useEffect(() => followPlace(setPlace), []);
  // Before paint, so a page never shows at the scroll of the one before it
  useLayoutEffect(() => {
    if (place.scrollY !== undefined) window.scrollTo(0, place.scrollY);
  }, [place]);
  // The route follows at once, not on the async hashchange, so a screen never renders under the old route
  const go = useCallback<Go>((route, date, { replace = false } = {}) => {
    const hash = toHash(route, date);
    if (replace || staysOnTabs(hash)) replaceHash(hash);
    else pushHash(hash);
  }, []);
  const { route, date } = parseHash(place.hash);
  return { route, date, go, nav: place.nav };
}
