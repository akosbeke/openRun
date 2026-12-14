import { checkRunRecord } from '@openrun/engine';
import type { RunRecord } from '@openrun/engine';
import { afterEach, describe, expect, it, vi } from 'vitest';
import runJson from '../test/fixtures/run.json';
import { RUNS_KEY, deleteRuns, loadRuns, runKey, saveRuns } from './runStore';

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
  it('saves a run and loads it back', () => {
    const storage = memoryStorage();
    expect(saveRuns(storage, [base])).toBe(true);
    expect(loadRuns(storage)).toEqual({ runs: [base], dropped: 0, indexReadable: true });
  });

  it('lists runs newest first', () => {
    const storage = memoryStorage();
    const older = run('a', '2026-12-09T07:30:00.000Z');
    const newer = run('b', '2026-12-10T07:30:00.000Z');
    saveRuns(storage, [older, newer]);
    expect(loadRuns(storage).runs.map((r) => r.id)).toEqual(['b', 'a']);
  });

  it('saving the same id again replaces it', () => {
    const storage = memoryStorage();
    saveRuns(storage, [base]);
    saveRuns(storage, [{ ...base, effort: 3 }]);
    const { runs } = loadRuns(storage);
    expect(runs).toHaveLength(1);
    expect(runs[0]?.effort).toBe(3);
  });

  it('drops a corrupt run with a warning and loads the rest', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const storage = memoryStorage();
    saveRuns(storage, [run('a', '2026-12-09T07:30:00.000Z'), run('b', '2026-12-10T07:30:00.000Z')]);
    storage.data.set(runKey('a'), '{"id":"a"}');
    const loaded = loadRuns(storage);
    expect(loaded.runs.map((r) => r.id)).toEqual(['b']);
    expect(loaded.dropped).toBe(1);
    expect(warn).toHaveBeenCalled();
  });

  it('drops an index entry whose run is missing', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const storage = memoryStorage();
    saveRuns(storage, [base]);
    storage.data.delete(runKey(base.id));
    expect(loadRuns(storage)).toEqual({ runs: [], dropped: 1, indexReadable: true });
    expect(warn).toHaveBeenCalled();
  });

  it('deleteRuns reports a record it could not remove, after updating the index', () => {
    const storage = memoryStorage();
    saveRuns(storage, [run('a', '2026-12-10T07:30:00.000Z'), run('b', '2026-12-11T07:30:00.000Z')]);
    storage.removeItem = (k: string) => k !== runKey('a') && storage.data.delete(k);
    expect(deleteRuns(storage, ['a', 'b'])).toBe(false);
    expect(JSON.parse(storage.data.get(RUNS_KEY) ?? 'null')).toEqual([]);
    expect(storage.data.has(runKey('b'))).toBe(false);
  });

  it('deleteRuns removes the run and its index entry', () => {
    const storage = memoryStorage();
    saveRuns(storage, [run('a', '2026-12-09T07:30:00.000Z'), run('b', '2026-12-10T07:30:00.000Z')]);
    expect(deleteRuns(storage, ['a'])).toBe(true);
    expect(storage.data.has(runKey('a'))).toBe(false);
    expect(JSON.parse(storage.data.get(RUNS_KEY) as string)).toEqual(['b']);
    expect(loadRuns(storage).runs.map((r) => r.id)).toEqual(['b']);
  });

  describe.each([
    ['bad JSON', 'nope'],
    ['not a list of ids', '{"a":1}'],
  ])('with an unreadable index (%s)', (_name, index) => {
    const setup = () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      const storage = memoryStorage({ [RUNS_KEY]: index });
      storage.data.set(runKey(base.id), JSON.stringify(base));
      return storage;
    };

    it('reports an unreadable index', () => {
      expect(loadRuns(setup())).toEqual({ runs: [], dropped: 0, indexReadable: false });
    });

    it('refuses to save over an unreadable index and leaves it as it was', () => {
      const storage = setup();
      expect(saveRuns(storage, [run('x', '2026-12-10T07:30:00.000Z')])).toBe(false);
      expect(storage.data.get(RUNS_KEY)).toBe(index);
      expect(storage.data.has(runKey('x'))).toBe(false);
    });

    it('refuses to delete with an unreadable index', () => {
      const storage = setup();
      expect(deleteRuns(storage, [base.id])).toBe(false);
      expect(storage.data.get(RUNS_KEY)).toBe(index);
      expect(storage.data.has(runKey(base.id))).toBe(true);
    });
  });
});
