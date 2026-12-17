import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useHashRoute } from '../useHashRoute';
import { followPlace, goBack, openPlace, pushHash, replaceHash } from './navigation';
import { changePage } from './pageTransition';

const root = document.documentElement;

type Transition = { nav: string | undefined; update: () => void; skip: ReturnType<typeof vi.fn> };
let started: Transition[] = [];

// The browser calls update a moment after the start, once it has its picture of the old page
const last = () => {
  const transition = started.at(-1);
  if (!transition) throw new Error('No transition started');
  return transition;
};
const update = ({ update }: Transition = last()) => act(() => update());

beforeEach(() => {
  started = [];
  Object.defineProperty(document, 'startViewTransition', {
    configurable: true,
    value: (callback: () => void) => {
      let refuse: (reason: Error) => void = () => undefined;
      const ready = new Promise<void>((_, reject) => (refuse = reject));
      const skip = vi.fn(() => refuse(new Error('Transition was skipped')));
      started.push({ nav: root.dataset.nav, update: callback, skip });
      return { ready, skipTransition: skip };
    },
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  Reflect.deleteProperty(document, 'startViewTransition');
  document.body.replaceChildren();
});

const openAt = (hash: string) => {
  history.replaceState(null, '', hash);
  const { result } = renderHook(() => useHashRoute());
  return () => result.current.route;
};

it('a tab change and an opened page run as a transition of their kind', () => {
  const route = openAt('#/today');
  act(() => replaceHash('#/plan'));
  expect(last().nav).toBe('tab');
  expect(route().name).toBe('today');
  update();
  expect(route().name).toBe('plan');

  act(() => pushHash('#/workout/a'));
  expect(last().nav).toBe('push');
  update();
  expect(route().name).toBe('workout');
  expect(started).toHaveLength(2);
});

it('a press ends the fade between tabs, but not the slide of an opened page', () => {
  openAt('#/today');
  act(() => replaceHash('#/plan'));
  update();
  window.dispatchEvent(new Event('pointerdown'));
  expect(last().skip).toHaveBeenCalled();

  act(() => pushHash('#/workout/a'));
  update();
  window.dispatchEvent(new Event('pointerdown'));
  expect(last().skip).not.toHaveBeenCalled();
});

it('a link the browser follows is an opened page', () => {
  openAt('#/plan');
  act(() => {
    history.pushState(null, '', '#/workout/a');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  expect(last().nav).toBe('push');
});

it("the app's own Back is animated", () => {
  const route = openAt('#/plan');
  act(() => pushHash('#/workout/a'));
  update();
  act(() => goBack('#/today'));
  expect(last().nav).toBe('pop');
  update();
  expect(route().name).toBe('plan');
});

it("the app's own Back is animated with nothing before the page", () => {
  const route = openAt('#/workout/a');
  act(() => goBack('#/today'));
  expect(started).toHaveLength(1);
  update();
  expect(route().name).toBe('today');
});

it('Back and Forward by the system change the page at once', () => {
  const route = openAt('#/plan');
  act(() => pushHash('#/workout/a'));
  update();
  act(() => history.back());
  expect(route().name).toBe('plan');
  act(() => history.forward());
  expect(route().name).toBe('workout');
  expect(started).toHaveLength(1);
});

it.each([
  ['another date', '#/today?date=2026-12-11', '#/today?date=2026-12-12'],
  ['a moved session', '#/workout/a', '#/workout/b'],
  ['a deleted run', '#/run/a', '#/activity'],
])('%s is shown at once', (_case, from, to) => {
  openAt(from);
  act(() => replaceHash(to));
  expect(started).toHaveLength(0);
});

it('setup is left at once, as its answers are gone by then', () => {
  const route = openAt('#/setup/preview');
  act(() => pushHash('#/today'));
  expect(started).toHaveLength(0);
  expect(route().name).toBe('today');
});

it('changes the page at once without view transitions', () => {
  Reflect.deleteProperty(document, 'startViewTransition');
  const route = openAt('#/plan');
  act(() => pushHash('#/workout/a'));
  expect(route().name).toBe('workout');
});

it('changes the page at once under an open sheet', () => {
  const sheet = document.createElement('div');
  sheet.className = 'sheet-backdrop';
  document.body.append(sheet);
  const route = openAt('#/plan');
  act(() => pushHash('#/workout/a'));
  expect(started).toHaveLength(0);
  expect(route().name).toBe('workout');
});

it('changes the page at once under the loading screen', () => {
  const splash = document.createElement('div');
  splash.id = 'splash';
  document.body.append(splash);
  const route = openAt('#/today');
  act(() => pushHash('#/workout/a'));
  expect(started).toHaveLength(0);
  expect(route().name).toBe('workout');
  splash.remove();
  act(() => pushHash('#/settings'));
  expect(started).toHaveLength(1);
});

it('a change before the last one is on screen wins at once', () => {
  const route = openAt('#/today');
  act(() => replaceHash('#/plan'));
  const first = last();
  act(() => replaceHash('#/activity'));
  expect(first.skip).toHaveBeenCalled();
  expect(route().name).toBe('activity');
  update(first);
  expect(route().name).toBe('activity');
  expect(started).toHaveLength(1);
});

it('a change before the last one is on screen leaves the page that still is', () => {
  history.replaceState(null, '', '#/today');
  let place = openPlace();
  const stop = followPlace((next) => {
    place = next;
    changePage(next, () => undefined);
  });
  replaceHash('#/plan');
  expect(started).toHaveLength(1);
  replaceHash('#/activity');
  expect(place).toMatchObject({ hash: '#/activity', left: '#/today' });
  stop();
});

it('Back pressed twice on the page it leaves goes back once', () => {
  const route = openAt('#/plan');
  act(() => pushHash('#/settings'));
  update();
  act(() => pushHash('#/zones'));
  update();
  act(() => goBack('#/settings'));
  act(() => goBack('#/settings'));
  update();
  expect(route().name).toBe('settings');
});

it('keeps the scroll of a page that was never on screen out of the memory', () => {
  const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  const scrollY = vi.spyOn(window, 'scrollY', 'get').mockReturnValue(640);
  openAt('#/plan');
  act(() => pushHash('#/settings'));
  // Still at 640 on Plan
  act(() => pushHash('#/zones'));
  scrollY.mockReturnValue(0);
  act(() => history.back());
  expect(scrollTo).toHaveBeenLastCalledWith(0, 0);
  act(() => history.back());
  expect(scrollTo).toHaveBeenLastCalledWith(0, 640);
});

describe('the panel of a session', () => {
  const showPanel = (session: string, bottom = 300) => {
    const panel = document.createElement('a');
    panel.dataset.session = session;
    vi.spyOn(panel, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 300, bottom));
    document.body.replaceChildren(panel);
  };
  const grows = () => root.dataset.morph !== undefined;

  it("grows into that session's page, and shrinks on the way back", () => {
    openAt('#/today');
    showPanel('a');
    act(() => pushHash('#/workout/a'));
    expect(grows()).toBe(true);
    update();
    expect(grows()).toBe(true);
    act(() => goBack('#/today'));
    update();
    expect(grows()).toBe(true);
  });

  it.each([
    ['another session', '#/workout/b'],
    ['another page', '#/settings'],
  ])('moves with its page when %s opens', (_case, hash) => {
    openAt('#/today');
    showPanel('a');
    act(() => pushHash(hash));
    expect(grows()).toBe(false);
  });

  it('moves with its page when it is scrolled out of view', () => {
    openAt('#/workout/a');
    showPanel('a', -20);
    act(() => goBack('#/today'));
    expect(grows()).toBe(false);
  });

  it('does not shrink into the panel of another session', () => {
    openAt('#/workout/a');
    showPanel('a');
    act(() => goBack('#/today'));
    showPanel('b');
    update();
    expect(grows()).toBe(false);
  });
});
