import { checkRunRecord, summarize } from '@openrun/engine';
import type { RunRecord } from '@openrun/engine';
import { afterEach, describe, expect, it, vi } from 'vitest';
import runJson from '../test/fixtures/run.json';
import {
  RUNS_REJECTED_KEY,
  RUN_SUMMARIES_KEY,
  deleteRuns,
  loadRuns,
  loadTrack,
  saveRuns,
  saveSummaries,
  sweepTracks,
} from './runStore';
import { webTrackStore, type TrackStore } from './trackStore';

const memoryStorage = (entries: Record<string, string> = {}) => {
  const data = new Map(Object.entries(entries));
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => {
      data.set(k, v);
      return true;
    },
    removeItem: (k: string): boolean => data.delete(k) || true,
  };
};

const memoryTracks = () => {
  const files = new Map<string, string>();
  const store: TrackStore = {
    read: async (id) => files.get(id),
    write: async (id, data) => void files.set(id, data),
    remove: async (id) => void files.delete(id),
    list: async () => [...files.keys()],
  };
  return { files, store };
};

const base = checkRunRecord(runJson);
const run = (id: string, end: string): RunRecord => ({
  ...base,
  id,
  start: end.replace('T07:30', 'T07:00'),
  end,
});

afterEach(() => vi.restoreAllMocks());

describe('run fixture', () => {
  it('is a valid run record', () => {
    expect(() => checkRunRecord(runJson)).not.toThrow();
  });
});

describe('run store', () => {
  it('saves a run as a summary plus a track and loads the summary back', async () => {
    const storage = memoryStorage();
    const tracks = memoryTracks();
    expect(await saveRuns(storage, tracks.store, [base])).toBe(true);
    expect(loadRuns(storage)).toEqual({
      runs: [summarize(base)],
      dropped: 0,
      indexReadable: true,
    });
    expect(await loadTrack(tracks.store, base.id)).toEqual(base.track);
    expect(storage.data.get(RUN_SUMMARIES_KEY)).not.toContain('"track"');
  });

  it('saves the track before the summary', async () => {
    const storage = memoryStorage();
    const tracks = memoryTracks();
    tracks.store.write = async () => {
      throw new Error('disk full');
    };
    expect(await saveRuns(storage, tracks.store, [base])).toBe(false);
    expect(storage.data.has(RUN_SUMMARIES_KEY)).toBe(false);
  });

  it('merges saved runs by id, newest end first', async () => {
    const storage = memoryStorage();
    const tracks = memoryTracks();
    await saveRuns(storage, tracks.store, [
      run('a', '2026-12-09T07:30:00.000Z'),
      run('b', '2026-12-10T07:30:00.000Z'),
    ]);
    await saveRuns(storage, tracks.store, [{ ...run('a', '2026-12-11T07:30:00.000Z'), effort: 3 }]);
    const { runs } = loadRuns(storage);
    expect(runs.map((r) => r.id)).toEqual(['a', 'b']);
    expect(runs[0]?.effort).toBe(3);
  });

  it('saveSummaries merges summaries by id without touching tracks', () => {
    const storage = memoryStorage();
    expect(saveSummaries(storage, [summarize(base)])).toBe(true);
    expect(saveSummaries(storage, [{ ...summarize(base), effort: 2 }])).toBe(true);
    expect(loadRuns(storage).runs.map((r) => r.effort)).toEqual([2]);
  });

  it('drops summaries that fail validation and counts them', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const good = summarize(run('b', '2026-12-10T07:30:00.000Z'));
    const storage = memoryStorage({ [RUN_SUMMARIES_KEY]: JSON.stringify([{ id: 'a' }, good]) });
    const loaded = loadRuns(storage);
    expect(loaded.runs.map((r) => r.id)).toEqual(['b']);
    expect(loaded.dropped).toBe(1);
    expect(warn).toHaveBeenCalled();
  });

  it('deletes the summary before the track', async () => {
    const storage = memoryStorage();
    const tracks = memoryTracks();
    await saveRuns(storage, tracks.store, [
      run('a', '2026-12-09T07:30:00.000Z'),
      run('b', '2026-12-10T07:30:00.000Z'),
    ]);
    tracks.store.remove = async () => {
      throw new Error('io');
    };
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await deleteRuns(storage, tracks.store, ['a'])).toBe(false);
    expect(loadRuns(storage).runs.map((r) => r.id)).toEqual(['b']);
  });

  it('deleteRuns reports false when the web store cannot remove a track', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const storage = memoryStorage();
    const tracks = webTrackStore({ ...storage, removeItem: () => false, keys: () => [] });
    await saveRuns(storage, tracks, [run('a', '2026-12-09T07:30:00.000Z')]);
    expect(await deleteRuns(storage, tracks, ['a'])).toBe(false);
    expect(loadRuns(storage).runs).toEqual([]);
  });

  it('deleteRuns removes the summary and the track', async () => {
    const storage = memoryStorage();
    const tracks = memoryTracks();
    await saveRuns(storage, tracks.store, [
      run('a', '2026-12-09T07:30:00.000Z'),
      run('b', '2026-12-10T07:30:00.000Z'),
    ]);
    expect(await deleteRuns(storage, tracks.store, ['a'])).toBe(true);
    expect(tracks.files.has('a')).toBe(false);
    expect(tracks.files.has('b')).toBe(true);
    expect(loadRuns(storage).runs.map((r) => r.id)).toEqual(['b']);
  });

  it('loads a valid track and refuses an invalid one', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const tracks = memoryTracks();
    expect(await loadTrack(tracks.store, 'none')).toBeUndefined();
    tracks.files.set('ok', JSON.stringify(base.track));
    expect(await loadTrack(tracks.store, 'ok')).toEqual(base.track);
    const [first, second] = base.track;
    tracks.files.set(
      'bad',
      JSON.stringify([
        { ...second, d: 500 },
        { ...first, d: 100 },
      ]),
    );
    expect(await loadTrack(tracks.store, 'bad')).toBeUndefined();
    tracks.files.set('junk', 'nope');
    expect(await loadTrack(tracks.store, 'junk')).toBeUndefined();
  });

  describe.each([
    ['bad JSON', 'nope'],
    ['not a list', '{"a":1}'],
  ])('with an unreadable summary list (%s)', (_name, index) => {
    const setup = () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      return { storage: memoryStorage({ [RUN_SUMMARIES_KEY]: index }), tracks: memoryTracks() };
    };

    it('reports it unreadable', () => {
      expect(loadRuns(setup().storage)).toEqual({ runs: [], dropped: 0, indexReadable: false });
    });

    it('refuses every write and leaves it as it was', async () => {
      const { storage, tracks } = setup();
      expect(await saveRuns(storage, tracks.store, [base])).toBe(false);
      expect(saveSummaries(storage, [summarize(base)])).toBe(false);
      expect(await deleteRuns(storage, tracks.store, [base.id])).toBe(false);
      expect(storage.data.get(RUN_SUMMARIES_KEY)).toBe(index);
      expect(tracks.files.size).toBe(0);
    });
  });
});

describe('sweepTracks', () => {
  const loadedStorage = (entries: Record<string, string> = {}) => ({
    ...memoryStorage(entries),
    loaded: () => true,
  });
  const withTracks = (ids: string[]) => {
    const tracks = memoryTracks();
    for (const id of ids) tracks.files.set(id, '[]');
    return tracks;
  };

  it('removes tracks without a summary', async () => {
    const storage = loadedStorage({
      [RUN_SUMMARIES_KEY]: JSON.stringify([summarize(run('a', base.end))]),
    });
    const tracks = withTracks(['a', 'b']);
    expect(await sweepTracks(storage, tracks.store)).toBe(1);
    expect([...tracks.files.keys()]).toEqual(['a']);
  });

  it('keeps every track when the summary list is unreadable', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const storage = loadedStorage({ [RUN_SUMMARIES_KEY]: 'not json' });
    const tracks = withTracks(['a', 'b']);
    expect(await sweepTracks(storage, tracks.store)).toBe(0);
    expect([...tracks.files.keys()]).toEqual(['a', 'b']);
  });

  it('keeps every track when a summary was dropped', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const storage = loadedStorage({
      [RUN_SUMMARIES_KEY]: JSON.stringify([summarize(run('a', base.end)), { id: 'b' }]),
    });
    const tracks = withTracks(['a', 'b', 'c']);
    expect(await sweepTracks(storage, tracks.store)).toBe(0);
    expect([...tracks.files.keys()]).toEqual(['a', 'b', 'c']);
  });

  it('keeps every track while a run list is set aside', async () => {
    const storage = loadedStorage({ [RUN_SUMMARIES_KEY]: '[]', [RUNS_REJECTED_KEY]: 'not json' });
    const tracks = withTracks(['a']);
    expect(await sweepTracks(storage, tracks.store)).toBe(0);
    expect([...tracks.files.keys()]).toEqual(['a']);
  });

  it('goes on when a delete fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const storage = loadedStorage({ [RUN_SUMMARIES_KEY]: '[]' });
    const tracks = withTracks(['b', 'c']);
    const remove = tracks.store.remove;
    tracks.store.remove = async (id) => {
      if (id === 'b') throw new Error('io');
      await remove(id);
    };
    expect(await sweepTracks(storage, tracks.store)).toBe(1);
    expect([...tracks.files.keys()]).toEqual(['b']);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('b'), expect.any(Error));
  });

  it('removes nothing when the tracks cannot be listed', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const tracks = withTracks(['b']);
    tracks.store.list = () => Promise.reject(new Error('io'));
    expect(await sweepTracks(loadedStorage(), tracks.store)).toBe(0);
    expect([...tracks.files.keys()]).toEqual(['b']);
    expect(warn).toHaveBeenCalledWith('Could not check the saved tracks', expect.any(Error));
  });

  it('keeps every track when the stored files could not be read', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const tracks = withTracks(['a', 'b']);
    const storage = { ...memoryStorage(), loaded: () => false };
    expect(await sweepTracks(storage, tracks.store)).toBe(0);
    expect([...tracks.files.keys()]).toEqual(['a', 'b']);
    expect(warn).toHaveBeenCalled();
  });

  it('removes nothing when reading the run list throws', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const tracks = withTracks(['a']);
    const storage = {
      loaded: () => true,
      getItem: (): string | null => {
        throw new TypeError('broken');
      },
    };
    expect(await sweepTracks(storage, tracks.store)).toBe(0);
    expect([...tracks.files.keys()]).toEqual(['a']);
    expect(warn).toHaveBeenCalledWith('Could not check the saved tracks', expect.any(TypeError));
  });
});
