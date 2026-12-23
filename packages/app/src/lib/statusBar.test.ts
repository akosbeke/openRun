import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const setStatusBar = vi.hoisted(() => vi.fn());
const native = vi.hoisted(() => ({ on: true }));
vi.mock('@plansays/capacitor-watch', () => ({ AppSettings: { setStatusBar } }));
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => native.on } }));

import { watchStatusBar } from './statusBar';

const BAR = 60;
let stop: () => void = () => undefined;

beforeEach(() => {
  native.on = true;
  setStatusBar.mockReset();
  setStatusBar.mockResolvedValue(undefined);
  document.documentElement.style.setProperty('--safe-top', `${BAR}px`);
});
afterEach(() => {
  stop();
  document.body.replaceChildren();
});

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));

const shown = () => setStatusBar.mock.calls.at(-1)?.[0]?.style;

function addHero({ filled = true } = {}) {
  const hero = document.createElement('div');
  hero.className = filled ? 'effort-hero on-fill' : 'effort-hero';
  const place = vi
    .spyOn(hero, 'getBoundingClientRect')
    .mockReturnValue(new DOMRect(0, 0, 393, 400));
  document.body.append(hero);
  const scrollTo = async (bottom: number) => {
    place.mockReturnValue(new DOMRect(0, bottom - 400, 393, 400));
    window.dispatchEvent(new Event('scroll'));
    await nextFrame();
  };
  return { hero, place, scrollTo };
}

it('is dark while a coloured hero is under it, and follows the theme again after', async () => {
  stop = watchStatusBar();
  expect(shown()).toBe('default');
  const { hero } = addHero();
  await vi.waitFor(() => expect(shown()).toBe('dark'));
  hero.remove();
  await vi.waitFor(() => expect(shown()).toBe('default'));
});

it('follows the theme over a neutral hero', async () => {
  const { hero } = addHero({ filled: false });
  stop = watchStatusBar();
  expect(shown()).toBe('default');
  // A skip taken back colours the hero that is there
  hero.className = 'effort-hero on-fill';
  await vi.waitFor(() => expect(shown()).toBe('dark'));
});

it('changes when the hero passes the middle of the bar', async () => {
  const { scrollTo } = addHero();
  stop = watchStatusBar();
  await scrollTo(BAR / 2 + 1);
  expect(shown()).toBe('dark');
  await scrollTo(BAR / 2 - 1);
  expect(shown()).toBe('default');
  await scrollTo(200);
  expect(shown()).toBe('dark');
});

it('is light while a sheet darkens the hero', async () => {
  addHero();
  stop = watchStatusBar();
  const sheet = document.createElement('div');
  sheet.className = 'sheet-backdrop';
  document.body.append(sheet);
  await vi.waitFor(() => expect(shown()).toBe('light'));
  sheet.remove();
  await vi.waitFor(() => expect(shown()).toBe('dark'));
});

it('follows the theme while the loading screen covers the hero', async () => {
  const splash = document.createElement('div');
  splash.id = 'splash';
  splash.dataset.state = 'still';
  document.body.append(splash);
  addHero();
  stop = watchStatusBar();
  expect(shown()).toBe('default');
  splash.remove();
  await vi.waitFor(() => expect(shown()).toBe('dark'));
});

it('does not mind a loading screen that is hidden, until it shows', async () => {
  const splash = document.createElement('div');
  splash.id = 'splash';
  splash.dataset.state = 'hidden';
  document.body.append(splash);
  addHero();
  stop = watchStatusBar();
  expect(shown()).toBe('dark');
  splash.dataset.state = 'laps';
  await vi.waitFor(() => expect(shown()).toBe('default'));
});

it('tells the phone only what changes', async () => {
  const { scrollTo } = addHero();
  stop = watchStatusBar();
  await scrollTo(390);
  await scrollTo(380);
  expect(setStatusBar).toHaveBeenCalledTimes(1);
});

it('logs when the phone refuses', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  setStatusBar.mockRejectedValue(new Error('nope'));
  stop = watchStatusBar();
  await vi.waitFor(() => expect(error).toHaveBeenCalled());
  error.mockRestore();
});

it('tries again at the next change after the phone refused', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  const { scrollTo } = addHero();
  setStatusBar.mockRejectedValueOnce(new Error('nope'));
  stop = watchStatusBar();
  await vi.waitFor(() => expect(error).toHaveBeenCalled());
  await scrollTo(390);
  expect(setStatusBar.mock.calls).toEqual([[{ style: 'dark' }], [{ style: 'dark' }]]);
  await scrollTo(380);
  expect(setStatusBar).toHaveBeenCalledTimes(2);
  error.mockRestore();
});

it('keeps a newer style when an older one is refused late', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  let refuse: (e: Error) => void = () => undefined;
  setStatusBar.mockReturnValueOnce(new Promise((_, reject) => (refuse = reject)));
  const { scrollTo } = addHero();
  stop = watchStatusBar();
  await scrollTo(0);
  refuse(new Error('nope'));
  await vi.waitFor(() => expect(error).toHaveBeenCalled());
  await scrollTo(-1);
  expect(setStatusBar).toHaveBeenCalledTimes(2);
  error.mockRestore();
});

it('measures once per frame however many scroll events come', async () => {
  const { place } = addHero();
  stop = watchStatusBar();
  const before = place.mock.calls.length;
  for (let i = 0; i < 5; i++) window.dispatchEvent(new Event('scroll'));
  await nextFrame();
  expect(place.mock.calls.length - before).toBe(1);
});

it('does nothing for a scroll left pending when it stops', async () => {
  const { scrollTo, place } = addHero();
  stop = watchStatusBar();
  await scrollTo(0);
  place.mockReturnValue(new DOMRect(0, -200, 393, 400));
  window.dispatchEvent(new Event('scroll'));
  stop();
  await nextFrame();
  expect(shown()).toBe('default');
});

it('does nothing on the web', () => {
  native.on = false;
  addHero();
  stop = watchStatusBar();
  window.dispatchEvent(new Event('scroll'));
  expect(setStatusBar).not.toHaveBeenCalled();
});
