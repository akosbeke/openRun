import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const platform = vi.hoisted(() => ({ name: 'ios' }));
vi.mock('@capacitor/core', () => ({ Capacitor: { getPlatform: () => platform.name } }));

import { act, renderHook } from '@testing-library/react';
import { useHashRoute } from '../useHashRoute';
import { followPlace, goBack, leaveSetup, openPlace, pushHash, showSetupBack } from './navigation';
import { showSheet } from './sheets';
import { sendSwipeBack } from './swipeBack';

const postMessage = vi.fn();
let stop: () => void = () => undefined;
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

beforeEach(() => {
  platform.name = 'ios';
  postMessage.mockReset();
  window.webkit = { messageHandlers: { swipeBack: { postMessage } } };
  history.replaceState(null, '', '#/today');
  openPlace();
  stop = followPlace(() => undefined);
});
afterEach(() => {
  for (const undo of undos.reverse()) undo();
  undos = [];
  vi.restoreAllMocks();
  stop();
  delete window.webkit;
});

const sent = () => postMessage.mock.calls.map(([allowed]) => allowed as boolean);

it('tells the iOS app at once and on every page change and sheet', async () => {
  const unsend = undoAfter(sendSwipeBack());
  pushHash('#/settings');
  const hide = undoAfter(showSheet());
  hide();
  goBack('#/today');
  await vi.waitFor(() => expect(window.location.hash).toBe('#/today'));
  unsend();
  pushHash('#/records');
  expect(sent()).toEqual([false, true, false, true, false]);
});

it.each(['web', 'android'])('sends nothing on %s', (name) => {
  platform.name = name;
  undoAfter(sendSwipeBack());
  pushHash('#/settings');
  expect(postMessage).not.toHaveBeenCalled();
});

it('logs and sends nothing when the iOS app has no handler', () => {
  delete window.webkit;
  const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  undoAfter(sendSwipeBack());
  expect(error).toHaveBeenCalledWith('The iOS app has no swipeBack handler');
});

it('starts with the app’s routes', () => {
  stop();
  history.replaceState(null, '', '#/settings');
  const { unmount } = renderHook(() => useHashRoute());
  stop = unmount;
  act(() => pushHash('#/settings/data'));
  expect(sent()).toEqual([false, true]);
});

it('is off on Today after setup is finished', async () => {
  pushHash('#/settings');
  pushHash('#/setup/kind');
  undoAfter(sendSwipeBack());
  undoAfter(showSetupBack('kind', '#/settings'));
  leaveSetup('#/today');
  await vi.waitFor(() => expect(history.state).toEqual({ index: 2, from: '#/settings' }));
  expect(sent()).toEqual([false, true, false]);
});
