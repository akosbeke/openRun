import { StrictMode } from 'react';
import type { ReactNode } from 'react';
import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { dayTarget } from '../lib/splashView';
import { ErrorBoundary } from './ErrorBoundary';
import { SplashEnd } from './SplashEnd';

const endSplash = vi.hoisted(() => vi.fn());
vi.mock('../lib/splash', () => ({ endSplash }));
const view = vi.hoisted(() => ({}));
vi.mock('../lib/splashView', () => ({ splashView: () => view, dayTarget: () => undefined }));

let frames: Map<number, FrameRequestCallback>;
const nextFrame = () => {
  const due = [...frames.values()];
  frames.clear();
  due.forEach((callback) => callback(0));
};
const setHidden = (hidden: boolean) => {
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(hidden);
  document.dispatchEvent(new Event('visibilitychange'));
};

function renderApp(page: ReactNode) {
  const root = document.createElement('div');
  root.id = 'root';
  document.body.append(root);
  const ui = (children: ReactNode) => (
    <StrictMode>
      <ErrorBoundary>{children}</ErrorBoundary>
      <SplashEnd />
    </StrictMode>
  );
  const { rerender, unmount } = render(ui(page), { container: root });
  return { show: (children: ReactNode) => rerender(ui(children)), unmount };
}

beforeEach(() => {
  frames = new Map();
  let id = 0;
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    frames.set(++id, callback);
    return id;
  });
  vi.stubGlobal('cancelAnimationFrame', (frame: number) => frames.delete(frame));
  endSplash.mockResolvedValue(undefined);
});

afterEach(() => {
  vi.resetAllMocks();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

it('ends the loading screen two frames after the first page', () => {
  renderApp(<p>Today</p>);
  nextFrame();
  expect(endSplash).not.toHaveBeenCalled();
  nextFrame();
  expect(endSplash).toHaveBeenCalledExactlyOnceWith(view, dayTarget);
  expect(frames.size).toBe(0);
});

it('waits for a page that draws nothing at first', () => {
  const { show } = renderApp(<main />);
  for (let i = 0; i < 5; i++) nextFrame();
  expect(endSplash).not.toHaveBeenCalled();
  show(<main>Setup</main>);
  nextFrame();
  expect(endSplash).toHaveBeenCalledOnce();
});

it('ends the loading screen on the error page too', () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const Broken = () => {
    throw new Error('render failed');
  };
  renderApp(<Broken />);
  nextFrame();
  nextFrame();
  expect(endSplash).toHaveBeenCalledOnce();
});

it('does not wait for a frame on a hidden page', () => {
  setHidden(true);
  renderApp(<p>Today</p>);
  expect(endSplash).toHaveBeenCalledWith(view, dayTarget);
  expect(frames.size).toBe(0);
});

it('ends at once when the page is hidden while it waits', () => {
  renderApp(<p>Today</p>);
  nextFrame();
  setHidden(false);
  expect(endSplash).not.toHaveBeenCalled();
  setHidden(true);
  expect(endSplash).toHaveBeenCalledOnce();
  expect(frames.size).toBe(0);
  setHidden(true);
  expect(endSplash).toHaveBeenCalledOnce();
});

it('stops waiting once it is gone', () => {
  const { unmount } = renderApp(<p>Today</p>);
  unmount();
  expect(frames.size).toBe(0);
  setHidden(true);
  expect(endSplash).not.toHaveBeenCalled();
});

it('logs only the name of an error from the end', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  endSplash.mockRejectedValue(new TypeError('stored data'));
  renderApp(<p>Today</p>);
  await act(async () => {
    nextFrame();
    nextFrame();
  });
  expect(error.mock.calls).toEqual([['Could not remove the loading screen: TypeError']]);
});
