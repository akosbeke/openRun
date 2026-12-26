import { act, fireEvent, renderHook } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
import { useHashRoute } from '../useHashRoute';
import {
  cameFromHash,
  closeSetup,
  followPlace,
  followSwipeBack,
  goBack,
  isTab,
  keepHere,
  keepWeek,
  keptHere,
  keptWeek,
  leaveSetup,
  navKind,
  openPlace,
  placeOf,
  pushHash,
  replaceHash,
  scrollAfter,
  showSetupBack,
  swipeGoesBack,
} from './navigation';
import { showSheet } from './sheets';
import type { Place } from './navigation';
import type { Route } from './route';

const TODAY: Route = { name: 'today' };
const PLAN: Route = { name: 'plan' };
const WORKOUT: Route = { name: 'workout', id: 'a' };

describe('navKind', () => {
  it.each([
    ['tab to tab', TODAY, 2, PLAN, 2, 'tab'],
    ['Today to another date', TODAY, 2, TODAY, 2, 'replace'],
    ['a moved session', WORKOUT, 1, { name: 'workout', id: 'b' }, 1, 'replace'],
    ['a deleted run to Activity', { name: 'run', id: 'r' }, 1, { name: 'activity' }, 1, 'replace'],
    ['an entry without an index', TODAY, 0, WORKOUT, undefined, 'push'],
    ['a lower index', WORKOUT, 1, PLAN, 0, 'pop'],
    ['a lower index between tabs', PLAN, 1, TODAY, 0, 'pop'],
    ['a higher index, as with browser Forward', PLAN, 0, WORKOUT, 1, 'push'],
  ] as const)('%s', (_case, from, fromIndex, to, toIndex, kind) => {
    expect(navKind({ route: from, index: fromIndex }, { route: to, index: toIndex })).toBe(kind);
  });
});

describe('scrollAfter', () => {
  it('restores on pop, and starts at the top when nothing was remembered', () => {
    expect(scrollAfter('pop', false, 640)).toBe(640);
    expect(scrollAfter('pop', false, undefined)).toBe(0);
  });

  it('goes to the top on a push, a tab change and a replace by another screen', () => {
    expect(scrollAfter('push', true, 640)).toBe(0);
    expect(scrollAfter('tab', false, 640)).toBe(0);
    expect(scrollAfter('replace', false, 640)).toBe(0);
  });

  it('stays when the same screen is replaced, as on a date change', () => {
    expect(scrollAfter('replace', true, 640)).toBeUndefined();
  });
});

it('knows the tabs', () => {
  expect([TODAY, PLAN, { name: 'activity' } as const].every(isTab)).toBe(true);
  expect(isTab(WORKOUT)).toBe(false);
  expect(isTab({ name: 'plans' })).toBe(false);
});

it('names the places Back can lead to', () => {
  expect(placeOf({ name: 'past', id: 'x' })).toBe('pastPlan');
  expect(placeOf({ name: 'pastWorkout', plan: 'x', id: 'y' })).toBe('workout');
  expect(placeOf({ name: 'settingsServer' })).toBe('server');
  expect(placeOf({ name: 'settingsCalendar' })).toBe('calendar');
  expect(placeOf({ name: 'settingsGarmin' })).toBe('garmin');
  expect(placeOf({ name: 'settingsData' })).toBe('data');
  expect(placeOf({ name: 'settingsDeveloper' })).toBe('developer');
  expect(placeOf({ name: 'weeks' })).toBe('weeks');
  expect(placeOf({ name: 'plans' })).toBe('yourPlans');
  expect(placeOf({ name: 'paces' })).toBe('paces');
  expect(placeOf({ name: 'changes' })).toBe('changes');
  expect(placeOf({ name: 'setup', step: 'kind' })).toBeUndefined();
});

describe('history entries', () => {
  afterEach(() => vi.restoreAllMocks());

  const openAt = (hash: string) => {
    history.replaceState(null, '', hash);
    return renderHook(() => useHashRoute()).result;
  };

  it('a page opened with nothing before it came from nowhere', () => {
    openAt('#/workout/a');
    expect(cameFromHash()).toBeUndefined();
  });

  it('ignores history state it did not write', () => {
    history.replaceState({ index: 'x', from: '#/plan' }, '', '#/workout/a');
    expect(cameFromHash()).toBeUndefined();
  });

  it('a push remembers the page it left', () => {
    const result = openAt('#/plan?date=2026-12-11');
    act(() => pushHash('#/workout/a?date=2026-12-11'));
    expect(result.current).toMatchObject({ route: WORKOUT, nav: 'push' });
    expect(cameFromHash()).toBe('#/plan?date=2026-12-11');
  });

  it('an entry the browser made, as for a link, is a push', () => {
    const result = openAt('#/plan');
    const { length } = history;
    act(() => {
      history.pushState(null, '', '#/workout/a');
      window.dispatchEvent(new PopStateEvent('popstate'));
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    expect(history.length).toBe(length + 1);
    expect(result.current).toMatchObject({ route: WORKOUT, nav: 'push' });
    expect(history.state).toEqual({ index: 1, from: '#/plan' });
  });

  it('a link to the page that is open keeps where it came from', () => {
    openAt('#/plan');
    act(() => pushHash('#/workout/a'));
    // The browser replaces the entry and drops its state
    act(() => {
      history.replaceState(null, '', '#/workout/a');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(history.state).toEqual({ index: 1, from: '#/plan' });
  });

  it('a replace keeps where the page came from', () => {
    openAt('#/plan');
    act(() => pushHash('#/workout/a'));
    const { length } = history;
    act(() => replaceHash('#/workout/b'));
    expect(history.length).toBe(length);
    expect(cameFromHash()).toBe('#/plan');
  });

  it('remembers the scroll of each page for the way back', () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    const scrollY = vi.spyOn(window, 'scrollY', 'get').mockReturnValue(640);
    openAt('#/plan');
    act(() => pushHash('#/workout/a'));
    expect(scrollTo).toHaveBeenLastCalledWith(0, 0);
    scrollY.mockReturnValue(80);
    act(() => history.back());
    expect(scrollTo).toHaveBeenLastCalledWith(0, 640);
    expect(history.scrollRestoration).toBe('manual');
  });

  it('keeps a name for its entry only', () => {
    openAt('#/plan');
    expect(keptHere('open')).toBe(false);
    keepHere('open');
    act(() => pushHash('#/workout/a'));
    expect(keptHere('open')).toBe(false);
    act(() => history.back());
    expect(window.location.hash).toBe('#/plan');
    expect(keptHere('open')).toBe(true);
    expect(keptHere('other')).toBe(false);
    act(() => replaceHash('#/plan?date=2026-12-12'));
    expect(keptHere('open')).toBe(true);
    act(() => replaceHash('#/today'));
    act(() => replaceHash('#/plan'));
    expect(keptHere('open')).toBe(false);
  });

  it('a page pushed where a kept one was starts without its names', () => {
    openAt('#/plan');
    act(() => pushHash('#/past/a'));
    keepHere('open');
    act(() => history.back());
    act(() => pushHash('#/past/b'));
    expect(keptHere('open')).toBe(false);
  });

  it('keeps the week for its entry only, beside its names', () => {
    openAt('#/plan');
    expect(keptWeek()).toBeUndefined();
    keepHere('open');
    keepWeek({ planId: 'a', index: 0 });
    expect(keptWeek()).toEqual({ planId: 'a', index: 0 });
    keepWeek({ planId: 'a', index: 3 });
    keepHere('other');
    act(() => pushHash('#/workout/a'));
    expect(keptWeek()).toBeUndefined();
    act(() => history.back());
    expect(keptWeek()).toEqual({ planId: 'a', index: 3 });
    expect(keptHere('open')).toBe(true);
    act(() => replaceHash('#/plan?date=2026-12-12'));
    expect(keptWeek()).toEqual({ planId: 'a', index: 3 });
    act(() => replaceHash('#/today'));
    act(() => replaceHash('#/plan'));
    expect(keptWeek()).toBeUndefined();
  });

  it('lets go of a week, and not of the names beside it', () => {
    openAt('#/plan');
    keepHere('open');
    keepWeek({ planId: 'a', index: 3 });
    keepWeek(undefined);
    expect(keptWeek()).toBeUndefined();
    expect(keptHere('open')).toBe(true);
  });

  it('lets go of a name, and of every name after a reload', () => {
    openAt('#/plan');
    keepHere('open');
    keepHere('open', false);
    expect(keptHere('open')).toBe(false);
    keepHere('open');
    openPlace();
    expect(keptHere('open')).toBe(false);
  });

  describe('on a page that grows after it opened', () => {
    let y = 0;
    let max = 0;
    let grow: () => void = () => undefined;
    const disconnect = vi.fn(() => {
      grow = () => undefined;
    });

    // Back on Plan, which was left at 640, while it is only tall enough for max
    const backOnPlan = () => {
      vi.stubGlobal(
        'ResizeObserver',
        class {
          constructor(callback: () => void) {
            grow = callback;
          }
          observe() {}
          disconnect = disconnect;
        },
      );
      vi.spyOn(window, 'scrollTo').mockImplementation(((_x: number, to: number) => {
        y = Math.min(to, max);
      }) as typeof window.scrollTo);
      vi.spyOn(window, 'scrollY', 'get').mockImplementation(() => y);
      const page = document.documentElement;
      vi.spyOn(page, 'scrollHeight', 'get').mockImplementation(() => page.clientHeight + max);
      y = 640;
      max = 100;
      disconnect.mockClear();
      openAt('#/plan');
      act(() => pushHash('#/workout/a'));
      act(() => history.back());
      expect(y).toBe(100);
    };
    const growTo = (height: number) => {
      max = height;
      grow();
    };
    afterEach(() => {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    });

    it('reaches the remembered scroll once the page is tall enough, then lets go', () => {
      backOnPlan();
      growTo(300);
      expect(y).toBe(300);
      expect(disconnect).not.toHaveBeenCalled();
      growTo(900);
      expect(y).toBe(640);
      expect(disconnect).toHaveBeenCalledTimes(1);
    });

    // As the tap on the status bar, which the page sees only as a scroll
    const systemScrollTo = (to: number) => {
      y = to;
      window.dispatchEvent(new Event('scroll'));
    };

    it('lets a scroll up by the system win', () => {
      backOnPlan();
      systemScrollTo(60);
      expect(disconnect).toHaveBeenCalledTimes(1);
      growTo(900);
      expect(y).toBe(60);
    });

    it('is not ended by its own scroll, also when the page grew before the event came', () => {
      backOnPlan();
      window.dispatchEvent(new Event('scroll'));
      max = 300;
      window.dispatchEvent(new Event('scroll'));
      expect(disconnect).not.toHaveBeenCalled();
      growTo(900);
      expect(y).toBe(640);
    });

    it('is not ended by a page that gets shorter for a moment', () => {
      backOnPlan();
      max = 40;
      systemScrollTo(40);
      expect(disconnect).not.toHaveBeenCalled();
      growTo(900);
      expect(y).toBe(640);
    });

    it.each(['wheel', 'touchstart', 'pointerdown', 'keydown'])('lets go on %s', (type) => {
      backOnPlan();
      window.dispatchEvent(new Event(type));
      expect(disconnect).toHaveBeenCalledTimes(1);
    });

    it('lets go on the next navigation', () => {
      backOnPlan();
      act(() => pushHash('#/workout/b'));
      expect(disconnect).toHaveBeenCalledTimes(1);
    });

    it('lets go after a while', () => {
      vi.useFakeTimers();
      backOnPlan();
      vi.advanceTimersByTime(1900);
      expect(disconnect).not.toHaveBeenCalled();
      vi.advanceTimersByTime(200);
      expect(disconnect).toHaveBeenCalledTimes(1);
    });
  });

  it('go replaces between tabs and dates, and pushes a page', () => {
    const result = openAt('#/today?date=2026-12-11');
    const { length } = history;
    act(() => result.current.go(TODAY, '2026-12-12'));
    expect(result.current).toMatchObject({ date: '2026-12-12', nav: 'replace' });
    act(() => result.current.go(PLAN, '2026-12-12'));
    expect(result.current.nav).toBe('tab');
    expect(history.length).toBe(length);
    act(() => result.current.go(WORKOUT, '2026-12-12'));
    expect(history.length).toBe(length + 1);
    act(() => result.current.go({ name: 'activity' }, '2026-12-12', { replace: true }));
    expect(result.current).toMatchObject({ route: { name: 'activity' }, nav: 'replace' });
    expect(history.length).toBe(length + 1);
  });
});

describe('what is animated in setup', () => {
  let place: Place;
  let stop: () => void;
  const openAt = (hash: string) => {
    history.replaceState(null, '', hash);
    place = openPlace();
    stop = followPlace((next) => (place = next));
  };
  afterEach(() => stop());

  it('a step to the next one', () => {
    openAt('#/setup/kind');
    pushHash('#/setup/race');
    expect(place).toMatchObject({ nav: 'push', animated: true });
  });

  it("the app's way back to the step before", async () => {
    openAt('#/setup/kind');
    pushHash('#/setup/race');
    goBack('#/setup/kind');
    await vi.waitFor(() => expect(place.hash).toBe('#/setup/kind'));
    expect(place).toMatchObject({ nav: 'pop', animated: true });
  });

  it('not a redirect to another step', () => {
    openAt('#/setup/preview');
    replaceHash('#/setup/kind');
    expect(place).toMatchObject({ nav: 'replace', animated: false });
  });

  it.each(['#/plan', '#/today'])('not the way out to %s', (hash) => {
    openAt('#/setup/preview');
    pushHash(hash);
    expect(place).toMatchObject({ nav: 'push', animated: false });
  });
});

it('a redirect to another setup step opens at the top', () => {
  history.replaceState(null, '', '#/setup/preview');
  openPlace();
  let place: Place | undefined;
  const stop = followPlace((next) => (place = next));
  replaceHash('#/setup/start');
  stop();
  expect(place).toMatchObject({ nav: 'replace', scrollY: 0 });
});

describe('the page left', () => {
  let place: Place;
  let stop: () => void;
  const openAt = (hash: string) => {
    history.replaceState(null, '', hash);
    place = openPlace();
    stop = followPlace((next) => (place = next));
  };
  afterEach(() => stop());

  it('is the one on screen before, with none before the first', () => {
    openAt('#/today');
    expect(place).not.toHaveProperty('left');
    pushHash('#/workout/a');
    expect(place.left).toBe('#/today');
    replaceHash('#/workout/b');
    expect(place.left).toBe('#/workout/a');
  });

  it('is none after a redirect at launch, which shows the first page', () => {
    openAt('');
    replaceHash('#/setup/kind');
    expect(place).not.toHaveProperty('left');
    pushHash('#/setup/race');
    expect(place.left).toBe('#/setup/kind');
  });

  it('is the first page when its session moves, or when it goes back with nothing before it', () => {
    openAt('#/workout/a');
    replaceHash('#/workout/b');
    expect(place.left).toBe('#/workout/a');
    stop();
    openAt('#/workout/a');
    goBack('#/today');
    expect(place).toMatchObject({ nav: 'replace', left: '#/workout/a' });
  });
});

describe('going back to a parent', () => {
  it('still works after a call to go back to the page that is open', () => {
    history.replaceState(null, '', '#/settings');
    openPlace();
    goBack('#/settings');
    goBack('#/today');
    expect(window.location.hash).toBe('#/today');
  });

  it('goes to the parent itself when asked, not to the page that opened this one', () => {
    history.replaceState(null, '', '#/setup/preview');
    openPlace();
    pushHash('#/setup/race');
    goBack('#/setup/kind', { only: true });
    expect(window.location.hash).toBe('#/setup/kind');
    expect(cameFromHash()).toBe('#/setup/preview');
  });

  it('goes back in the history to the parent that opened this page', async () => {
    history.replaceState(null, '', '#/setup/kind');
    openPlace();
    pushHash('#/setup/race');
    goBack('#/setup/kind', { only: true });
    await vi.waitFor(() => expect(window.location.hash).toBe('#/setup/kind'));
    // A replace would have kept the index and where the page came from
    expect(history.state).toEqual({ index: 0, setupStart: 0 });
  });
});

describe('leaving setup', () => {
  let place: Place;
  let stop: () => void;
  // Opens a page with the given pages behind it, each pushed from the one before
  const openOn = (...hashes: [string, ...string[]]) => {
    history.replaceState(null, '', hashes[0]);
    place = openPlace();
    stop = followPlace((next) => (place = next));
    for (const hash of hashes.slice(1)) pushHash(hash);
  };
  afterEach(() => stop());
  const settled = (index: number) => vi.waitFor(() => expect(history.state.index).toBe(index));

  it('shows the page at once and leaves no step behind', async () => {
    openOn('#/today', '#/settings', '#/setup/kind', '#/setup/race', '#/setup/you');
    leaveSetup('#/today');
    expect(place).toMatchObject({ hash: '#/today', animated: false });
    await settled(2);
    expect(window.location.hash).toBe('#/today');
    expect(history.state).toEqual({ index: 2, from: '#/settings' });
    // The next page follows it
    pushHash('#/workout/a');
    expect(history.state).toEqual({ index: 3, from: '#/today' });
  });

  it('to the page that opened it, goes back to that page', async () => {
    openOn('#/today', '#/settings', '#/setup/kind', '#/setup/race');
    leaveSetup('#/settings');
    await settled(1);
    expect(window.location.hash).toBe('#/settings');
    expect(history.state).toEqual({ index: 1, from: '#/today' });
  });

  it('to another tab than the one that opened it, takes its place', async () => {
    openOn('#/settings', '#/plan', '#/setup/kind', '#/setup/race');
    leaveSetup('#/today?date=2026-12-21');
    await settled(1);
    expect(window.location.hash).toBe('#/today?date=2026-12-21');
    expect(history.state).toEqual({ index: 1, from: '#/settings' });
  });

  it('with nothing before it, leaves the page as the first', async () => {
    openOn('');
    replaceHash('#/setup/kind');
    pushHash('#/setup/race');
    leaveSetup('#/today');
    await settled(0);
    expect(window.location.hash).toBe('#/today');
    expect(history.state).toEqual({ index: 0 });
  });

  it('from a setup opened at launch, the page left is setup, not a launch redirect', () => {
    openOn('');
    replaceHash('#/setup/kind');
    leaveSetup('#/today');
    expect(place).toMatchObject({ hash: '#/today', left: '#/setup/kind' });
  });

  it('after a reload, still knows where setup began', async () => {
    openOn('#/plan', '#/setup/kind', '#/setup/race');
    stop();
    place = openPlace();
    stop = followPlace((next) => (place = next));
    pushHash('#/setup/you');
    leaveSetup('#/plan');
    await settled(0);
    expect(window.location.hash).toBe('#/plan');
  });

  it('from a page that is not in setup, goes there as any other change', () => {
    openOn('#/past/a');
    leaveSetup('#/today');
    expect(history.state).toEqual({ index: 1, from: '#/past/a' });
  });

  describe('until the browser has gone back past the steps', () => {
    afterEach(() => {
      vi.useRealTimers();
      vi.restoreAllMocks();
    });

    it('ignores the app going to another page', async () => {
      // The browser goes back a moment later
      const go = history.go.bind(history);
      let goneBack: () => void = () => undefined;
      vi.spyOn(history, 'go').mockImplementation((delta) => (goneBack = () => go(delta)));
      openOn('#/today', '#/settings', '#/setup/kind', '#/setup/race');
      leaveSetup('#/today');
      for (const change of [
        () => pushHash('#/workout/a'),
        () => replaceHash('#/plan'),
        () => goBack('#/settings'),
      ]) {
        change();
        expect(window.location.hash).toBe('#/today');
      }
      goneBack();
      await settled(2);
      expect(window.location.hash).toBe('#/today');
      expect(history.state).toEqual({ index: 2, from: '#/settings' });
      expect(place.hash).toBe('#/today');
    });

    it.each([
      ['an entry other than the one behind setup', () => history.back()],
      [
        'an entry the app did not write',
        () => {
          history.replaceState(null, '', '#/plan');
          window.dispatchEvent(new PopStateEvent('popstate'));
        },
      ],
    ])('logs and shows where the browser went, when it lands on %s', async (_, land) => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      vi.spyOn(history, 'go').mockImplementation(land);
      openOn('#/today', '#/settings', '#/setup/kind', '#/setup/race');
      leaveSetup('#/today');
      await vi.waitFor(() => expect(place.hash).toBe(window.location.hash));
      expect(place.hash).not.toBe('#/today');
      expect(error).toHaveBeenCalledOnce();
      pushHash('#/workout/a');
      expect(window.location.hash).toBe('#/workout/a');
    });

    it('logs and gives up when the browser does not go back within a second', () => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      vi.spyOn(history, 'go').mockImplementation(() => undefined);
      vi.useFakeTimers();
      openOn('#/today', '#/settings', '#/setup/kind', '#/setup/race');
      leaveSetup('#/today');
      vi.advanceTimersByTime(999);
      expect(error).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(error).toHaveBeenCalledOnce();
      pushHash('#/workout/a');
      expect(window.location.hash).toBe('#/workout/a');
    });

    it('goes back no further than the history goes', () => {
      const go = vi.spyOn(history, 'go').mockImplementation(() => undefined);
      openOn('#/today', '#/settings', '#/setup/kind', '#/setup/race');
      vi.spyOn(history, 'length', 'get').mockReturnValue(2);
      leaveSetup('#/today');
      expect(go).toHaveBeenCalledWith(-1);
    });

    it('never goes forward', () => {
      const go = vi.spyOn(history, 'go');
      history.replaceState({ index: 0, setupStart: 3 }, '', '#/setup/kind');
      place = openPlace();
      stop = followPlace((next) => (place = next));
      leaveSetup('#/today');
      expect(go).not.toHaveBeenCalled();
      expect(window.location.hash).toBe('#/today');
    });
  });
});

describe('closing setup', () => {
  let place: Place;
  let stop: () => void;
  const open = () => {
    place = openPlace();
    stop = followPlace((next) => (place = next));
  };
  // Opens a page with the given pages behind it, each pushed from the one before
  const openOn = (...hashes: [string, ...string[]]) => {
    history.replaceState(null, '', hashes[0]);
    open();
    for (const hash of hashes.slice(1)) pushHash(hash);
  };
  const settled = (index: number) => vi.waitFor(() => expect(place.index).toBe(index));
  beforeEach(() => void vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined));
  afterEach(() => {
    stop();
    vi.restoreAllMocks();
  });

  it('goes back to the page that opened it, not to home', async () => {
    openOn('#/plan', '#/plans?date=2026-12-11', '#/setup/kind', '#/setup/race');
    closeSetup('#/plan');
    await settled(1);
    expect(window.location.hash).toBe('#/plans?date=2026-12-11');
    expect(history.state).toEqual({ index: 1, from: '#/plan' });
    expect(place).toMatchObject({ nav: 'pop', animated: false, left: '#/setup/race' });
    // Back goes where it went before setup
    goBack('#/plan');
    await settled(0);
    expect(window.location.hash).toBe('#/plan');
  });

  it('keeps the scroll, the names and the week of that page', async () => {
    openOn('#/today', '#/plan');
    keepHere('earlierWeeks');
    keepWeek({ planId: 'p1', index: 8 });
    const scrollY = vi.spyOn(window, 'scrollY', 'get').mockReturnValue(640);
    pushHash('#/setup/kind');
    scrollY.mockReturnValue(0);
    pushHash('#/setup/race');
    closeSetup('#/plan');
    await settled(1);
    expect(place.scrollY).toBe(640);
    expect(keptHere('earlierWeeks')).toBe(true);
    expect(keptWeek()).toEqual({ planId: 'p1', index: 8 });
  });

  it('after a reload in the middle of it, still goes back past every step', async () => {
    openOn('#/plan', '#/plans', '#/setup/kind', '#/setup/race');
    stop();
    open();
    pushHash('#/setup/you');
    closeSetup('#/plan');
    await settled(1);
    expect(window.location.hash).toBe('#/plans');
  });

  it('goes to home in place of the first step when setup was the first page', async () => {
    openOn('#/setup/kind', '#/setup/race');
    closeSetup('#/today');
    expect(place.hash).toBe('#/today');
    await vi.waitFor(() => expect(history.state).toEqual({ index: 0 }));
    expect(window.location.hash).toBe('#/today');
  });

  it('goes to home when the history does not reach back to the page that opened it', () => {
    vi.spyOn(history, 'go').mockImplementation(() => undefined);
    openOn('#/plans', '#/setup/kind', '#/setup/race');
    vi.spyOn(history, 'length', 'get').mockReturnValue(2);
    closeSetup('#/plan');
    expect(place.hash).toBe('#/plan');
  });

  it('goes back once on a double click', () => {
    // The browser goes back a moment later
    const go = vi.spyOn(history, 'go').mockImplementation(() => undefined);
    openOn('#/today', '#/plan', '#/setup/kind');
    closeSetup('#/plan');
    closeSetup('#/plan');
    expect(go).toHaveBeenCalledExactlyOnceWith(-1);
  });
});

describe('links to a tab', () => {
  const link = (href: string) => {
    const a = document.createElement('a');
    a.href = href;
    document.body.append(a);
    // Left to the browser, the link would load; only whether the app takes it over matters here
    const taken = vi.fn();
    const onClick = (e: Event) => {
      taken(e.defaultPrevented);
      e.preventDefault();
    };
    window.addEventListener('click', onClick, { once: true });
    return { a, taken };
  };
  afterEach(() => document.body.replaceChildren());

  const openAt = (hash: string) => {
    history.replaceState(null, '', hash);
    renderHook(() => useHashRoute());
  };

  it('replace the entry on a plain click from a tab', () => {
    openAt('#/today');
    const { length } = history;
    const { a, taken } = link('#/plan');
    fireEvent.click(a);
    expect(taken).toHaveBeenCalledWith(true);
    expect(window.location.hash).toBe('#/plan');
    expect(history.length).toBe(length);
  });

  it('say whether the tab bar or the page held them', () => {
    history.replaceState(null, '', '#/today');
    openPlace();
    let place: Place | undefined;
    const stop = followPlace((next) => (place = next));
    const { a } = link('#/plan');
    const bar = document.createElement('nav');
    bar.className = 'tabbar';
    document.body.append(bar);
    bar.append(a);
    fireEvent.click(a);
    expect(place).toMatchObject({ nav: 'tab', byTabBar: true });
    fireEvent.click(link('#/activity').a);
    stop();
    expect(place).toMatchObject({ nav: 'tab', hash: '#/activity' });
    expect(place).not.toHaveProperty('byTabBar');
  });

  it.each([
    { metaKey: true },
    { ctrlKey: true },
    { shiftKey: true },
    { altKey: true },
    { button: 1 },
  ])('are left to the browser with %o', (init) => {
    openAt('#/today');
    const { a, taken } = link('#/plan');
    fireEvent.click(a, init);
    expect(taken).toHaveBeenCalledWith(false);
    expect(window.location.hash).toBe('#/today');
  });

  it.each([
    ['from a page to a tab', '#/settings', '#/plan'],
    ['from a tab to a page', '#/today', '#/settings'],
  ])('are left to the browser %s', (_case, from, to) => {
    openAt(from);
    const { a, taken } = link(to);
    fireEvent.click(a);
    expect(taken).toHaveBeenCalledWith(false);
  });
});

describe('the swipe back', () => {
  let stop: () => void;
  // Opens a page with the given pages behind it, each pushed from the one before
  const openOn = (...hashes: [string, ...string[]]) => {
    history.replaceState(null, '', hashes[0]);
    openPlace();
    stop = followPlace(() => undefined);
    for (const hash of hashes.slice(1)) pushHash(hash);
  };
  let undos: (() => void)[] = [];
  // Undone after the test, also when it fails; returns a function that undoes it sooner
  const undoAfter = (undo: () => void): (() => void) => {
    let done = false;
    const once = () => {
      if (done) return;
      done = true;
      undo();
    };
    undos.push(once);
    return once;
  };
  afterEach(() => {
    for (const undo of undos.reverse()) undo();
    undos = [];
    stop();
  });

  it('goes back on a pushed page', () => {
    openOn('#/today', '#/settings');
    expect(swipeGoesBack()).toBe(true);
  });

  it('does nothing on a tab, even one pushed from another page', () => {
    openOn('#/settings', '#/plan');
    expect(swipeGoesBack()).toBe(false);
  });

  it('does nothing on a page opened with nothing behind it', () => {
    openOn('#/workout/a');
    expect(swipeGoesBack()).toBe(false);
  });

  it('goes back from the first setup step to the page that opened setup', () => {
    openOn('#/plan', '#/setup/kind');
    undoAfter(showSetupBack('kind', '#/plan'));
    expect(swipeGoesBack()).toBe(true);
  });

  it('goes back from a setup step to the step before it, when that step opened it', () => {
    openOn('#/setup/kind', '#/setup/race');
    undoAfter(showSetupBack('race', '#/setup/kind', { only: true }));
    expect(swipeGoesBack()).toBe(true);
  });

  it('does nothing in setup after a jump from the preview', () => {
    openOn('#/setup/kind', '#/setup/preview', '#/setup/race');
    undoAfter(showSetupBack('race', '#/setup/kind', { only: true }));
    expect(swipeGoesBack()).toBe(false);
  });

  it('does nothing in setup before the step has shown its Back, or with the Back of another step', () => {
    openOn('#/setup/kind', '#/setup/race');
    expect(swipeGoesBack()).toBe(false);
    undoAfter(showSetupBack('kind', '#/today'));
    expect(swipeGoesBack()).toBe(false);
  });

  it('does nothing while a sheet is open, also with two open', () => {
    openOn('#/today', '#/settings');
    const hideFirst = undoAfter(showSheet());
    const hideSecond = undoAfter(showSheet());
    expect(swipeGoesBack()).toBe(false);
    hideFirst();
    expect(swipeGoesBack()).toBe(false);
    hideSecond();
    expect(swipeGoesBack()).toBe(true);
  });

  it('tells its follower at once and on every change, once per change', async () => {
    openOn('#/today');
    const told: boolean[] = [];
    const unfollow = undoAfter(followSwipeBack((allowed) => told.push(allowed)));
    pushHash('#/settings');
    pushHash('#/settings/data');
    const hide = undoAfter(showSheet());
    hide();
    goBack('#/settings');
    await vi.waitFor(() => expect(window.location.hash).toBe('#/settings'));
    goBack('#/today');
    await vi.waitFor(() => expect(window.location.hash).toBe('#/today'));
    unfollow();
    pushHash('#/records');
    expect(told).toEqual([false, true, false, true, false]);
  });

  it('tells its follower when a setup step shows its Back', () => {
    openOn('#/setup/kind', '#/setup/race');
    const told: boolean[] = [];
    const unfollow = undoAfter(followSwipeBack((allowed) => told.push(allowed)));
    const hide = undoAfter(showSetupBack('race', '#/setup/kind', { only: true }));
    hide();
    unfollow();
    expect(told).toEqual([false, true, false]);
  });

  it('is off once setup is left for a tab', async () => {
    openOn('#/today', '#/settings', '#/setup/kind', '#/setup/race');
    const hide = undoAfter(showSetupBack('race', '#/setup/kind', { only: true }));
    const told: boolean[] = [];
    const unfollow = undoAfter(followSwipeBack((allowed) => told.push(allowed)));
    leaveSetup('#/today');
    hide();
    await vi.waitFor(() => expect(history.state.index).toBe(2));
    unfollow();
    expect(told).toEqual([true, false]);
  });
});
