import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const plugins = vi.hoisted(() => ({
  status: vi.fn(),
  replaceAll: vi.fn(),
}));
vi.mock('@plansays/capacitor-watch', () => ({
  RunImport: {},
  AppSettings: {},
  WatchScheduler: plugins,
}));
vi.mock('@capacitor/filesystem', () => ({
  Directory: { Library: 'LIBRARY', Cache: 'CACHE' },
  Encoding: { UTF8: 'utf8' },
  Filesystem: {},
}));

import { capacitorWipeDevice } from './device';

const LIMIT = 10_000;
const authorized = { supported: true, authorization: 'authorized' };

describe('emptying the watch at launch', () => {
  let error: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    vi.useFakeTimers();
    error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.resetAllMocks();
  });

  it('gives up when the status never answers', async () => {
    plugins.status.mockReturnValue(new Promise(() => undefined));
    const cleared = capacitorWipeDevice().clearWatch();
    await vi.advanceTimersByTimeAsync(LIMIT);
    expect(await cleared).toBe(false);
    expect(error.mock.calls).toEqual([['Could not empty the watch: timeout']]);
    expect(plugins.replaceAll).not.toHaveBeenCalled();
  });

  it('gives up when emptying never answers', async () => {
    plugins.status.mockResolvedValue(authorized);
    plugins.replaceAll.mockReturnValue(new Promise(() => undefined));
    const cleared = capacitorWipeDevice().clearWatch();
    await vi.advanceTimersByTimeAsync(LIMIT);
    expect(await cleared).toBe(false);
    expect(error.mock.calls).toEqual([['Could not empty the watch: timeout']]);
  });

  it('does not log or reject when a call fails after the limit', async () => {
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    let fail: (e: Error) => void = () => undefined;
    plugins.status.mockReturnValue(new Promise((_, reject) => (fail = reject)));
    const cleared = capacitorWipeDevice().clearWatch();
    await vi.advanceTimersByTimeAsync(LIMIT);
    expect(await cleared).toBe(false);
    fail(new Error('late'));
    await vi.advanceTimersByTimeAsync(0);
    process.off('unhandledRejection', unhandled);
    expect(unhandled).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledTimes(1);
  });

  it('leaves the watch alone when the status answers after the limit', async () => {
    let answer: (status: typeof authorized) => void = () => undefined;
    plugins.status.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const cleared = capacitorWipeDevice().clearWatch();
    await vi.advanceTimersByTimeAsync(LIMIT);
    expect(await cleared).toBe(false);
    answer(authorized);
    await vi.advanceTimersByTimeAsync(0);
    // A new plan may be on the watch by now
    expect(plugins.replaceAll).not.toHaveBeenCalled();
  });

  it('stops the timer when the call answers in time', async () => {
    plugins.status.mockResolvedValue(authorized);
    plugins.replaceAll.mockResolvedValue({ scheduled: [] });
    expect(await capacitorWipeDevice().clearWatch()).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    expect(error).not.toHaveBeenCalled();
  });
});
