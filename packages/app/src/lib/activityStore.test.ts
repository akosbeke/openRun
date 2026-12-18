import type { ActivityRecord } from '@openrun/engine';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ACTIVITIES_KEY, deleteActivities, loadActivities, saveActivities } from './activityStore';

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

const hike = (id: string, end: string, over: Partial<ActivityRecord> = {}): ActivityRecord => ({
  id,
  source: { bundleId: 'com.apple.health.test', app: 'Workout' },
  start: '2026-11-14T08:00:00.000Z',
  end,
  date: '2026-11-14',
  type: 'hike',
  durationS: 3600,
  ...over,
});

afterEach(() => vi.restoreAllMocks());

describe('activityStore', () => {
  it('saves and loads activities newest first', () => {
    const storage = memoryStorage();
    const old = hike('a1', '2026-11-14T09:00:00.000Z');
    const recent = hike('a2', '2026-11-15T09:00:00.000Z');
    expect(saveActivities(storage, [old, recent])).toBe(true);
    expect(loadActivities(storage)).toEqual({
      activities: [recent, old],
      dropped: 0,
      readable: true,
    });
  });

  it('merges by id, the later save wins', () => {
    const storage = memoryStorage();
    saveActivities(storage, [hike('a1', '2026-11-14T09:00:00.000Z')]);
    saveActivities(storage, [hike('a1', '2026-11-14T09:00:00.000Z', { durationS: 1200 })]);
    const { activities } = loadActivities(storage);
    expect(activities).toHaveLength(1);
    expect(activities[0]?.durationS).toBe(1200);
  });

  it('drops an unreadable entry and keeps the rest', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const good = hike('a1', '2026-11-14T09:00:00.000Z');
    const storage = memoryStorage({ [ACTIVITIES_KEY]: JSON.stringify([good, { id: 'bad' }]) });
    expect(loadActivities(storage)).toEqual({ activities: [good], dropped: 1, readable: true });
  });

  it('an unparsable key reads as none, readable false', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const storage = memoryStorage({ [ACTIVITIES_KEY]: '{oops' });
    expect(loadActivities(storage)).toEqual({ activities: [], dropped: 0, readable: false });
    expect(saveActivities(storage, [hike('a1', '2026-11-14T09:00:00.000Z')])).toBe(false);
    expect(storage.data.get(ACTIVITIES_KEY)).toBe('{oops');
  });

  it('deletes by id', () => {
    const storage = memoryStorage();
    const keep = hike('a2', '2026-11-15T09:00:00.000Z');
    saveActivities(storage, [hike('a1', '2026-11-14T09:00:00.000Z'), keep]);
    expect(deleteActivities(storage, ['a1'])).toBe(true);
    expect(loadActivities(storage).activities).toEqual([keep]);
  });
});
