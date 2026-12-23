import { checkRunRecord, summarize } from '@plansays/engine';
import type { RunRecord } from '@plansays/engine';
import { afterEach, describe, expect, it, vi } from 'vitest';
import runJson from '../test/fixtures/run.json';
import { RUNS_REJECTED_KEY, RUN_SUMMARIES_KEY, loadRuns, loadTrack, sweepTracks } from './runStore';
import type { TrackStore } from './trackStore';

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
  it('loads the stored summaries newest end first', () => {
    const [a, b] = [run('a', '2026-12-09T07:30:00.000Z'), run('b', '2026-12-10T07:30:00.000Z')];
    const storage = memoryStorage({ [RUN_SUMMARIES_KEY]: JSON.stringify([a, b].map(summarize)) });
    expect(loadRuns(storage)).toEqual({
      runs: [summarize(b), summarize(a)],
      dropped: 0,
      indexReadable: true,
    });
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
    it('reports it unreadable', () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      const storage = memoryStorage({ [RUN_SUMMARIES_KEY]: index });
      expect(loadRuns(storage)).toEqual({ runs: [], dropped: 0, indexReadable: false });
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
