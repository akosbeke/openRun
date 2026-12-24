import { act, renderHook, waitFor } from '@testing-library/react';
import type { DistanceUnit } from '@plansays/engine';
import { textFor } from '@plansays/text';
import { newChainState } from '@plansays/training';
import type { TrainingDocument } from '@plansays/training';
import { createElement } from 'react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fixturePlans } from '../../test/plans';
import { holdStorage } from '../storage';
import { TextContext } from '../text';
import { ON_KEY, REMOVE_KEY, calendarEvents } from './sync';
import { useCalendarSync } from './useCalendarSync';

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

const docOf = (plan = fixturePlans.benchmark): TrainingDocument => ({
  chain: newChainState(plan, 'c1'),
  pastPlans: [],
  fitness: [],
  runs: [],
  activities: [],
  hr: {},
});
const doc = docOf();
const english = textFor('en');
const rejected = (code: string) => Object.assign(new Error('private details'), { code });
const comeBack = () => act(async () => void document.dispatchEvent(new Event('visibilitychange')));

type Props = { doc: TrainingDocument | undefined; unit: DistanceUnit };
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
    expect(result.current).toMatchObject({ state: 'off', removeFailed: false });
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
    let allow: (answer: { authorization: string }) => void = () => undefined;
    plugin.requestAuthorization.mockReturnValue(new Promise((resolve) => (allow = resolve)));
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

    const other = docOf(fixturePlans.benchmark);
    await change({ doc: { ...other, startTimes: {} } });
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

  it('sends nothing while there is no training that could be read', async () => {
    const { result, change } = await openOn({ doc: undefined });
    await comeBack();
    expect(plugin.replaceAll).not.toHaveBeenCalled();
    expect(result.current.state).toBe('on');
    await change({ doc });
    expect(plugin.replaceAll).toHaveBeenCalledTimes(1);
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

  it('shows a failure when the choice could not be kept', async () => {
    const hold = holdStorage();
    try {
      const { result } = open();
      await act(() => result.current.turnOn());
      expect(result.current.state).toBe('failed');
      untouched();
    } finally {
      hold.release();
    }
  });

  it('sends nothing when turned off while iOS asks', async () => {
    let allow: (answer: { authorization: string }) => void = () => undefined;
    plugin.requestAuthorization.mockReturnValue(new Promise((resolve) => (allow = resolve)));
    const { result } = open();
    let turned: Promise<void> | undefined;
    act(() => void (turned = result.current.turnOn()));
    act(() => result.current.turnOff());
    allow({ authorization: 'denied' });
    await act(() => turned);
    expect(result.current.state).toBe('off');
    expect(plugin.replaceAll).not.toHaveBeenCalled();
  });

  it('turns off when the runner deleted the calendar, and makes it again only when turned on', async () => {
    const { result } = await openOn();
    plugin.replaceAll.mockRejectedValueOnce(rejected('calendarGone'));
    await comeBack();
    expect(result.current.state).toBe('gone');
    await comeBack();
    expect(result.current.state).toBe('gone');
    expect(plugin.replaceAll).toHaveBeenCalledTimes(2);
    expect(plugin.remove).not.toHaveBeenCalled();

    await act(() => result.current.turnOn());
    expect(result.current.state).toBe('on');
    expect(plugin.replaceAll).toHaveBeenCalledTimes(3);
  });

  it('ends with the calendar removed when turned off during an update', async () => {
    let finish: () => void = () => undefined;
    plugin.replaceAll.mockReturnValue(new Promise<void>((resolve) => (finish = resolve)));
    const { result } = await openOn();
    act(() => result.current.turnOff());
    expect(result.current.state).toBe('off');
    expect(plugin.remove).not.toHaveBeenCalled();
    await act(async () => finish());
    await waitFor(() => expect(plugin.remove).toHaveBeenCalledTimes(1));
    await comeBack();
    expect(result.current).toMatchObject({ state: 'off', removeFailed: false });
    expect(plugin.replaceAll).toHaveBeenCalledTimes(1);
    expect(plugin.remove).toHaveBeenCalledTimes(1);
  });

  it('tries a failed removal again on a return and at the next launch', async () => {
    const first = await openOn();
    plugin.remove.mockRejectedValue(rejected('failed'));
    await act(async () => first.result.current.turnOff());
    expect(first.result.current).toMatchObject({ state: 'off', removeFailed: true });
    await comeBack();
    expect(plugin.remove).toHaveBeenCalledTimes(2);
    first.unmount();

    const { result } = open();
    await act(async () => undefined);
    expect(plugin.remove).toHaveBeenCalledTimes(3);
    expect(result.current.removeFailed).toBe(true);
    plugin.remove.mockResolvedValue(undefined);
    await comeBack();
    expect(result.current.removeFailed).toBe(false);
    expect(localStorage.getItem(REMOVE_KEY)).toBeNull();
    await comeBack();
    expect(plugin.remove).toHaveBeenCalledTimes(4);
  });

  it('forgets a failed removal when turned on again', async () => {
    const { result } = await openOn();
    plugin.remove.mockRejectedValue(rejected('failed'));
    await act(async () => result.current.turnOff());
    await act(() => result.current.turnOn());
    expect(result.current).toMatchObject({ state: 'on', removeFailed: false });
    expect(localStorage.getItem(REMOVE_KEY)).toBeNull();
  });
});
