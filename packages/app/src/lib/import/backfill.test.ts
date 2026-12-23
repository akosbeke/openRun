import type { NativeHistoryRun, RunImportPlugin } from '@plansays/capacitor-watch';
import { afterEach, beforeEach, expectTypeOf, vi } from 'vitest';
import { BACKFILL_KEY, BACKFILL_PAGE, backfillPage, loadBackfill, saveBackfill } from './backfill';
import type { BackfillState } from './backfill';

const historyRun = (id: string, end: string): NativeHistoryRun => {
  const start = new Date(Date.parse(end) - 1_800_000).toISOString();
  return {
    workoutId: id,
    start,
    end,
    indoor: false,
    distanceM: 5000,
    movingS: 1800,
    elapsedS: 1800,
    track: [],
    source: { bundleId: 'com.apple.health.test', name: 'Watch' },
  };
};

const WINDOW = '2026-12-15T08:00:00Z';
const fakePlugin = (pages: NativeHistoryRun[][], total = 20) => {
  const queue = [...pages];
  return {
    historyCount: vi.fn(() => Promise.resolve({ total, before: WINDOW })),
    historyRuns: vi.fn<RunImportPlugin['historyRuns']>(() =>
      Promise.resolve({ runs: queue.shift() ?? [] }),
    ),
  };
};

const started: BackfillState = { before: WINDOW, excluding: [], total: 20, read: 0, done: false };

beforeEach(() => vi.spyOn(console, 'warn').mockImplementation(() => undefined));
afterEach(() => vi.restoreAllMocks());

describe('backfillPage', () => {
  it('starts with a count', async () => {
    const plugin = fakePlugin([[historyRun('a', '2026-12-10T03:00:00.000Z')]]);
    await backfillPage(plugin, undefined, new Set());
    expect(plugin.historyCount).toHaveBeenCalledTimes(1);
    expect(plugin.historyRuns).toHaveBeenCalledWith({
      before: WINDOW,
      excluding: [],
      limit: BACKFILL_PAGE,
    });

    const none = fakePlugin([], 0);
    const { records, state } = await backfillPage(none, undefined, new Set());
    expect(state).toMatchObject({ total: 0, read: 0, done: true });
    expect(records).toEqual([]);
    expect(none.historyRuns).not.toHaveBeenCalled();
  });

  it('does not count again once started', async () => {
    const plugin = fakePlugin([[historyRun('a', '2026-12-10T03:00:00.000Z')]]);
    await backfillPage(plugin, started, new Set());
    expect(plugin.historyCount).not.toHaveBeenCalled();
  });

  it('moves the cursor to the oldest run of the page', async () => {
    const plugin = fakePlugin([
      [
        historyRun('c', '2026-12-10T03:00:00.000Z'),
        historyRun('b', '2026-12-10T02:00:00.000Z'),
        historyRun('a', '2026-12-10T01:00:00.000Z'),
      ],
    ]);
    const { records, state } = await backfillPage(plugin, started, new Set());
    expect(records.map((r) => r.id)).toEqual(['c', 'b', 'a']);
    expect(state).toEqual({
      before: '2026-12-10T01:00:00.000Z',
      excluding: ['a'],
      total: 20,
      read: 3,
      at: '2026-12-10T01:00:00.000Z',
      done: false,
    });
  });

  it('dates a record on the local day its run ended', async () => {
    const end = '2026-12-10T03:00:00.000Z';
    const plugin = fakePlugin([[historyRun('a', end)]]);
    const { records } = await backfillPage(plugin, started, new Set());
    const local = new Date(end);
    const day = `${local.getFullYear()}-${String(local.getMonth() + 1).padStart(2, '0')}-${String(local.getDate()).padStart(2, '0')}`;
    expect(records[0]?.date).toBe(day);
  });

  it('keeps a copy that ends at the same instant across pages', async () => {
    const at = '2026-12-10T01:00:00.000Z';
    const plugin = fakePlugin([
      [historyRun('x', '2026-12-10T02:00:00.000Z'), historyRun('A', at)],
      [historyRun('B', at)],
      [],
    ]);
    const first = await backfillPage(plugin, started, new Set());
    expect(first.state.excluding).toEqual(['A']);
    const second = await backfillPage(plugin, first.state, new Set());
    expect(plugin.historyRuns).toHaveBeenLastCalledWith({
      before: at,
      excluding: ['A'],
      limit: BACKFILL_PAGE,
    });
    expect(second.records.map((r) => r.id)).toEqual(['B']);
    expect(second.state).toMatchObject({ before: at, excluding: ['A', 'B'], read: 3 });
    await backfillPage(plugin, second.state, new Set());
    expect(plugin.historyRuns).toHaveBeenLastCalledWith({
      before: at,
      excluding: ['A', 'B'],
      limit: BACKFILL_PAGE,
    });
  });

  it('resets the excluded ids when the cursor moves', async () => {
    const plugin = fakePlugin([[historyRun('C', '2026-12-09T01:00:00.000Z')]]);
    const state = { ...started, before: '2026-12-10T01:00:00.000Z', excluding: ['A', 'B'] };
    const next = await backfillPage(plugin, state, new Set());
    expect(next.state).toMatchObject({ before: '2026-12-09T01:00:00.000Z', excluding: ['C'] });
  });

  it('finishes on an empty page', async () => {
    const plugin = fakePlugin([[]]);
    const { records, state } = await backfillPage(plugin, started, new Set());
    expect(records).toEqual([]);
    expect(state).toEqual({ ...started, done: true });
  });

  it('skips runs already stored', async () => {
    const plugin = fakePlugin([
      [historyRun('b', '2026-12-10T02:00:00.000Z'), historyRun('a', '2026-12-10T01:00:00.000Z')],
    ]);
    const { records, state } = await backfillPage(plugin, started, new Set(['a']));
    expect(records.map((r) => r.id)).toEqual(['b']);
    expect(state).toMatchObject({ before: '2026-12-10T01:00:00.000Z', excluding: ['a'], read: 2 });
  });

  it('drops a run the engine rejects but still moves past it', async () => {
    const plugin = fakePlugin([
      [
        historyRun('b', '2026-12-10T02:00:00.000Z'),
        { ...historyRun('a', '2026-12-10T01:00:00.000Z'), distanceM: -1 },
      ],
    ]);
    const { records, state } = await backfillPage(plugin, started, new Set());
    expect(records.map((r) => r.id)).toEqual(['b']);
    expect(state).toMatchObject({ before: '2026-12-10T01:00:00.000Z', read: 2 });
  });

  it('drops a run whose end is not a date but does not read it again', async () => {
    const plugin = fakePlugin([[{ ...historyRun('a', '2026-12-10T01:00:00.000Z'), end: 'never' }]]);
    const { records, state } = await backfillPage(plugin, started, new Set());
    expect(records).toEqual([]);
    expect(state).toMatchObject({ before: WINDOW, excluding: ['a'], read: 1, done: false });
    expect(console.warn).toHaveBeenCalled();
  });

  it('never asks to notify or acknowledge', async () => {
    expectTypeOf(backfillPage)
      .parameter(0)
      .toEqualTypeOf<Pick<RunImportPlugin, 'historyCount' | 'historyRuns'>>();
    const plugin = fakePlugin([[historyRun('a', '2026-12-10T01:00:00.000Z')]]);
    const touched: PropertyKey[] = [];
    const watched = new Proxy(plugin, {
      get(target, key, receiver) {
        touched.push(key);
        return Reflect.get(target, key, receiver) as unknown;
      },
    });
    await backfillPage(watched, undefined, new Set());
    expect(new Set(touched)).toEqual(new Set(['historyCount', 'historyRuns']));
  });

  it('rejects like the plugin while the phone is locked', async () => {
    const plugin = fakePlugin([]);
    plugin.historyRuns.mockRejectedValue({ code: 'locked' });
    await expect(backfillPage(plugin, started, new Set())).rejects.toEqual({ code: 'locked' });
  });
});

describe('backfill state storage', () => {
  beforeEach(() => localStorage.clear());
  const storage = {
    getItem: (k: string) => localStorage.getItem(k),
    setItem: (k: string, v: string) => {
      localStorage.setItem(k, v);
      return true;
    },
  };

  it('reads back what it saved', () => {
    const state = { ...started, at: '2026-12-10T01:00:00.000Z', excluding: ['a'] };
    expect(saveBackfill(storage, state)).toBe(true);
    expect(loadBackfill(storage)).toEqual(state);
  });

  it('is absent before the first page', () => {
    expect(loadBackfill(storage)).toBeUndefined();
  });

  it.each([
    'not json',
    '[]',
    JSON.stringify({ ...started, before: 'never' }),
    JSON.stringify({ ...started, excluding: [1] }),
    JSON.stringify({ ...started, read: -1 }),
    JSON.stringify({ ...started, total: 1.5 }),
    JSON.stringify({ ...started, at: 'never' }),
    JSON.stringify({ ...started, done: 'no' }),
  ])('starts over from an unreadable state: %s', (stored) => {
    localStorage.setItem(BACKFILL_KEY, stored);
    expect(loadBackfill(storage)).toBeUndefined();
    expect(console.warn).toHaveBeenCalled();
  });
});
