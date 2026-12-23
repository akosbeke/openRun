import { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import type { IsoDate } from '@plansays/engine';
import { followPlace, goToHash, openPlace, replaceHash, scrollToPlace } from './lib/navigation';
import type { NavKind } from './lib/navigation';
import { focusPage, focusPressed } from './lib/pageFocus';
import { changePage } from './lib/pageTransition';
import { parseHash, toHash } from './lib/route';
import { sendSwipeBack } from './lib/swipeBack';
import type { Route } from './lib/route';

export type Go = (route: Route, date: IsoDate, how?: { replace?: boolean }) => void;

export function useHashRoute(): {
  route: Route;
  date: IsoDate | undefined;
  go: Go;
  nav: NavKind;
} {
  const [place, setPlace] = useState(openPlace);
  useEffect(() => followPlace((next) => changePage(next, () => setPlace(next))), []);
  useEffect(sendSwipeBack, []);
  useEffect(focusPressed, []);
  // Before paint, so a page never shows at the scroll of the one before it
  useLayoutEffect(() => {
    const endScroll = place.scrollY === undefined ? undefined : scrollToPlace(place.scrollY);
    focusPage(place);
    return endScroll;
  }, [place]);
  // The route follows without the async hashchange. Between two screens the old one stays until the
  // transition starts
  const go = useCallback<Go>((route, date, { replace = false } = {}) => {
    const hash = toHash(route, date);
    if (replace) replaceHash(hash);
    else goToHash(hash);
  }, []);
  const { route, date } = parseHash(place.hash);
  return { route, date, go, nav: place.nav };
}
