import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { finishWipe, type WipeDevice } from './launch';

type Step = keyof WipeDevice;

// Records its calls; the marker stays until unmark succeeds
function fakeDevice({ marked = true, watchCleared = true } = {}) {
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
    expect(calls).toEqual(['marked', 'resetNative', 'removeFolders', 'clearWatch', 'unmark']);
    expect(error).not.toHaveBeenCalled();
  });

  it('leaves a note to empty the watch later before it removes the marker', async () => {
    const { device, calls } = fakeDevice({ watchCleared: false });
    expect(await finishWipe(device)).toBe('done');
    expect(calls.slice(-3)).toEqual(['clearWatch', 'clearWatchLater', 'unmark']);
  });

  it.each<Step>(['resetNative', 'removeFolders', 'clearWatchLater', 'unmark'])(
    'stops when %s fails, and finishes at the next launch',
    async (step) => {
      const { device, calls, fail } = fakeDevice({ watchCleared: false });
      fail(step);
      expect(await finishWipe(device)).toBe('failed');
      expect(calls.at(-1)).toBe(step);
      const logged = JSON.stringify(error.mock.calls);
      expect(logged).toContain(step);
      expect(logged).toContain('TypeError');
      expect(logged).not.toContain('private details');

      fail(undefined);
      expect(await finishWipe(device)).toBe('done');
      expect(await finishWipe(device)).toBeUndefined();
    },
  );

  it('rejects when the marker cannot be read', async () => {
    const { device, calls, fail } = fakeDevice();
    fail('marked');
    await expect(finishWipe(device)).rejects.toThrow(TypeError);
    expect(calls).toEqual(['marked']);
  });
});
