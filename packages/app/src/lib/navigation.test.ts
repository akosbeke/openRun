import { act, fireEvent, renderHook } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
import { useHashRoute } from '../useHashRoute';
import {
  cameFrom,
  isTab,
  navKind,
  placeName,
  pushHash,
  replaceHash,
  scrollAfter,
} from './navigation';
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
  expect(placeName({ name: 'past', id: 'x' })).toBe('Past plan');
  expect(placeName({ name: 'pastWorkout', plan: 'x', id: 'y' })).toBe('Workout');
  expect(placeName({ name: 'setup', step: 'kind' })).toBeUndefined();
});

describe('history entries', () => {
  afterEach(() => vi.restoreAllMocks());

  const openAt = (hash: string) => {
    history.replaceState(null, '', hash);
    return renderHook(() => useHashRoute()).result;
  };

  it('a page opened with nothing before it came from nowhere', () => {
    openAt('#/workout/a');
    expect(cameFrom()).toBeUndefined();
  });

  it('ignores history state it did not write', () => {
    history.replaceState({ index: 'x', from: '#/plan' }, '', '#/workout/a');
    expect(cameFrom()).toBeUndefined();
  });

  it('a push remembers the page it left', () => {
    const result = openAt('#/plan?date=2026-12-11');
    act(() => pushHash('#/workout/a?date=2026-12-11'));
    expect(result.current).toMatchObject({ route: WORKOUT, nav: 'push' });
    expect(cameFrom()).toEqual(PLAN);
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
    expect(cameFrom()).toEqual(PLAN);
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
