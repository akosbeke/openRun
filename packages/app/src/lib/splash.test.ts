import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { MockInstance } from 'vitest';
import type { SplashView } from './splash';

type Splash = typeof import('./splash');

function fakeView(state: ReturnType<SplashView['state']> = 'still') {
  const calls: string[] = [];
  const resolvers: Record<string, () => void> = {};
  const settle = (name: string) => resolvers[name]?.();
  const wait = (name: string) => {
    calls.push(name);
    return new Promise<void>((resolve) => (resolvers[name] = resolve));
  };
  const view: SplashView = {
    state: () => state,
    lapEnd: () => wait('lapEnd'),
    finalLap: () => wait('finalLap'),
    fade: () => wait('fade'),
    remove: () => void calls.push('remove'),
  };
  return { view, calls, settle };
}

const instantView = (state: ReturnType<SplashView['state']> = 'still') => {
  const f = fakeView(state);
  f.view.lapEnd = async () => void f.calls.push('lapEnd');
  f.view.finalLap = async () => void f.calls.push('finalLap');
  f.view.fade = async () => void f.calls.push('fade');
  return f;
};

const splashEl = () => {
  const el = document.getElementById('splash');
  if (!el) throw new Error('no splash');
  return el;
};
const flush = () => new Promise((r) => setTimeout(r, 0));
const target = () => undefined;
const setHidden = (hidden: boolean) =>
  Object.defineProperty(document, 'hidden', { value: hidden, configurable: true });
const hidePage = () => {
  setHidden(true);
  document.dispatchEvent(new Event('visibilitychange'));
};
const pressKey = (init: KeyboardEventInit) => {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  document.body.dispatchEvent(event);
  return event;
};
const reduceMotion = (on: boolean) =>
  vi
    .spyOn(window, 'matchMedia')
    .mockImplementation((query) => ({ matches: on && query.includes('reduce') }) as MediaQueryList);

let ready: ReturnType<typeof vi.fn<() => void>>;
let error: MockInstance<typeof console.error>;

// Returns what makes the launch screen go
function coverWithLaunchScreen() {
  let go!: () => void;
  const shown = new Promise<void>((resolve) => (go = resolve));
  window.plansaysSplash = { fail: vi.fn(), ready, shown };
  return go;
}

async function load(withSplash = true): Promise<Splash> {
  document.body.innerHTML = withSplash ? '<div id="splash"></div>' : '';
  vi.resetModules();
  return import('./splash');
}

beforeEach(() => {
  setHidden(false);
  reduceMotion(false);
  ready = vi.fn<() => void>();
  window.plansaysSplash = { fail: vi.fn(), ready };
  error = vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  const logged = error.mock.calls;
  vi.restoreAllMocks();
  expect(logged).toEqual([]);
});

// A test that expects a log takes it, as any other fails the test
function takeLog() {
  const logged = error.mock.calls.flat();
  error.mockClear();
  return logged;
}

it('removes a hidden splash without an animation', async () => {
  const { endSplash } = await load();
  const { view, calls } = instantView('hidden');
  await endSplash(view, target);
  expect(calls).toEqual(['remove']);
});

it('plays the final lap at once when the logo is still', async () => {
  const { endSplash } = await load();
  const { view, calls } = instantView('still');
  await endSplash(view, target);
  expect(calls).toEqual(['lapEnd', 'finalLap', 'remove']);
});

it('lets the running lap end before the final lap', async () => {
  const { endSplash } = await load();
  const { view, calls, settle } = fakeView('laps');
  const done = endSplash(view, target);
  await flush();
  expect(calls).toEqual(['lapEnd']);
  settle('lapEnd');
  await flush();
  expect(calls).toEqual(['lapEnd', 'finalLap']);
  settle('finalLap');
  await done;
  expect(calls).toEqual(['lapEnd', 'finalLap', 'remove']);
});

it.each([
  ['final lap', false, ['lapEnd', 'finalLap', 'remove']],
  ['fade', true, ['fade', 'remove']],
])('waits for the launch screen to go before the %s', async (_, reduced, played) => {
  reduceMotion(reduced);
  const go = coverWithLaunchScreen();
  const { endSplash } = await load();
  const { view, calls } = instantView('still');
  const done = endSplash(view, target);
  await flush();
  expect(calls).toEqual([]);
  go();
  await done;
  expect(calls).toEqual(played);
});

it('plays on when it cannot hear about the launch screen', async () => {
  const shown = Promise.reject(new TypeError('no reply'));
  window.plansaysSplash = { fail: vi.fn(), ready, shown };
  const { endSplash } = await load();
  const { view, calls } = instantView('still');
  await endSplash(view, target);
  expect(calls).toEqual(['lapEnd', 'finalLap', 'remove']);
  expect(takeLog()).toEqual(['Could not play the loading screen: TypeError']);
});

it.each([
  ['a click', () => splashEl().click()],
  ['a key', () => void pressKey({ key: 'Tab' })],
  ['hiding the page', hidePage],
])('ends at once on %s while the launch screen is still up', async (_, skip) => {
  const go = coverWithLaunchScreen();
  const { endSplash } = await load();
  const { view, calls } = instantView('still');
  const done = endSplash(view, target);
  await flush();
  skip();
  await done;
  expect(calls).toEqual(['remove']);
  go();
  await flush();
  expect(calls).toEqual(['remove']);
});

it('fades with Reduce Motion', async () => {
  reduceMotion(true);
  const { endSplash } = await load();
  const { view, calls } = instantView('laps');
  await endSplash(view, target);
  expect(calls).toEqual(['fade', 'remove']);
});

it('removes a hidden splash at once with Reduce Motion too', async () => {
  reduceMotion(true);
  const { endSplash } = await load();
  const { view, calls } = instantView('hidden');
  await endSplash(view, target);
  expect(calls).toEqual(['remove']);
});

it('ends at once on a click while the running lap ends', async () => {
  const { endSplash } = await load();
  const { view, calls } = fakeView('laps');
  const done = endSplash(view, target);
  await flush();
  splashEl().click();
  await done;
  expect(calls).toEqual(['lapEnd', 'remove']);
});

it('ends at once on a click during the final lap', async () => {
  const { endSplash } = await load();
  const { view, calls, settle } = fakeView('still');
  const done = endSplash(view, target);
  await flush();
  settle('lapEnd');
  await flush();
  splashEl().click();
  await done;
  expect(calls).toEqual(['lapEnd', 'finalLap', 'remove']);
});

it('ends at once on a key, which does nothing else', async () => {
  const { endSplash } = await load();
  const { view, calls } = fakeView('laps');
  const done = endSplash(view, target);
  await flush();
  // A page that keeps its keys to itself
  const stop = (e: Event) => e.stopPropagation();
  document.body.addEventListener('keydown', stop);
  const event = pressKey({ key: 'Tab' });
  document.body.removeEventListener('keydown', stop);
  await done;
  expect(event.defaultPrevented).toBe(true);
  expect(calls).toEqual(['lapEnd', 'remove']);
});

it.each(['metaKey', 'ctrlKey', 'altKey'])(
  'leaves a key pressed with %s alone',
  async (modifier) => {
    const { endSplash } = await load();
    const { view, calls, settle } = fakeView('laps');
    const done = endSplash(view, target);
    await flush();
    expect(pressKey({ key: 'r', [modifier]: true }).defaultPrevented).toBe(false);
    await flush();
    expect(calls).toEqual(['lapEnd']);
    settle('lapEnd');
    await flush();
    settle('finalLap');
    await done;
  },
);

it('ignores a click from before the app was ready', async () => {
  const { endSplash } = await load();
  splashEl().click();
  const { view, calls } = instantView('still');
  await endSplash(view, target);
  expect(calls).toEqual(['lapEnd', 'finalLap', 'remove']);
});

it('stops listening once it is over', async () => {
  const { endSplash } = await load();
  const splash = splashEl();
  const addClick = vi.spyOn(splash, 'addEventListener');
  const removeClick = vi.spyOn(splash, 'removeEventListener');
  const addToDocument = vi.spyOn(document, 'addEventListener');
  const removeFromDocument = vi.spyOn(document, 'removeEventListener');
  await endSplash(instantView().view, target);
  const added = (spy: typeof addClick, type: string) =>
    spy.mock.calls.find(([name]) => name === type)?.[1];
  expect(added(addClick, 'click')).toBeDefined();
  expect(removeClick).toHaveBeenCalledWith('click', added(addClick, 'click'));
  const onVisibility = added(addToDocument, 'visibilitychange');
  expect(onVisibility).toBeDefined();
  expect(removeFromDocument).toHaveBeenCalledWith('visibilitychange', onVisibility);
  const onKey = added(addToDocument, 'keydown');
  expect(onKey).toBeDefined();
  expect(removeFromDocument).toHaveBeenCalledWith('keydown', onKey, { capture: true });
  expect(pressKey({ key: 'Tab' }).defaultPrevented).toBe(false);
});

it('ends at once when the page is hidden before the animation', async () => {
  setHidden(true);
  const { endSplash } = await load();
  const { view, calls } = instantView('still');
  await endSplash(view, target);
  expect(calls).toEqual(['remove']);
});

it('ends at once when the page is hidden during the animation', async () => {
  const { endSplash } = await load();
  const { view, calls } = fakeView('still');
  const done = endSplash(view, target);
  await flush();
  hidePage();
  await done;
  expect(calls).toEqual(['lapEnd', 'remove']);
});

it('keeps playing when the page becomes visible again', async () => {
  const { endSplash } = await load();
  const { view, calls, settle } = fakeView('still');
  const done = endSplash(view, target);
  await flush();
  document.dispatchEvent(new Event('visibilitychange'));
  settle('lapEnd');
  await flush();
  expect(calls).toEqual(['lapEnd', 'finalLap']);
  settle('finalLap');
  await done;
});

it('removes the splash when the animation throws', async () => {
  const { endSplash } = await load();
  const { view, calls } = instantView('still');
  view.finalLap = () => Promise.reject(new TypeError('boom'));
  await endSplash(view, target);
  expect(calls).toEqual(['lapEnd', 'remove']);
  expect(takeLog()).toEqual(['Could not play the loading screen: TypeError']);
});

it.each([
  ['running lap', 'lapEnd', ['lapEnd', 'remove']],
  ['final lap', 'finalLap', ['lapEnd', 'finalLap', 'remove']],
] as const)('ends a %s that never finishes after 4 s', async (_, stuck, played) => {
  vi.useFakeTimers();
  const { endSplash, useSplashOver } = await load();
  const { view, calls } = instantView('laps');
  view[stuck] = () => {
    calls.push(stuck);
    return new Promise(() => {});
  };
  const done = endSplash(view, target);
  await vi.advanceTimersByTimeAsync(3999);
  expect(calls).toEqual(played.slice(0, -1));
  await vi.advanceTimersByTimeAsync(1);
  expect(calls).toEqual(played);
  await done;
  expect(takeLog()).toEqual(['Could not play the loading screen: TimeoutError']);
  expect(renderHook(() => useSplashOver()).result.current).toBe(true);
  expect(vi.getTimerCount()).toBe(0);
});

it('gives the ending its 4 s only once the launch screen is gone', async () => {
  vi.useFakeTimers();
  const go = coverWithLaunchScreen();
  const { endSplash } = await load();
  const { view, calls, settle } = fakeView('still');
  const done = endSplash(view, target);
  await vi.advanceTimersByTimeAsync(10_000);
  expect(calls).toEqual([]);
  go();
  await vi.advanceTimersByTimeAsync(3999);
  expect(calls).toEqual(['lapEnd']);
  settle('lapEnd');
  await vi.advanceTimersByTimeAsync(0);
  settle('finalLap');
  await done;
  expect(calls).toEqual(['lapEnd', 'finalLap', 'remove']);
});

it.each([
  ['a normal end', (settle: (name: string) => void) => settle('finalLap')],
  ['a skip', () => splashEl().click()],
])('leaves no timer and logs nothing after %s', async (_, end) => {
  vi.useFakeTimers();
  const { endSplash } = await load();
  const { view, settle } = fakeView('still');
  const done = endSplash(view, target);
  await vi.advanceTimersByTimeAsync(0);
  settle('lapEnd');
  await vi.advanceTimersByTimeAsync(0);
  expect(vi.getTimerCount()).toBe(1);
  end(settle);
  await done;
  expect(vi.getTimerCount()).toBe(0);
  await vi.advanceTimersByTimeAsync(10_000);
});

it('tells the page it is ready, once, on two calls', async () => {
  const { endSplash } = await load();
  const { view, calls } = instantView('still');
  await Promise.all([endSplash(view, target), endSplash(view, target)]);
  expect(ready).toHaveBeenCalledTimes(1);
  expect(calls).toEqual(['lapEnd', 'finalLap', 'remove']);
});

it('tells the page it is ready when there is no splash', async () => {
  const { endSplash } = await load(false);
  await endSplash(undefined, target);
  expect(ready).toHaveBeenCalledTimes(1);
});

it('reports it is over only after it is removed', async () => {
  const { endSplash, useSplashOver } = await load();
  const { result } = renderHook(() => useSplashOver());
  const { view, settle } = fakeView('still');
  expect(result.current).toBe(false);
  let done!: Promise<void>;
  act(() => void (done = endSplash(view, target)));
  await flush();
  expect(result.current).toBe(false);
  settle('lapEnd');
  await flush();
  expect(result.current).toBe(false);
  await act(async () => {
    settle('finalLap');
    await done;
  });
  expect(result.current).toBe(true);
});

it('is over from the start without a splash', async () => {
  const { useSplashOver } = await load(false);
  const { result } = renderHook(() => useSplashOver());
  expect(result.current).toBe(true);
});

it.each(['resolves', 'rejects'])(
  'neither plays on nor logs when remove %s the running lap',
  async (how) => {
    const { endSplash } = await load();
    const { view, calls } = instantView('laps');
    let settleLap!: () => void;
    view.lapEnd = () =>
      new Promise<void>((resolve, reject) => {
        settleLap = how === 'resolves' ? resolve : () => reject(new Error('cancelled'));
      });
    view.remove = () => {
      calls.push('remove');
      settleLap();
    };
    const done = endSplash(view, target);
    await flush();
    splashEl().click();
    await done;
    await flush();
    expect(calls).toEqual(['remove']);
  },
);

it('still reports the page over when reading the view throws', async () => {
  const { endSplash, useSplashOver } = await load();
  const { view, calls } = instantView('still');
  view.state = () => {
    throw new TypeError('boom');
  };
  await endSplash(view, target);
  expect(calls).toEqual(['remove']);
  expect(takeLog()).toEqual(['Could not play the loading screen: TypeError']);
  expect(renderHook(() => useSplashOver()).result.current).toBe(true);
});

it('still reports the page over when remove throws', async () => {
  const { endSplash, useSplashOver } = await load();
  const { view } = instantView('hidden');
  view.remove = () => {
    throw new TypeError('boom');
  };
  await endSplash(view, target).catch(() => {});
  expect(renderHook(() => useSplashOver()).result.current).toBe(true);
});
