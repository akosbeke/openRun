import { act, renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { SplashView } from './splash';

type Splash = typeof import('./splash');

function fakeView(state: ReturnType<SplashView['state']> = 'still') {
  const calls: string[] = [];
  const resolvers: Record<string, () => void> = {};
  const gates = (name: string) => resolvers[name]?.();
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
  return { view, calls, gates };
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
const reduceMotion = (on: boolean) =>
  vi
    .spyOn(window, 'matchMedia')
    .mockImplementation((query) => ({ matches: on && query.includes('reduce') }) as MediaQueryList);

let ready: ReturnType<typeof vi.fn<() => void>>;

async function load(withSplash = true): Promise<Splash> {
  document.body.innerHTML = withSplash ? '<div id="splash"></div>' : '';
  vi.resetModules();
  return import('./splash');
}

beforeEach(() => {
  setHidden(false);
  reduceMotion(false);
  ready = vi.fn<() => void>();
  window.openrunSplash = { fail: vi.fn(), ready };
});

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
  const { view, calls, gates } = fakeView('laps');
  const done = endSplash(view, target);
  await flush();
  expect(calls).toEqual(['lapEnd']);
  gates('lapEnd');
  await flush();
  expect(calls).toEqual(['lapEnd', 'finalLap']);
  gates('finalLap');
  await done;
  expect(calls).toEqual(['lapEnd', 'finalLap', 'remove']);
});

it.each([
  ['final lap', false, ['lapEnd', 'finalLap', 'remove']],
  ['fade', true, ['fade', 'remove']],
])('waits for the launch screen to go before the %s', async (_, reduced, played) => {
  reduceMotion(reduced);
  let go!: () => void;
  const shown = new Promise<void>((resolve) => (go = resolve));
  window.openrunSplash = { fail: vi.fn(), ready, shown };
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
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  const shown = Promise.reject(new TypeError('no reply'));
  window.openrunSplash = { fail: vi.fn(), ready, shown };
  const { endSplash } = await load();
  const { view, calls } = instantView('still');
  await endSplash(view, target);
  expect(calls).toEqual(['lapEnd', 'finalLap', 'remove']);
  expect(error).toHaveBeenCalledWith(expect.stringContaining('TypeError'));
  error.mockRestore();
});

it.each([
  ['a click', () => splashEl().click()],
  ['a key', () => void pressKey({ key: 'Tab' })],
  [
    'hiding the page',
    () => {
      setHidden(true);
      document.dispatchEvent(new Event('visibilitychange'));
    },
  ],
])('ends at once on %s while the launch screen is still up', async (_, skip) => {
  let go!: () => void;
  const shown = new Promise<void>((resolve) => (go = resolve));
  window.openrunSplash = { fail: vi.fn(), ready, shown };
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
  const { view, calls, gates } = fakeView('still');
  const done = endSplash(view, target);
  await flush();
  gates('lapEnd');
  await flush();
  splashEl().click();
  await done;
  expect(calls).toEqual(['lapEnd', 'finalLap', 'remove']);
});

const pressKey = (init: KeyboardEventInit) => {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  document.body.dispatchEvent(event);
  return event;
};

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
    const { view, calls, gates } = fakeView('laps');
    const done = endSplash(view, target);
    await flush();
    expect(pressKey({ key: 'r', [modifier]: true }).defaultPrevented).toBe(false);
    await flush();
    expect(calls).toEqual(['lapEnd']);
    gates('lapEnd');
    await flush();
    gates('finalLap');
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
  setHidden(true);
  document.dispatchEvent(new Event('visibilitychange'));
  await done;
  expect(calls).toEqual(['lapEnd', 'remove']);
});

it('keeps playing when the page becomes visible again', async () => {
  const { endSplash } = await load();
  const { view, calls, gates } = fakeView('still');
  const done = endSplash(view, target);
  await flush();
  document.dispatchEvent(new Event('visibilitychange'));
  gates('lapEnd');
  await flush();
  expect(calls).toEqual(['lapEnd', 'finalLap']);
  gates('finalLap');
  await done;
});

it('removes the splash when the animation throws', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  const { endSplash } = await load();
  const { view, calls } = instantView('still');
  view.finalLap = () => Promise.reject(new TypeError('boom'));
  await endSplash(view, target);
  expect(calls).toEqual(['lapEnd', 'remove']);
  expect(error).toHaveBeenCalledWith(expect.stringContaining('TypeError'));
  error.mockRestore();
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
  const { view, gates } = fakeView('still');
  expect(result.current).toBe(false);
  let done!: Promise<void>;
  act(() => void (done = endSplash(view, target)));
  await flush();
  expect(result.current).toBe(false);
  gates('lapEnd');
  await flush();
  expect(result.current).toBe(false);
  await act(async () => {
    gates('finalLap');
    await done;
  });
  expect(result.current).toBe(true);
});

it('is over from the start without a splash', async () => {
  const { useSplashOver } = await load(false);
  const { result } = renderHook(() => useSplashOver());
  expect(result.current).toBe(true);
});

async function skippedWhileLapEnds(settle: 'resolve' | 'reject') {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  const { endSplash } = await load();
  const { view, calls } = instantView('laps');
  const finalLap = vi.spyOn(view, 'finalLap');
  let settleLap!: () => void;
  view.lapEnd = () =>
    new Promise<void>((resolve, reject) => {
      settleLap = settle === 'resolve' ? resolve : () => reject(new Error('cancelled'));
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
  return { calls, finalLap, error };
}

it('does not start the final lap when remove ends the running lap', async () => {
  const { calls, finalLap, error } = await skippedWhileLapEnds('resolve');
  expect(calls).toEqual(['remove']);
  expect(finalLap).not.toHaveBeenCalled();
  expect(error).not.toHaveBeenCalled();
});

it('does not log the rejection that remove causes in the running lap', async () => {
  const { finalLap, error } = await skippedWhileLapEnds('reject');
  expect(finalLap).not.toHaveBeenCalled();
  expect(error).not.toHaveBeenCalled();
});

it('still reports the page over when reading the view throws', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  const { endSplash, useSplashOver } = await load();
  const { view, calls } = instantView('still');
  view.state = () => {
    throw new TypeError('boom');
  };
  await endSplash(view, target);
  expect(calls).toEqual(['remove']);
  expect(error).toHaveBeenCalledWith(expect.stringContaining('TypeError'));
  expect(renderHook(() => useSplashOver()).result.current).toBe(true);
});

it('still reports the page over when remove throws', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  const { endSplash, useSplashOver } = await load();
  const { view } = instantView('hidden');
  view.remove = () => {
    throw new TypeError('boom');
  };
  await endSplash(view, target).catch(() => {});
  expect(renderHook(() => useSplashOver()).result.current).toBe(true);
  error.mockRestore();
});
