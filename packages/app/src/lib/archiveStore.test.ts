import { logSession } from '@openrun/engine';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fixturePlans } from '../test/plans';
import {
  ARCHIVE_KEY,
  ARCHIVE_REJECTED_KEY,
  archiveKey,
  archivePlan,
  loadArchive,
  loadArchived,
  setArchivedResult,
} from './archiveStore';
import type { ArchivedPlan } from './archiveStore';
import { REJECTED_KEY } from './planStore';

const memoryStorage = (entries: Record<string, string> = {}) => {
  const data = new Map(Object.entries(entries));
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => {
      data.set(k, v);
      return true;
    },
    removeItem: (k: string) => void data.delete(k),
  };
};

const plan = fixturePlans.benchmark;
const entry = (id: string, archivedAt: string): ArchivedPlan => ({
  id,
  plan,
  history: [],
  outcome: 'completed',
  archivedAt,
});

afterEach(() => vi.restoreAllMocks());

describe('archive store', () => {
  it('archives a plan and loads it back', () => {
    const storage = memoryStorage();
    const e: ArchivedPlan = {
      ...entry('a', '2026-12-10T07:00:00.000Z'),
      raceResult: { distanceM: 10000, timeS: 3000, date: '2026-12-09' },
    };
    expect(archivePlan(storage, e)).toBe(true);
    expect(loadArchive(storage)).toEqual({ entries: [e], dropped: 0 });
    expect(loadArchived(storage, 'a')).toEqual(e);
    expect(loadArchived(storage, 'zzz')).toBeUndefined();
  });

  it('lists the newest archived plan first', () => {
    const storage = memoryStorage();
    archivePlan(storage, entry('a', '2026-12-09T07:00:00.000Z'));
    archivePlan(storage, entry('b', '2026-12-10T07:00:00.000Z'));
    expect(loadArchive(storage).entries.map((e) => e.id)).toEqual(['b', 'a']);
    expect(JSON.parse(storage.data.get(ARCHIVE_KEY) ?? '')).toEqual(['b', 'a']);
  });

  it('keeps the history and the logged sessions of a plan', () => {
    const storage = memoryStorage();
    const run = plan.weeks.flatMap((w) => w.sessions).find((s) => s.kind === 'run');
    if (run === undefined) throw new Error('no run');
    const logged = logSession(
      plan,
      { sessionId: run.id, date: run.date, status: 'done', where: 'outdoors' },
      run.date,
    );
    const change = {
      id: 'h1',
      label: 'Ease off',
      appliedAt: '2026-12-01T07:00:00.000Z',
      before: plan,
    };
    const e: ArchivedPlan = {
      ...entry('a', '2026-12-10T07:00:00.000Z'),
      plan: logged,
      history: [change],
    };
    archivePlan(storage, e);
    const loaded = loadArchived(storage, 'a');
    expect(loaded?.plan.log).toEqual(logged.log);
    expect(loaded?.history).toEqual([change]);
  });

  it('archiving the same id twice keeps one entry', () => {
    const storage = memoryStorage();
    archivePlan(storage, entry('a', '2026-12-09T07:00:00.000Z'));
    archivePlan(storage, { ...entry('a', '2026-12-09T07:00:00.000Z'), outcome: 'abandoned' });
    expect(JSON.parse(storage.data.get(ARCHIVE_KEY) ?? '')).toEqual(['a']);
    const { entries } = loadArchive(storage);
    expect(entries).toHaveLength(1);
    expect(entries[0]?.outcome).toBe('abandoned');
  });

  it('an unreadable entry costs only itself', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const storage = memoryStorage();
    archivePlan(storage, entry('a', '2026-12-09T07:00:00.000Z'));
    archivePlan(storage, entry('b', '2026-12-10T07:00:00.000Z'));
    storage.data.set(archiveKey('a'), '{"id":"a"');
    expect(loadArchive(storage)).toEqual({
      entries: [entry('b', '2026-12-10T07:00:00.000Z')],
      dropped: 1,
    });
  });

  it('drops an entry whose plan fails the checks', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const storage = memoryStorage();
    archivePlan(storage, entry('a', '2026-12-09T07:00:00.000Z'));
    const broken = { ...entry('a', '2026-12-09T07:00:00.000Z'), plan: { ...plan, weeks: [] } };
    storage.data.set(archiveKey('a'), JSON.stringify(broken));
    expect(loadArchive(storage)).toEqual({ entries: [], dropped: 1 });
  });

  it('an unreadable index loads nothing; archiving keeps a copy of it and starts a new one', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const storage = memoryStorage({ [ARCHIVE_KEY]: 'not json' });
    expect(loadArchive(storage)).toEqual({ entries: [], dropped: 0 });
    const e = entry('a', '2026-12-09T07:00:00.000Z');
    expect(archivePlan(storage, e)).toBe(true);
    expect(storage.data.get(ARCHIVE_REJECTED_KEY)).toBe('not json');
    expect(loadArchive(storage)).toEqual({ entries: [e], dropped: 0 });
  });

  it('an unreadable index whose copy cannot be kept is left alone', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const storage = memoryStorage({ [ARCHIVE_KEY]: 'not json' });
    storage.setItem = (k: string, v: string) => {
      if (k === ARCHIVE_REJECTED_KEY) return false;
      storage.data.set(k, v);
      return true;
    };
    expect(archivePlan(storage, entry('a', '2026-12-09T07:00:00.000Z'))).toBe(false);
    expect(storage.data.get(ARCHIVE_KEY)).toBe('not json');
  });

  it('sets the race result on an archived plan, keeping the plan', () => {
    const storage = memoryStorage();
    const e = entry('a', '2026-12-10T07:00:00.000Z');
    archivePlan(storage, e);
    const result = { distanceM: 10000, timeS: 2970, date: '2026-12-09' };
    expect(setArchivedResult(storage, 'a', result)).toBe(true);
    expect(loadArchive(storage).entries).toEqual([{ ...e, raceResult: result }]);
  });

  it('setting the result of a plan not in the archive fails', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const result = { distanceM: 10000, timeS: 2970, date: '2026-12-09' };
    expect(setArchivedResult(memoryStorage(), 'a', result)).toBe(false);
  });

  it('drops an entry whose end is not a date', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const storage = memoryStorage({ [ARCHIVE_KEY]: JSON.stringify(['a']) });
    const bad = { ...entry('a', '2026-12-09T07:00:00.000Z'), end: '2026-13-01' };
    storage.data.set(archiveKey('a'), JSON.stringify(bad));
    expect(loadArchive(storage)).toEqual({ entries: [], dropped: 1 });
  });

  it('the rejected-plan key is never read as an archive entry', () => {
    const storage = memoryStorage({ [REJECTED_KEY]: JSON.stringify(entry('x', '2026-12-09')) });
    expect(loadArchive(storage)).toEqual({ entries: [], dropped: 0 });
    expect(loadArchived(storage, 'rejected')).toBeUndefined();
  });
});
