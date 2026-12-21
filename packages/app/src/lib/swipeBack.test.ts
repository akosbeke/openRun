import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const platform = vi.hoisted(() => ({ name: 'ios' }));
vi.mock('@capacitor/core', () => ({ Capacitor: { getPlatform: () => platform.name } }));

import { act, renderHook } from '@testing-library/react';
import { useHashRoute } from '../useHashRoute';
import { followPlace, goBack, openPlace, pushHash } from './navigation';
import { showSheet } from './sheets';
import { sendSwipeBack } from './swipeBack';

const postMessage = vi.fn();
let stop: () => void = () => undefined;

beforeEach(() => {
  platform.name = 'ios';
  postMessage.mockReset();
  window.webkit = { messageHandlers: { swipeBack: { postMessage } } };
  history.replaceState(null, '', '#/today');
  openPlace();
  stop = followPlace(() => undefined);
});
afterEach(() => {
  stop();
  delete window.webkit;
});

const sent = () => postMessage.mock.calls.map(([allowed]) => allowed as boolean);

it('tells the iOS app at once and on every page change and sheet', async () => {
  const unsend = sendSwipeBack();
  pushHash('#/settings');
  const hide = showSheet();
  hide();
  goBack('#/today');
  await vi.waitFor(() => expect(window.location.hash).toBe('#/today'));
  unsend();
  pushHash('#/records');
  expect(sent()).toEqual([false, true, false, true, false]);
});

it.each(['web', 'android'])('sends nothing on %s', (name) => {
  platform.name = name;
  const unsend = sendSwipeBack();
  pushHash('#/settings');
  unsend();
  expect(postMessage).not.toHaveBeenCalled();
});

it('logs and sends nothing when the iOS app has no handler', () => {
  delete window.webkit;
  const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  sendSwipeBack()();
  expect(error).toHaveBeenCalledWith('The iOS app has no swipeBack handler');
  error.mockRestore();
});

it('starts with the app’s routes', () => {
  stop();
  history.replaceState(null, '', '#/settings');
  const { unmount } = renderHook(() => useHashRoute());
  stop = unmount;
  act(() => pushHash('#/settings/data'));
  expect(sent()).toEqual([false, true]);
});
