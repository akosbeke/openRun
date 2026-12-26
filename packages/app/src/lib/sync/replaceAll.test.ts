import type { IsoDate, TrackPoint } from '@plansays/engine';
import type { TrainingDocument } from '@plansays/training';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { chainOf } from '../export/collect';
import type { ExportTraining } from '../export/collect';
import exampleJson from '../export/example-export.json';
import { readRestoreFile } from '../restore/read';
import type { RestoreFile } from '../restore/read';
import type { KeyChanges } from '../restore/merge';
import { documentKeys } from './documentKeys';
import { SYNC_KEY } from './state';
import type { SyncState } from './types';

const today = '2026-12-16' as IsoDate;
const PLAN = 'plansays.plan';
const UNIT = 'plansays.unit';
const THEME = 'plansays.theme';
const ARCHIVE = 'plansays.archive';
const FORMAT = 'plansays.format';
const trackKey = (id: string) => `plansays.track.${id}`;

const { snapshot } = readRestoreFile(JSON.stringify(exampleJson), today) as RestoreFile;
const doc: TrainingDocument = {
  chain: chainOf(snapshot.training as ExportTraining),
  pastPlans: snapshot.pastPlans,
  fitness: snapshot.fitness,
  runs: snapshot.runs,
  activities: snapshot.activities,
  unit: 'mi',
  hr: snapshot.settings.heartRate,
};
const runId = doc.runs[0]?.id ?? '';
const track = [{ t: 0, lat: 52.5, lon: 13.4 }] as unknown as TrackPoint[];

const syncState = (version: number): SyncState => ({
  connection: { address: 'https://run.example.com', account: 'a', generation: 'gen-1' },
  confirmed: { version, doc },
  queue: [],
});

const stored = () => ({ ...localStorage }) as Record<string, string>;

function seed(): void {
  for (const [key, value] of documentKeys(doc)) localStorage.setItem(key, value);
  localStorage.setItem(THEME, 'dark');
  localStorage.setItem(FORMAT, '7');
  localStorage.setItem(trackKey(runId), 'old track');
  localStorage.setItem(trackKey('gone'), 'gone track');
}

// A hold outlives a replacement that worked, so each test is a fresh launch
async function launch() {
  vi.resetModules();
  const storage = await import('../storage');
  const { replaceAll } = await import('./replaceAll');
  const restart = vi.fn();
  return { storage, replaceAll, restart };
}

beforeEach(() => {
  localStorage.clear();
  seed();
});

describe('replaceAll', () => {
  it('a document without a plan removes the stored plan', async () => {
    const { replaceAll, restart } = await launch();
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { chain, unit, ...noPlan } = doc;

    await replaceAll(noPlan, new Map(), () => syncState(4), { restart });

    expect(localStorage.getItem(PLAN)).toBeNull();
    expect(localStorage.getItem(UNIT)).toBeNull();
    expect(localStorage.getItem(THEME)).toBe('dark');
    expect(localStorage.getItem(FORMAT)).toBe('7');
    expect(restart).toHaveBeenCalledTimes(1);
  });

  it('writes the start times the server has, and removes them when it has none', async () => {
    const startTimes = { '2026-12-16-race-1': '09:15' };
    const first = await launch();
    await first.replaceAll({ ...doc, startTimes }, new Map(), () => syncState(4), first);
    expect(JSON.parse(localStorage.getItem('plansays.startTimes') ?? '')).toEqual(startTimes);

    const second = await launch();
    await second.replaceAll(doc, new Map(), () => syncState(5), second);
    expect(localStorage.getItem('plansays.startTimes')).toBeNull();
  });

  it("replaceAll removes past plans the server doesn't have", async () => {
    const { replaceAll, restart } = await launch();
    const [kept, ...gone] = doc.pastPlans;
    if (kept === undefined || gone.length === 0) throw new Error('the example has past plans');

    await replaceAll({ ...doc, pastPlans: [kept] }, new Map(), () => syncState(4), { restart });

    expect(JSON.parse(localStorage.getItem(ARCHIVE) ?? '')).toEqual([kept.id]);
    expect(localStorage.getItem(`${ARCHIVE}.${kept.id}`)).not.toBeNull();
    for (const { id } of gone) expect(localStorage.getItem(`${ARCHIVE}.${id}`)).toBeNull();
  });

  it('replaceAll writes the sync state in the same commit', async () => {
    const { storage, replaceAll, restart } = await launch();
    const commits: KeyChanges[] = [];
    const hold = () => {
      const h = storage.holdStorage();
      return {
        ...h,
        commit(changes: KeyChanges) {
          commits.push(changes);
          return h.commit(changes);
        },
      };
    };
    let state = syncState(4);

    const replaced = replaceAll(doc, new Map([[runId, track]]), () => state, { hold, restart });
    // A change queued while the tracks are written
    state = syncState(5);
    await replaced;

    expect(commits).toHaveLength(1);
    expect(localStorage.getItem(FORMAT)).toBe('7');
    expect(commits[0]?.set.get(SYNC_KEY)).toBe(JSON.stringify(syncState(5)));
    expect(commits[0]?.set.get(PLAN)).toBe(documentKeys(doc).get(PLAN));
    expect(localStorage.getItem(SYNC_KEY)).toBe(JSON.stringify(syncState(5)));
  });

  it('a runner who disconnected meanwhile gets the training without a sync state', async () => {
    localStorage.setItem(SYNC_KEY, JSON.stringify(syncState(3)));
    const { replaceAll, restart } = await launch();

    await replaceAll(doc, new Map(), () => undefined, { restart });

    expect(localStorage.getItem(SYNC_KEY)).toBeNull();
    expect(localStorage.getItem(PLAN)).toBe(documentKeys(doc).get(PLAN));
    expect(restart).toHaveBeenCalledTimes(1);
  });

  it('removes the tracks of runs not in the document and writes the new ones', async () => {
    const { replaceAll, restart } = await launch();

    await replaceAll(doc, new Map([[runId, track]]), () => syncState(4), { restart });

    expect(localStorage.getItem(trackKey(runId))).toBe(JSON.stringify(track));
    expect(localStorage.getItem(trackKey('gone'))).toBeNull();
  });

  it('removes a fixed training key even when the stored key list misses it', async () => {
    const { storage, replaceAll, restart } = await launch();
    const commits: KeyChanges[] = [];
    const hold = () => {
      const h = storage.holdStorage();
      return { ...h, commit: (c: KeyChanges) => (commits.push(c), h.commit(c)) };
    };
    localStorage.removeItem(UNIT);
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { chain, unit, ...noPlan } = doc;

    await replaceAll(noPlan, new Map(), () => syncState(4), { hold, restart });

    expect(commits[0]?.remove).toEqual(
      expect.arrayContaining([PLAN, UNIT, 'plansays.plan.rejected']),
    );
  });

  it('a failed commit leaves the track of a run not in the document alone', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { storage, replaceAll, restart } = await launch();
    const removed: string[] = [];
    const hold = () => {
      const h = storage.holdStorage();
      return {
        ...h,
        tracks: {
          ...h.tracks,
          remove: (id: string) => (removed.push(id), h.tracks.remove(id)),
        },
        commit: () => Promise.reject(new Error('disk full')),
      };
    };

    await expect(replaceAll(doc, new Map(), () => syncState(4), { hold, restart })).rejects.toThrow(
      'disk full',
    );

    expect(removed).toEqual([]);
    expect(localStorage.getItem(trackKey('gone'))).toBe('gone track');
    vi.mocked(console.error).mockRestore();
  });

  it('restarts after the commit even when the tracks cannot be listed for the sweep', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { storage, replaceAll, restart } = await launch();
    const hold = () => {
      const h = storage.holdStorage();
      return {
        ...h,
        tracks: { ...h.tracks, list: () => Promise.reject(new Error('disk gone')) },
      };
    };

    await replaceAll(doc, new Map(), () => syncState(4), { hold, restart });

    expect(restart).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalledWith(
      'Could not remove the tracks left behind after replacing the training.',
      'Error',
    );
    error.mockRestore();
  });

  it('a failed commit releases the hold and changes nothing', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { storage, replaceAll, restart } = await launch();
    const hold = () => ({
      ...storage.holdStorage(),
      commit: () => Promise.reject(new Error('disk full')),
    });
    const before = stored();
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { chain, unit, ...noPlan } = doc;

    await expect(
      replaceAll(noPlan, new Map([[runId, track]]), () => syncState(4), { hold, restart }),
    ).rejects.toThrow('disk full');

    expect(stored()).toEqual(before);
    expect(storage.storageHeld()).toBe(false);
    expect(restart).not.toHaveBeenCalled();
    vi.mocked(console.error).mockRestore();
  });
});
