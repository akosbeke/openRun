import { act, renderHook, waitFor } from '@testing-library/react';
import type { DistanceUnit } from '@plansays/engine';
import { textFor } from '@plansays/text';
import { emptyDocument, newChainState } from '@plansays/training';
import type { TrainingDocument } from '@plansays/training';
import { createElement } from 'react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import { fixturePlans } from '../../test/plans';
import { holdStorage } from '../storage';
import { TextContext } from '../text';
import { ON_KEY, REMOVE_KEY, calendarEvents } from './sync';
import { useCalendarSync } from './useCalendarSync';
import type { UnreadTraining } from './useCalendarSync';

const plugin = vi.hoisted(() => ({
  status: vi.fn(),
  requestAuthorization: vi.fn(),
  replaceAll: vi.fn(),
  remove: vi.fn(),
}));
vi.mock('@plansays/capacitor-watch', () => ({ CalendarSync: plugin }));
const platform = vi.hoisted(() => ({ name: 'ios' }));
vi.mock('@capacitor/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@capacitor/core')>();
  return {
    ...actual,
    Capacitor: {
      ...actual.Capacitor,
      isNativePlatform: () => platform.name !== 'web',
      getPlatform: () => platform.name,
    },
  };
});

const doc: TrainingDocument = {
  ...emptyDocument,
  chain: newChainState(fixturePlans.benchmark, 'c1'),
};
const english = textFor('en');
const rejected = (code: string) => Object.assign(new Error('private details'), { code });
// Holds the next call until the returned function answers it
const holdNext = <T = void>(call: Mock) => {
  let answer: (value: T) => void = () => undefined;
  call.mockReturnValueOnce(new Promise<T>((resolve) => (answer = resolve)));
  return answer;
};
type Access = { authorization: string };
const comeBack = () => act(async () => void document.dispatchEvent(new Event('visibilitychange')));

type Props = { doc: TrainingDocument | UnreadTraining; unit: DistanceUnit };
// With the language it is shown in
function open(initial: Partial<Props> = {}) {
  let text = english;
  let props: Props = { doc, unit: 'km', ...initial };
  const hook = renderHook((p: Props) => useCalendarSync(p.doc, p.unit), {
    initialProps: props,
    wrapper: ({ children }: { children: ReactNode }) =>
      createElement(TextContext.Provider, { value: text }, children),
  });
  return {
    ...hook,
    change: (next: Partial<Props>) =>
      act(async () => hook.rerender((props = { ...props, ...next }))),
    speak: (next: typeof text) =>
      act(async () => {
        text = next;
        hook.rerender(props);
      }),
  };
}
async function openOn(initial?: Partial<Props>) {
  localStorage.setItem(ON_KEY, '1');
  const hook = open(initial);
  await act(async () => undefined);
  return hook;
}

beforeEach(() => {
  platform.name = 'ios';
  localStorage.clear();
  plugin.status.mockResolvedValue({ authorization: 'denied' });
  plugin.requestAuthorization.mockResolvedValue({ authorization: 'authorized' });
  plugin.replaceAll.mockResolvedValue(undefined);
  plugin.remove.mockResolvedValue(undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.resetAllMocks();
  vi.restoreAllMocks();
});

const untouched = () => {
  for (const call of Object.values(plugin)) expect(call).not.toHaveBeenCalled();
};

describe('useCalendarSync', () => {
  it('is off by default and calls nothing', async () => {
    const { result } = open();
    await comeBack();
    expect(result.current).toEqual(
      expect.objectContaining({
        on: false,
        state: 'off',
        removeFailed: undefined,
        notKept: undefined,
      }),
    );
    untouched();
  });

  it.each(['web', 'android'])('does nothing on %s', async (name) => {
    platform.name = name;
    localStorage.setItem(REMOVE_KEY, '1');
    const { result } = await openOn();
    await comeBack();
    await act(() => result.current.turnOn());
    act(() => result.current.turnOff());
    expect(result.current.state).toBe('off');
    untouched();
  });

  it('asks for access when turned on, then sends every session', async () => {
    const { result } = open();
    const allow = holdNext<Access>(plugin.requestAuthorization);
    let turned: Promise<void> | undefined;
    act(() => void (turned = result.current.turnOn()));
    expect(plugin.requestAuthorization).toHaveBeenCalledTimes(1);
    expect(plugin.replaceAll).not.toHaveBeenCalled();
    allow({ authorization: 'authorized' });
    await act(() => turned);
    expect(plugin.replaceAll).toHaveBeenCalledExactlyOnceWith({
      events: calendarEvents(doc, 'km', english),
    });
    expect(result.current.state).toBe('on');
    expect(localStorage.getItem(ON_KEY)).toBe('1');
  });

  it('sends at launch, after a change to the training, unit or language, and on each return', async () => {
    const { result, change, speak } = await openOn();
    const sent = (d: TrainingDocument, unit: DistanceUnit, text: typeof english) =>
      expect(plugin.replaceAll).toHaveBeenLastCalledWith({ events: calendarEvents(d, unit, text) });
    expect(plugin.replaceAll).toHaveBeenCalledTimes(1);
    sent(doc, 'km', english);

    await change({ doc: { ...doc, startTimes: {} } });
    expect(plugin.replaceAll).toHaveBeenCalledTimes(2);
    await change({ unit: 'mi' });
    expect(plugin.replaceAll).toHaveBeenCalledTimes(3);
    sent(doc, 'mi', english);
    const hungarian = textFor('hu');
    await speak(hungarian);
    expect(plugin.replaceAll).toHaveBeenCalledTimes(4);
    sent(doc, 'mi', hungarian);

    // The same list, so an entry the runner changed in the calendar is put back
    await comeBack();
    expect(plugin.replaceAll).toHaveBeenCalledTimes(5);
    sent(doc, 'mi', hungarian);
    expect(result.current.state).toBe('on');
  });

  it('sends nothing when it goes to the background', async () => {
    await openOn();
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    await comeBack();
    expect(plugin.replaceAll).toHaveBeenCalledTimes(1);
  });

  it('sends nothing while there is no training that could be read', async () => {
    const { result, change } = await openOn({ doc: 'plan' });
    await comeBack();
    expect(plugin.replaceAll).not.toHaveBeenCalled();
    expect(plugin.requestAuthorization).not.toHaveBeenCalled();
    expect(result.current).toMatchObject({ on: true, state: 'unreadable', unread: 'plan' });
    await change({ doc: 'records' });
    expect(result.current).toMatchObject({ state: 'unreadable', unread: 'records' });
    await change({ doc });
    expect(result.current.unread).toBeUndefined();
    expect(plugin.replaceAll).toHaveBeenCalledTimes(1);
    expect(result.current.state).toBe('on');
  });

  it('shows refused access with the switch still wanted, and recovers on a return', async () => {
    plugin.requestAuthorization.mockResolvedValue({ authorization: 'denied' });
    plugin.replaceAll.mockRejectedValue(rejected('notAuthorized'));
    const { result } = open();
    await act(() => result.current.turnOn());
    expect(result.current.state).toBe('denied');
    expect(plugin.replaceAll).not.toHaveBeenCalled();
    expect(localStorage.getItem(ON_KEY)).toBe('1');
    await comeBack();
    expect(result.current.state).toBe('denied');

    plugin.replaceAll.mockResolvedValue(undefined);
    await comeBack();
    expect(result.current.state).toBe('on');
  });

  it('says when the iPhone blocks the calendars, when turning on, updating and removing', async () => {
    plugin.requestAuthorization.mockResolvedValue({ authorization: 'restricted' });
    plugin.replaceAll.mockRejectedValue(rejected('restricted'));
    plugin.remove.mockRejectedValue(rejected('restricted'));
    const { result } = open();
    await act(() => result.current.turnOn());
    expect(result.current).toMatchObject({ on: true, state: 'restricted' });
    expect(plugin.replaceAll).not.toHaveBeenCalled();
    await comeBack();
    expect(plugin.replaceAll).toHaveBeenCalledTimes(1);
    expect(result.current.state).toBe('restricted');
    await act(async () => result.current.turnOff());
    expect(result.current).toMatchObject({ state: 'off', removeFailed: 'restricted' });
  });

  it('shows access that was taken away', async () => {
    const { result } = await openOn();
    plugin.replaceAll.mockRejectedValue(rejected('notAuthorized'));
    await comeBack();
    expect(result.current.state).toBe('denied');
  });

  it('shows a failure when iOS could not ask', async () => {
    plugin.requestAuthorization.mockRejectedValue(rejected('failed'));
    const { result } = open();
    await act(() => result.current.turnOn());
    expect(result.current.state).toBe('failed');
    expect(plugin.replaceAll).not.toHaveBeenCalled();
    expect(vi.mocked(console.error).mock.calls).toEqual([
      ['Could not ask for the calendars: failed'],
    ]);
  });

  it('stays off and says so when turning on could not be kept', async () => {
    const { result, change } = open();
    const hold = holdStorage();
    try {
      await act(() => result.current.turnOn());
      const refused = { on: false, state: 'off', notKept: 'on' };
      expect(result.current).toMatchObject(refused);
      await comeBack();
      await change({ unit: 'mi' });
      expect(result.current).toMatchObject(refused);
      untouched();
    } finally {
      hold.release();
    }
    await comeBack();
    expect(result.current.notKept).toBe('on');
    await act(() => result.current.turnOn());
    expect(result.current).toMatchObject({ on: true, state: 'on', notKept: undefined });
  });

  it('says that the calendar may come back when a refused choice leaves the switch stored as on', async () => {
    const { result } = await openOn();
    const hold = holdStorage();
    try {
      await act(async () => result.current.turnOff());
      await act(() => result.current.turnOn());
      expect(localStorage.getItem(ON_KEY)).toBe('1');
      expect(result.current).toMatchObject({ on: false, state: 'off', notKept: 'off' });
    } finally {
      hold.release();
    }
    await comeBack();
    expect(result.current.notKept).toBeUndefined();
    expect(localStorage.getItem(ON_KEY)).toBeNull();
  });

  it('sends nothing when turned off while iOS asks', async () => {
    const allow = holdNext<Access>(plugin.requestAuthorization);
    const { result } = open();
    let turned: Promise<void> | undefined;
    act(() => void (turned = result.current.turnOn()));
    act(() => result.current.turnOff());
    allow({ authorization: 'denied' });
    await act(() => turned);
    expect(result.current.state).toBe('off');
    expect(plugin.replaceAll).not.toHaveBeenCalled();
  });

  // Nothing about it is stored: each launch finds out again
  it('stays on while the calendar cannot be found, also after a launch, until it is back', async () => {
    plugin.replaceAll.mockRejectedValue(rejected('calendarGone'));
    const first = await openOn();
    expect(first.result.current).toMatchObject({ on: true, state: 'gone' });
    first.unmount();
    expect({ ...localStorage }).toEqual({ [ON_KEY]: '1' });

    const { result, change } = open();
    await comeBack();
    expect(result.current).toMatchObject({ on: true, state: 'gone' });
    plugin.replaceAll.mockResolvedValue(undefined);
    await change({ doc: { ...doc, startTimes: {} } });
    expect(result.current).toMatchObject({ on: true, state: 'on' });
    expect(plugin.remove).not.toHaveBeenCalled();
  });

  it('removes what is left of a missing calendar when turned off, and starts anew when turned on', async () => {
    plugin.replaceAll.mockRejectedValue(rejected('calendarGone'));
    const { result } = await openOn();
    await act(async () => result.current.turnOff());
    expect(plugin.remove).toHaveBeenCalledTimes(1);
    expect(result.current).toMatchObject({ on: false, state: 'off', removeFailed: undefined });
    plugin.replaceAll.mockResolvedValue(undefined);
    await act(() => result.current.turnOn());
    expect(result.current).toMatchObject({ on: true, state: 'on' });
  });

  it('ends with the calendar removed when turned off during an update', async () => {
    const finish = holdNext(plugin.replaceAll);
    const { result } = await openOn();
    act(() => result.current.turnOff());
    expect(result.current.state).toBe('off');
    expect(plugin.remove).not.toHaveBeenCalled();
    await act(async () => finish());
    await waitFor(() => expect(plugin.remove).toHaveBeenCalledTimes(1));
    await comeBack();
    expect(result.current).toMatchObject({ state: 'off', removeFailed: undefined });
    expect(plugin.replaceAll).toHaveBeenCalledTimes(1);
    expect(plugin.remove).toHaveBeenCalledTimes(1);
  });

  it('tries a failed removal again on a return and at the next launch', async () => {
    const first = await openOn();
    plugin.remove.mockRejectedValue(rejected('failed'));
    await act(async () => first.result.current.turnOff());
    expect(first.result.current).toMatchObject({ state: 'off', removeFailed: 'failed' });
    await comeBack();
    expect(plugin.remove).toHaveBeenCalledTimes(2);
    first.unmount();

    const { result } = open();
    await act(async () => undefined);
    expect(plugin.remove).toHaveBeenCalledTimes(3);
    expect(result.current.removeFailed).toBe('failed');
    plugin.remove.mockResolvedValue(undefined);
    await comeBack();
    expect(result.current.removeFailed).toBeUndefined();
    expect(localStorage.getItem(REMOVE_KEY)).toBeNull();
    await comeBack();
    expect(plugin.remove).toHaveBeenCalledTimes(4);
  });

  it('forgets a failed removal when turned on again', async () => {
    const { result } = await openOn();
    plugin.remove.mockRejectedValue(rejected('failed'));
    await act(async () => result.current.turnOff());
    await act(() => result.current.turnOn());
    expect(result.current).toMatchObject({ state: 'on', removeFailed: undefined });
    expect(localStorage.getItem(REMOVE_KEY)).toBeNull();
  });

  it('can be turned off while the training cannot be read', async () => {
    const { result } = await openOn({ doc: 'plan' });
    await act(async () => result.current.turnOff());
    expect(result.current).toMatchObject({ on: false, state: 'off', removeFailed: undefined });
    expect(plugin.remove).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(ON_KEY)).toBeNull();
  });

  it('sends nothing more after turning off while storage refuses writes', async () => {
    const { result, change } = await openOn();
    const hold = holdStorage();
    try {
      await act(async () => result.current.turnOff());
      expect(result.current).toMatchObject({ on: false, state: 'off', notKept: 'off' });
      expect(plugin.remove).toHaveBeenCalledTimes(1);
      await change({ unit: 'mi' });
      await comeBack();
      expect(result.current).toMatchObject({ on: false, notKept: 'off' });
      expect(plugin.replaceAll).toHaveBeenCalledTimes(1);
    } finally {
      hold.release();
    }
    await comeBack();
    expect(result.current.notKept).toBeUndefined();
    expect(localStorage.getItem(ON_KEY)).toBeNull();
  });

  it('keeps a refused turn-off and its failed removal once storage accepts writes again', async () => {
    const { result } = await openOn();
    plugin.remove.mockRejectedValue(rejected('failed'));
    const hold = holdStorage();
    try {
      await act(async () => result.current.turnOff());
      expect(result.current).toMatchObject({ on: false, removeFailed: 'failed', notKept: 'off' });
      expect(localStorage.getItem(ON_KEY)).toBe('1');
    } finally {
      hold.release();
    }
    await comeBack();
    expect(result.current).toMatchObject({ on: false, removeFailed: 'failed', notKept: undefined });
    expect(localStorage.getItem(ON_KEY)).toBeNull();
    expect(localStorage.getItem(REMOVE_KEY)).toBe('1');

    plugin.remove.mockResolvedValue(undefined);
    await comeBack();
    expect(result.current.removeFailed).toBeUndefined();
    expect(localStorage.getItem(REMOVE_KEY)).toBeNull();
    expect(plugin.replaceAll).toHaveBeenCalledTimes(1);
  });

  it('does not run a waiting removal once turned on again, also while iOS still asks', async () => {
    const finish = holdNext(plugin.replaceAll);
    const { result } = await openOn();
    const allow = holdNext<Access>(plugin.requestAuthorization);
    act(() => result.current.turnOff());
    let turned: Promise<void> | undefined;
    act(() => void (turned = result.current.turnOn()));
    await act(async () => finish());
    expect(plugin.remove).not.toHaveBeenCalled();
    allow({ authorization: 'authorized' });
    await act(() => turned);
    expect(plugin.remove).not.toHaveBeenCalled();
    expect(plugin.replaceAll).toHaveBeenCalledTimes(2);
    expect(result.current).toMatchObject({ on: true, state: 'on', removeFailed: undefined });
  });

  describe('switched on, with access never asked on this phone', () => {
    beforeEach(() => {
      plugin.status.mockResolvedValue({ authorization: 'notDetermined' });
      plugin.replaceAll.mockRejectedValue(rejected('notAuthorized'));
    });

    it('asks at launch and sends once it is given', async () => {
      plugin.requestAuthorization.mockImplementation(async () => {
        plugin.replaceAll.mockResolvedValue(undefined);
        return { authorization: 'authorized' };
      });
      const { result } = await openOn();
      await waitFor(() => expect(plugin.replaceAll).toHaveBeenCalledTimes(2));
      expect(result.current.state).toBe('on');
    });

    it('shows a refusal and does not ask again before the next launch', async () => {
      plugin.requestAuthorization.mockResolvedValue({ authorization: 'denied' });
      const { result } = await openOn();
      await waitFor(() => expect(result.current).toMatchObject({ on: true, state: 'denied' }));
      await comeBack();
      await comeBack();
      expect(plugin.requestAuthorization).toHaveBeenCalledTimes(1);
      expect(result.current.state).toBe('denied');
    });

    it('asks once when turned off and on again while the access is being read', async () => {
      const read = holdNext<Access>(plugin.status);
      const { result } = await openOn();
      await waitFor(() => expect(plugin.status).toHaveBeenCalledTimes(1));
      act(() => result.current.turnOff());
      plugin.replaceAll.mockResolvedValue(undefined);
      await act(() => result.current.turnOn());
      await act(async () => read({ authorization: 'notDetermined' }));
      expect(plugin.requestAuthorization).toHaveBeenCalledTimes(1);
      expect(result.current).toMatchObject({ on: true, state: 'on' });
    });

    it('does not ask when turned off while the access is being read', async () => {
      const read = holdNext<Access>(plugin.status);
      const { result } = await openOn();
      await waitFor(() => expect(plugin.status).toHaveBeenCalledTimes(1));
      await act(async () => result.current.turnOff());
      await act(async () => read({ authorization: 'notDetermined' }));
      expect(plugin.requestAuthorization).not.toHaveBeenCalled();
      expect(result.current).toMatchObject({ on: false, state: 'off' });
    });

    it('does not ask while a delete holds the storage, but once it is over', async () => {
      const read = holdNext<Access>(plugin.status);
      const { result } = await openOn();
      await waitFor(() => expect(plugin.status).toHaveBeenCalledTimes(1));
      const hold = holdStorage();
      try {
        await act(async () => read({ authorization: 'notDetermined' }));
        await comeBack();
        expect(plugin.requestAuthorization).not.toHaveBeenCalled();
        expect(result.current).toMatchObject({ on: true, state: 'denied' });
      } finally {
        hold.release();
      }
      // As after a delete that failed
      await comeBack();
      await waitFor(() => expect(plugin.requestAuthorization).toHaveBeenCalledTimes(1));
    });

    it('waits with the question until the training can be read', async () => {
      const { change } = await openOn({ doc: 'plan' });
      expect(plugin.requestAuthorization).not.toHaveBeenCalled();
      await change({ doc });
      await waitFor(() => expect(plugin.requestAuthorization).toHaveBeenCalledTimes(1));
    });
  });

  it('does not ask again for access that was refused', async () => {
    plugin.replaceAll.mockRejectedValue(rejected('notAuthorized'));
    const { result } = await openOn();
    await waitFor(() => expect(result.current.state).toBe('denied'));
    expect(plugin.requestAuthorization).not.toHaveBeenCalled();
  });
});
