import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { finishWipe, type WipeDevice } from './launch';

type Step = keyof WipeDevice;

// Records its calls; the marker stays until unmark succeeds
function fakeDevice({ marked = true, watchCleared = true, calendarRemoved = true } = {}) {
  const calls: Step[] = [];
  let failing: Step | undefined;
  const step = async (name: Step) => {
    calls.push(name);
    if (name === failing) throw new TypeError('private details');
  };
  const device: WipeDevice = {
    async marked() {
      await step('marked');
      return marked;
    },
    mark: () => step('mark'),
    async unmark() {
      await step('unmark');
      marked = false;
    },
    resetNative: () => step('resetNative'),
    removeFolders: () => step('removeFolders'),
    async clearWatch() {
      await step('clearWatch');
      return watchCleared;
    },
    clearWatchLater: () => step('clearWatchLater'),
    async removeCalendar() {
      await step('removeCalendar');
      return calendarRemoved;
    },
    removeCalendarLater: () => step('removeCalendarLater'),
    removeRunsLater: () => step('removeRunsLater'),
  };
  return { device, calls, fail: (name: Step | undefined) => void (failing = name) };
}

describe('finishing a delete at launch', () => {
  let error: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => vi.restoreAllMocks());

  it('touches nothing when no delete was asked for', async () => {
    const { device, calls } = fakeDevice({ marked: false });
    expect(await finishWipe(device)).toBeUndefined();
    expect(calls).toEqual(['marked']);
  });

  it('deletes everything and removes the marker last', async () => {
    const { device, calls } = fakeDevice();
    expect(await finishWipe(device)).toBe('done');
    expect(calls).toEqual([
      'marked',
      'resetNative',
      'removeFolders',
      'clearWatch',
      'removeCalendar',
      'removeRunsLater',
      'unmark',
    ]);
    expect(error).not.toHaveBeenCalled();
  });

  it('leaves a note to empty the watch later before it removes the marker', async () => {
    const { device, calls } = fakeDevice({ watchCleared: false });
    expect(await finishWipe(device)).toBe('doneExceptWatch');
    expect(calls.slice(-5)).toEqual([
      'clearWatch',
      'removeCalendar',
      'clearWatchLater',
      'removeRunsLater',
      'unmark',
    ]);
  });

  it('leaves a note to remove the calendar later before it removes the marker', async () => {
    const { device, calls } = fakeDevice({ calendarRemoved: false });
    expect(await finishWipe(device)).toBe('doneExceptCalendar');
    expect(calls.slice(-4)).toEqual([
      'removeCalendar',
      'removeCalendarLater',
      'removeRunsLater',
      'unmark',
    ]);
  });

  it('clears the watch and the calendar side by side, and notes both before the marker goes', async () => {
    const { device, calls } = fakeDevice();
    const answers: ((worked: boolean) => void)[] = [];
    const slow = () => new Promise<boolean>((resolve) => answers.push(resolve));
    const wiped = finishWipe({ ...device, clearWatch: slow, removeCalendar: slow });
    await vi.waitFor(() => expect(answers).toHaveLength(2));
    answers[1]?.(false);
    await new Promise((resolve) => setTimeout(resolve));
    expect(calls).not.toContain('unmark');
    answers[0]?.(false);
    expect(await wiped).toBe('doneExceptWatchAndCalendar');
    expect(calls.slice(-4)).toEqual([
      'clearWatchLater',
      'removeCalendarLater',
      'removeRunsLater',
      'unmark',
    ]);
  });

  it.each<Step>([
    'resetNative',
    'removeFolders',
    'removeCalendar',
    'clearWatchLater',
    'removeCalendarLater',
    'removeRunsLater',
    'unmark',
  ])('stops when %s fails, and finishes at the next launch', async (step) => {
    const { device, calls, fail } = fakeDevice({ watchCleared: false, calendarRemoved: false });
    fail(step);
    expect(await finishWipe(device)).toBe('failed');
    expect(calls.at(-1)).toBe(step);
    expect(error.mock.calls).toEqual([[`Could not finish deleting the data (${step}): TypeError`]]);

    fail(undefined);
    expect(await finishWipe(device)).toBe('doneExceptWatchAndCalendar');
    expect(await finishWipe(device)).toBeUndefined();
  });

  // A missing marker can be read as missing, so there is one
  it('fails when the marker cannot be read, and finishes at the next launch', async () => {
    const { device, calls, fail } = fakeDevice();
    fail('marked');
    expect(await finishWipe(device)).toBe('failed');
    expect(calls).toEqual(['marked']);
    expect(error.mock.calls).toEqual([['Could not finish deleting the data (marked): TypeError']]);

    fail(undefined);
    expect(await finishWipe(device)).toBe('done');
  });
});
