import { act, renderHook, waitFor } from '@testing-library/react';
import type { NativeHistoryRun } from '@plansays/capacitor-watch';
import type { RunRecord } from '@plansays/engine';
import { afterEach, beforeEach, vi } from 'vitest';
import { emptyDocument } from '@plansays/training';
import { RUN_SUMMARIES_KEY, loadRuns } from '../runStore';
import { readWriteStorage } from '../storage';
import type { TrackStore } from '../trackStore';
import { createTrainingStore } from '../trainingStore';
import type { TrainingStore } from '../trainingStore';
import { BACKFILL_KEY, BACKFILL_PAGE } from './backfill';
import type { BackfillState } from './backfill';
import { useBackfill } from './useBackfill';

const plugin = vi.hoisted(() => ({
  historyCount: vi.fn(),
  historyRuns: vi.fn(),
}));
vi.mock('@plansays/capacitor-watch', () => ({ RunImport: plugin }));
const flushStorage = vi.hoisted(() => vi.fn());
vi.mock('../storage', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../storage')>()),
  flushStorage,
}));

const WINDOW = '2026-12-15T08:00:00.000Z';
const historyRun = (id: string, end: string): NativeHistoryRun => ({
  workoutId: id,
  start: new Date(Date.parse(end) - 1_800_000).toISOString(),
  end,
  indoor: false,
  distanceM: 5000,
  movingS: 1800,
  elapsedS: 1800,
  track: [],
  source: { bundleId: 'com.apple.health.test', name: 'Watch' },
});

const page1 = [historyRun('b', '2026-12-10T02:00:00.000Z')];
const page2 = [historyRun('a', '2026-12-09T02:00:00.000Z')];

let saveRuns: ReturnType<typeof vi.fn<(records: readonly RunRecord[]) => Promise<boolean>>>;
// The store as the hook sees it: the records of each recordRuns operation go to saveRuns
const dispatchRuns: TrainingStore['dispatchRuns'] = async (op) => {
  if (op.op !== 'recordRuns') throw new Error(`unexpected ${op.op}`);
  const saved = await saveRuns(op.args.records);
  return { outcome: { kind: 'none' }, saved, archiveFailed: false, logUnsaved: false };
};
const runsUnwritten = () => false;
const stored = (): BackfillState | null => {
  const raw = localStorage.getItem(BACKFILL_KEY);
  return raw === null ? null : (JSON.parse(raw) as BackfillState);
};
const visible = () => act(() => void document.dispatchEvent(new Event('visibilitychange')));

beforeEach(() => {
  localStorage.clear();
  flushStorage.mockResolvedValue(undefined);
  plugin.historyCount.mockResolvedValue({ total: 2, before: WINDOW });
  plugin.historyRuns
    .mockResolvedValueOnce({ runs: page1 })
    .mockResolvedValueOnce({ runs: page2 })
    .mockResolvedValue({ runs: [] });
  saveRuns = vi.fn(() => Promise.resolve(true));
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  plugin.historyCount.mockReset();
  plugin.historyRuns.mockReset();
  flushStorage.mockReset();
});

describe('useBackfill', () => {
  it('reads every page until an empty one', async () => {
    const { result } = renderHook(() =>
      useBackfill({ active: true, storedIds: [], dispatchRuns, runsUnwritten }),
    );
    await waitFor(() => expect(result.current.done).toBe(true));
    expect(saveRuns.mock.calls.map(([r]) => r.map((x) => x.id))).toEqual([['b'], ['a']]);
    expect(result.current.progress).toEqual({ read: 2, total: 2, at: page2[0]?.end });
    expect(result.current.failed).toBe(false);
    expect(stored()).toMatchObject({ done: true, read: 2 });
  });

  it('saves and flushes the records before the cursor', async () => {
    const order: string[] = [];
    saveRuns.mockImplementation(() => {
      order.push('saveRuns');
      return Promise.resolve(true);
    });
    flushStorage.mockImplementation((keys: string[]) => {
      order.push(`flush ${keys.join()}`);
      return Promise.resolve();
    });
    const { result } = renderHook(() =>
      useBackfill({ active: true, storedIds: [], dispatchRuns, runsUnwritten }),
    );
    await waitFor(() => expect(result.current.done).toBe(true));
    expect(order.slice(0, 3)).toEqual([
      'saveRuns',
      `flush ${RUN_SUMMARIES_KEY}`,
      `flush ${BACKFILL_KEY}`,
    ]);
  });

  it('resumes from the stored cursor after a restart', async () => {
    let release: (v: { runs: NativeHistoryRun[] }) => void = () => undefined;
    plugin.historyRuns.mockReset();
    plugin.historyRuns
      .mockResolvedValueOnce({ runs: page1 })
      .mockReturnValueOnce(new Promise((r) => (release = r)))
      .mockResolvedValue({ runs: [] });
    const first = renderHook(() =>
      useBackfill({ active: true, storedIds: [], dispatchRuns, runsUnwritten }),
    );
    await waitFor(() => expect(plugin.historyRuns).toHaveBeenCalledTimes(2));
    first.unmount();
    release({ runs: page2 });

    plugin.historyRuns.mockClear();
    plugin.historyCount.mockClear();
    const { result } = renderHook(() =>
      useBackfill({ active: true, storedIds: [], dispatchRuns, runsUnwritten }),
    );
    await waitFor(() => expect(result.current.done).toBe(true));
    expect(plugin.historyCount).not.toHaveBeenCalled();
    expect(plugin.historyRuns.mock.calls[0]?.[0]).toEqual({
      before: page1[0]?.end,
      excluding: ['b'],
      limit: BACKFILL_PAGE,
    });
  });

  it('saves records before the cursor', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    saveRuns.mockResolvedValue(false);
    const { result } = renderHook(() =>
      useBackfill({ active: true, storedIds: [], dispatchRuns, runsUnwritten }),
    );
    await waitFor(() => expect(result.current.failed).toBe(true));
    expect(stored()).toBeNull();
    expect(result.current.done).toBe(false);
  });

  it('moves the cursor past runs held only in memory once their records are written', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    let failing = true;
    const tracks: TrackStore = {
      read: async () => undefined,
      write: async (id) => {
        if (failing) throw new Error(`Could not write the track ${id}`);
      },
      remove: async () => undefined,
      list: async () => [],
    };
    const store = createTrainingStore(emptyDocument, {
      storage: readWriteStorage,
      tracks: () => tracks,
      flush: () => Promise.resolve(),
      fitnessWritable: true,
      fitnessStored: true,
      held: () => false,
    });
    plugin.historyRuns.mockReset();
    plugin.historyRuns
      .mockResolvedValueOnce({ runs: page1 })
      .mockResolvedValueOnce({ runs: page1 })
      .mockResolvedValue({ runs: [] });
    const { result } = renderHook(() =>
      useBackfill({
        active: true,
        storedIds: store.doc().runs.map((r) => r.id),
        dispatchRuns: store.dispatchRuns,
        runsUnwritten: store.runsUnwritten,
      }),
    );
    await waitFor(() => expect(result.current.failed).toBe(true));
    expect(store.doc().runs.map((r) => r.id)).toEqual(['b']);

    // Read again, the run is in the document but not on disk
    await visible();
    await waitFor(() => expect(plugin.historyRuns).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(result.current.failed).toBe(true));
    expect(stored()).toBeNull();

    failing = false;
    plugin.historyRuns.mockReset();
    plugin.historyRuns.mockResolvedValueOnce({ runs: page1 }).mockResolvedValue({ runs: [] });
    await visible();
    await waitFor(() => expect(result.current.done).toBe(true));
    expect(loadRuns(readWriteStorage).runs.map((r) => r.id)).toEqual(['b']);
    expect(stored()).toMatchObject({ before: page1[0]?.end });
  });

  it('tries again on the next visibility change and clears the failure', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    saveRuns.mockResolvedValueOnce(false);
    const { result } = renderHook(() =>
      useBackfill({ active: true, storedIds: [], dispatchRuns, runsUnwritten }),
    );
    await waitFor(() => expect(result.current.failed).toBe(true));
    plugin.historyRuns.mockReset();
    plugin.historyRuns.mockResolvedValueOnce({ runs: page1 }).mockResolvedValue({ runs: [] });
    await visible();
    await waitFor(() => expect(result.current.done).toBe(true));
    expect(result.current.failed).toBe(false);
  });

  it('pauses while the phone is locked', async () => {
    plugin.historyRuns.mockReset();
    plugin.historyRuns
      .mockResolvedValueOnce({ runs: page1 })
      .mockRejectedValueOnce({ code: 'locked' })
      .mockResolvedValue({ runs: [] });
    const { result } = renderHook(() =>
      useBackfill({ active: true, storedIds: [], dispatchRuns, runsUnwritten }),
    );
    await waitFor(() => expect(plugin.historyRuns).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(result.current.progress?.read).toBe(1));
    expect(result.current.failed).toBe(false);
    expect(result.current.done).toBe(false);
    expect(stored()).toMatchObject({ before: page1[0]?.end, read: 1 });

    await visible();
    await waitFor(() => expect(result.current.done).toBe(true));
    expect(plugin.historyRuns.mock.calls[2]?.[0]).toMatchObject({ before: page1[0]?.end });
  });

  it('does not save runs already stored', async () => {
    const { result } = renderHook(() =>
      useBackfill({ active: true, storedIds: ['b'], dispatchRuns, runsUnwritten }),
    );
    await waitFor(() => expect(result.current.done).toBe(true));
    expect(saveRuns.mock.calls.map(([r]) => r.map((x) => x.id))).toEqual([['a']]);
  });

  it('does nothing when not active', async () => {
    const { result } = renderHook(() =>
      useBackfill({ active: false, storedIds: [], dispatchRuns, runsUnwritten }),
    );
    await visible();
    await act(() => Promise.resolve());
    expect(plugin.historyCount).not.toHaveBeenCalled();
    expect(plugin.historyRuns).not.toHaveBeenCalled();
    expect(result.current).toEqual({ progress: undefined, done: false, failed: false });
  });

  it('counts again on resume when Health had no runs', async () => {
    plugin.historyCount.mockResolvedValue({ total: 0, before: WINDOW });
    const { result } = renderHook(() =>
      useBackfill({ active: true, storedIds: [], dispatchRuns, runsUnwritten }),
    );
    await waitFor(() => expect(result.current.done).toBe(true));
    expect(result.current.progress).toEqual({ read: 0, total: 0 });
    // Not stored, so a launch counts again too
    expect(stored()).toBeNull();

    // The runner allows access in Settings, then comes back
    const three = [
      historyRun('c', '2026-12-10T03:00:00.000Z'),
      historyRun('b', '2026-12-10T02:00:00.000Z'),
      historyRun('a', '2026-12-10T01:00:00.000Z'),
    ];
    plugin.historyCount.mockResolvedValue({ total: 3, before: WINDOW });
    plugin.historyRuns.mockReset();
    plugin.historyRuns.mockResolvedValueOnce({ runs: three }).mockResolvedValue({ runs: [] });
    await visible();
    await waitFor(() => expect(result.current.progress).toMatchObject({ read: 3, total: 3 }));
    await waitFor(() => expect(result.current.done).toBe(true));
    expect(saveRuns.mock.calls.map(([r]) => r.map((x) => x.id))).toEqual([['c', 'b', 'a']]);
  });

  it('stops after done', async () => {
    const { result } = renderHook(() =>
      useBackfill({ active: true, storedIds: [], dispatchRuns, runsUnwritten }),
    );
    await waitFor(() => expect(result.current.done).toBe(true));
    plugin.historyRuns.mockClear();
    plugin.historyCount.mockClear();
    await visible();
    await act(() => Promise.resolve());
    expect(plugin.historyRuns).not.toHaveBeenCalled();
    expect(plugin.historyCount).not.toHaveBeenCalled();

    // A launch after the backfill finished reads nothing either
    renderHook(() => useBackfill({ active: true, storedIds: [], dispatchRuns, runsUnwritten }));
    await act(() => Promise.resolve());
    expect(plugin.historyRuns).not.toHaveBeenCalled();
  });
});
