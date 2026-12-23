import { logSession } from '@plansays/engine';
import type { IsoDate } from '@plansays/engine';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fixturePlans } from '../test/plans';
import {
  ARCHIVE_KEY,
  ARCHIVE_REJECTED_KEY,
  archiveKey,
  archivePlan,
  loadArchive,
  loadArchived,
  loadWholeArchive,
  setArchivedResult,
} from './archiveStore';
import type { ArchivedPlan } from '@plansays/training';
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
    expect(loadArchive(storage)).toEqual({ entries: [e], dropped: 0, indexReadable: true });
    expect(loadArchived(storage, 'a')).toEqual({ kind: 'ok', entry: e });
    expect(loadArchived(storage, 'zzz')).toEqual({ kind: 'missing' });
  });

  it('drops a plan stored under another id than its own', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const storage = memoryStorage({
      [ARCHIVE_KEY]: '["a"]',
      [archiveKey('a')]: JSON.stringify(entry('b', '2026-12-10T07:00:00.000Z')),
    });
    expect(loadArchive(storage)).toEqual({ entries: [], dropped: 1, indexReadable: true });
    expect(loadWholeArchive(storage)).toMatchObject({ entries: [], droppedIds: ['a'] });
    expect(loadArchived(storage, 'a')).toEqual({ kind: 'unreadable' });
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
      note: { kind: 'easeBackIn' as const },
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
    if (loaded.kind !== 'ok') throw new Error('expected the entry');
    expect(loaded.entry.plan.log).toEqual(logged.log);
    expect(loaded.entry.history).toEqual([change]);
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
    expect(loadArchived(storage, 'a')).toEqual({ kind: 'unreadable' });
    expect(loadArchive(storage)).toEqual({
      entries: [entry('b', '2026-12-10T07:00:00.000Z')],
      dropped: 1,
      indexReadable: true,
    });
  });

  it('drops an entry whose plan fails the checks', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const storage = memoryStorage();
    archivePlan(storage, entry('a', '2026-12-09T07:00:00.000Z'));
    const broken = { ...entry('a', '2026-12-09T07:00:00.000Z'), plan: { ...plan, weeks: [] } };
    storage.data.set(archiveKey('a'), JSON.stringify(broken));
    expect(loadArchive(storage)).toEqual({ entries: [], dropped: 1, indexReadable: true });
  });

  it('an unreadable index loads nothing; archiving keeps a copy of it and starts a new one', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const storage = memoryStorage({ [ARCHIVE_KEY]: 'not json' });
    expect(loadArchive(storage)).toEqual({ entries: [], dropped: 0, indexReadable: false });
    const e = entry('a', '2026-12-09T07:00:00.000Z');
    expect(archivePlan(storage, e)).toBe(true);
    expect(storage.data.get(ARCHIVE_REJECTED_KEY)).toBe('not json');
    expect(loadArchive(storage)).toEqual({ entries: [e], dropped: 0, indexReadable: true });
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

  it('refuses a race result on an archived plan that is not a race plan', () => {
    const storage = memoryStorage();
    archivePlan(storage, {
      ...entry('a', '2026-12-10T07:00:00.000Z'),
      plan: fixturePlans.baseOpenEnded,
    });
    const result = { distanceM: 10000, timeS: 2970, date: '2026-12-09' };
    expect(setArchivedResult(storage, 'a', result)).toBe(false);
    expect(loadArchive(storage).entries[0]?.raceResult).toBeUndefined();
  });

  it('loads an archived plan without an unreadable log entry, with a warning', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const storage = memoryStorage({ [ARCHIVE_KEY]: JSON.stringify(['a']) });
    const bad = { sessionId: 'nope', date: '2026-12-14', status: 'done', where: 'outdoors' };
    const e = entry('a', '2026-12-10T07:00:00.000Z');
    storage.data.set(archiveKey('a'), JSON.stringify({ ...e, plan: { ...plan, log: [bad] } }));
    expect(loadWholeArchive(storage).entries).toEqual([e]);
    expect(warn.mock.calls.map((c) => c[0])).toEqual(['Dropped 1 unreadable log entries']);
  });

  it('drops a race result stored on a plan that is not a race plan', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const storage = memoryStorage({ [ARCHIVE_KEY]: JSON.stringify(['a']) });
    const base = { ...entry('a', '2026-12-10T07:00:00.000Z'), plan: fixturePlans.baseOpenEnded };
    const result = { distanceM: 10000, timeS: 2970, date: '2026-12-09' };
    storage.data.set(archiveKey('a'), JSON.stringify({ ...base, raceResult: result }));
    expect(loadArchive(storage).entries).toEqual([base]);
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
    expect(loadArchive(storage)).toEqual({ entries: [], dropped: 1, indexReadable: true });
  });

  it('drops an entry that was archived at a time that is not a date', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const storage = memoryStorage({ [ARCHIVE_KEY]: JSON.stringify(['a']) });
    storage.data.set(archiveKey('a'), JSON.stringify(entry('a', 'soon')));
    expect(loadArchive(storage)).toEqual({ entries: [], dropped: 1, indexReadable: true });
    expect(loadWholeArchive(storage).droppedIds).toEqual(['a']);
  });

  it('loadWholeArchive keeps weeks after the end that loadArchive cuts', () => {
    const storage = memoryStorage();
    const end = plan.weeks[3]?.startDate as IsoDate;
    const ended: ArchivedPlan = { ...entry('a', '2026-12-10T07:00:00.000Z'), end };
    archivePlan(storage, ended);
    const whole = loadWholeArchive(storage);
    expect(whole).toEqual({ entries: [ended], droppedIds: [], indexReadable: true });
    expect(loadArchive(storage).entries[0]?.plan.weeks.length).toBeLessThan(plan.weeks.length);
  });

  it('the rejected-plan key is never read as an archive entry', () => {
    const storage = memoryStorage({ [REJECTED_KEY]: JSON.stringify(entry('x', '2026-12-09')) });
    expect(loadArchive(storage)).toEqual({ entries: [], dropped: 0, indexReadable: true });
    expect(loadArchived(storage, 'rejected')).toEqual({ kind: 'missing' });
  });
});
