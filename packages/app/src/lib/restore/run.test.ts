import { summarize } from '@plansays/engine';
import type { RunRecord } from '@plansays/engine';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import runJson from '../../test/fixtures/run.json';
import { localToday } from '../dates';
import exampleJson from '../export/example-export.json';
import type { RestoreFile } from './read';

const native = vi.hoisted(() => ({ on: false }));
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => native.on },
  registerPlugin: () => ({}),
}));

// Files by path, as in the iOS library folder
const files = vi.hoisted(() => new Map<string, string>());
const fs = vi.hoisted(() => ({
  readFile: vi.fn(async ({ path }: { path: string }) => {
    const data = files.get(path);
    if (data === undefined) {
      throw Object.assign(new Error('no such file'), { code: 'OS-PLUG-FILE-0008' });
    }
    return { data };
  }),
  writeFile: vi.fn(
    async ({ path, data }: { path: string; data: string }) => void files.set(path, data),
  ),
  deleteFile: vi.fn(async ({ path }: { path: string }) => void files.delete(path)),
  rename: vi.fn(async ({ from, to }: { from: string; to: string }) => {
    files.set(to, files.get(from) ?? '');
    files.delete(from);
  }),
  readdir: vi.fn(async ({ path }: { path: string }) => ({
    files: [...files.keys()]
      .filter((file) => file.startsWith(`${path}/`))
      .map((file) => ({ name: file.slice(path.length + 1) })),
  })),
}));
vi.mock('@capacitor/filesystem', () => ({
  Directory: { Library: 'LIBRARY' },
  Encoding: { UTF8: 'utf8' },
  Filesystem: fs,
}));

const now = new Date(2026, 11, 16, 12);
const today = localToday(now);
const imported = { ...(runJson as RunRecord), id: 'run-imported' };
const SUMMARIES = 'plansays.runSummaries';
const trackKey = (id: string) => `plansays.track.${id}`;
const stored = () => ({ ...localStorage }) as Record<string, string>;

// A hold outlives a restore that worked, so each test is a fresh launch
async function launch() {
  vi.resetModules();
  const storage = await import('../storage');
  await storage.initStorage();
  const { readRestoreFile } = await import('./read');
  const file = readRestoreFile(JSON.stringify(exampleJson), today) as RestoreFile;
  const [tracked] = file.tracks.keys();
  if (tracked === undefined) throw new Error('the example has no track');
  return {
    ...storage,
    ...(await import('./run')),
    ...(await import('../runStore')),
    ...(await import('../export/collect')),
    file,
    tracked,
  };
}

// A run imported here, its track before its summary
async function importRun(app: Awaited<ReturnType<typeof launch>>, record: RunRecord) {
  await app.trackStore().write(record.id, JSON.stringify(record.track));
  const { runs } = app.loadRuns(app.readStorage);
  return app.readWriteStorage.setItem(SUMMARIES, JSON.stringify([...runs, summarize(record)]));
}

// Fails one save of a key, as a full browser does; later ones work, so old values can go back
function failSaveOf(failing: string, errorFor: (value: string) => Error) {
  const setItem = localStorage.setItem.bind(localStorage);
  let failed = false;
  vi.spyOn(localStorage, 'setItem').mockImplementation((key, value) => {
    if (key === failing && !failed) {
      failed = true;
      throw errorFor(value);
    }
    setItem(key, value);
  });
}
const full = () => new DOMException('full', 'QuotaExceededError');

beforeEach(() => {
  native.on = false;
  files.clear();
  // A fresh one, as happy-dom cannot restore a spied localStorage
  vi.stubGlobal('localStorage', new Storage());
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  fs.writeFile.mockReset();
  vi.unstubAllGlobals();
});

describe('previewRestore', () => {
  it('says what a restore would do, writing nothing and holding nothing', async () => {
    const { previewRestore, file, writeStorage } = await launch();
    const summary = await previewRestore(file, now);
    expect(summary).toMatchObject({ plan: { kind: 'restored' }, runsAdded: 2 });
    expect(stored()).toEqual({});
    expect(writeStorage.setItem('plansays.unit', 'mi')).toBe(true);
  });
});

describe('runRestore', () => {
  it('writes tracks before the rest, and keeps other saves out until the restart', async () => {
    const { runRestore, file, readStorage, writeStorage, trackStore, collectExport } =
      await launch();
    const setItem = vi.spyOn(localStorage, 'setItem');
    const restoring = runRestore(file, now);
    expect(writeStorage.setItem('plansays.unit', 'mi')).toBe(false);
    expect(await restoring).toBe('restored');

    const isTrack = setItem.mock.calls.map(([key]) => key.startsWith('plansays.track.'));
    expect(isTrack.slice(0, file.tracks.size)).toEqual([...file.tracks].map(() => true));
    expect(isTrack.slice(file.tracks.size)).not.toContain(true);
    expect(collectExport(readStorage, today).runs).toEqual(file.snapshot.runs);
    expect(collectExport(readStorage, today).training?.plan).toEqual(file.snapshot.training?.plan);
    for (const [id, track] of file.tracks) {
      expect(JSON.parse((await trackStore().read(id)) ?? '')).toEqual(track);
    }
    expect(writeStorage.setItem('plansays.unit', 'mi')).toBe(false);
    await expect(trackStore().write('late', '[]')).rejects.toThrow('on hold');
  });

  it('puts a restore with tracks in place at the next launch on iOS', async () => {
    native.on = true;
    const { runRestore, file } = await launch();
    expect(file.tracks.size).toBeGreaterThan(0);
    expect(await runRestore(file, now)).toBe('restored');

    const { loadRuns, sweepTracks, readStorage, trackStore } = await launch();
    expect(await sweepTracks(readStorage, trackStore())).toBe(0);
    expect(loadRuns(readStorage).runs).toEqual(file.snapshot.runs);
    for (const [id, track] of file.tracks) {
      expect(JSON.parse((await trackStore().read(id)) ?? '')).toEqual(track);
    }
    expect([...files.keys()].filter((path) => path.includes('plansays.restore.'))).toEqual([]);
  });

  it('keeps the track of a run whose unreadable list it replaced at the next launch', async () => {
    const before = await launch();
    await importRun(before, imported);
    localStorage.setItem(SUMMARIES, '{ runs');
    expect(await before.runRestore(before.file, now)).toBe('restored');

    const { sweepTracks, readStorage, trackStore } = await launch();
    expect(await sweepTracks(readStorage, trackStore())).toBe(0);
    expect(await trackStore().read(imported.id)).toBe(JSON.stringify(imported.track));
  });

  it('keeps a run imported after the preview', async () => {
    const app = await launch();
    await app.previewRestore(app.file, now);
    expect(await importRun(app, imported)).toBe(true);
    expect(await app.runRestore(app.file, now)).toBe('restored');
    const ids = app.loadRuns(app.readStorage).runs.map((r) => r.id);
    expect(ids.sort()).toEqual([imported.id, ...app.file.snapshot.runs.map((r) => r.id)].sort());
    expect(await app.trackStore().read(imported.id)).toBe(JSON.stringify(imported.track));
  });

  it('removes the tracks it added when the commit fails, and lets saves through again', async () => {
    const { runRestore, file, writeStorage, trackStore } = await launch();
    localStorage.setItem('plansays.unit', 'km');
    const before = stored();
    failSaveOf(SUMMARIES, full);
    expect(await runRestore(file, now)).toBe('noSpace');
    expect(stored()).toEqual(before);
    expect(writeStorage.setItem('plansays.unit', 'mi')).toBe(true);
    await trackStore().write('later', '[]');
  });

  it('removes the tracks it added when a later track does not fit', async () => {
    const { runRestore, file, tracked } = await launch();
    const [track = []] = file.tracks.values();
    const tracks = new Map([
      [tracked, track],
      ['run-too-big', track],
    ]);
    const [run] = file.snapshot.runs;
    if (run === undefined) throw new Error('the example has no run');
    const runs = [...file.snapshot.runs, { ...run, id: 'run-too-big' }];
    failSaveOf(trackKey('run-too-big'), full);
    expect(await runRestore({ ...file, tracks, snapshot: { ...file.snapshot, runs } }, now)).toBe(
      'noSpace',
    );
    expect(localStorage.setItem).toHaveBeenNthCalledWith(
      1,
      trackKey(tracked),
      JSON.stringify(track),
    );
    expect(stored()).toEqual({});
  });

  it('leaves a track that was already here when it fails', async () => {
    const app = await launch();
    const { runRestore, file, tracked } = app;
    await importRun(app, { ...imported, id: tracked });
    const before = stored();
    expect(before[trackKey(tracked)]).toBe(JSON.stringify(imported.track));
    failSaveOf(SUMMARIES, full);
    expect(await runRestore(file, now)).toBe('noSpace');
    expect(stored()).toEqual(before);
  });

  it('puts back a track without a run that it replaced', async () => {
    const { runRestore, file, tracked } = await launch();
    localStorage.setItem(trackKey(tracked), '[]');
    failSaveOf(SUMMARIES, full);
    expect(await runRestore(file, now)).toBe('noSpace');
    expect(stored()).toEqual({ [trackKey(tracked)]: '[]' });
  });

  it('lets saves through again when an added track cannot be removed', async () => {
    const { runRestore, file, tracked, writeStorage } = await launch();
    failSaveOf(SUMMARIES, full);
    const removeItem = localStorage.removeItem.bind(localStorage);
    vi.spyOn(localStorage, 'removeItem').mockImplementation((key) => {
      if (key === trackKey(tracked)) throw full();
      removeItem(key);
    });
    expect(await runRestore(file, now)).toBe('noSpace');
    expect(Object.keys(stored())).toEqual([trackKey(tracked)]);
    expect(writeStorage.setItem('plansays.unit', 'mi')).toBe(true);
  });

  it('changes nothing when earlier saves cannot be flushed', async () => {
    native.on = true;
    const { runRestore, file, writeStorage, flushStorage } = await launch();
    fs.writeFile.mockRejectedValueOnce(new Error('disk full'));
    writeStorage.setItem('plansays.unit', 'km');
    expect(await runRestore(file, now)).toBe('failed');
    expect(files.size).toBe(0);
    expect(console.error).toHaveBeenCalledExactlyOnceWith(
      'The restore failed.',
      'Not saved to disk: plansays.unit',
    );
    expect(writeStorage.setItem('plansays.unit', 'mi')).toBe(true);
    await flushStorage();
    expect([...files.values()]).toEqual(['mi']);
  });

  it('does not blame space on iOS when a file cannot be written', async () => {
    native.on = true;
    const { runRestore, file } = await launch();
    fs.writeFile.mockImplementation(async ({ path, data }) => {
      if (path.endsWith('.staged')) throw new Error('disk full');
      files.set(path, data);
    });
    expect(await runRestore(file, now)).toBe('failed');
    expect(files.size).toBe(0);
  });

  it('logs no file contents when it fails', async () => {
    const { runRestore, file } = await launch();
    failSaveOf(SUMMARIES, (value) => new TypeError(`cannot store ${value}`));
    expect(await runRestore(file, now)).toBe('failed');
    expect(vi.mocked(console.error).mock.calls).toEqual([['The restore failed.', 'TypeError']]);
    expect(console.warn).not.toHaveBeenCalled();
  });

  it('leaves the hold of another restore in place', async () => {
    const { runRestore, file, holdStorage, writeStorage } = await launch();
    const other = holdStorage();
    expect(await runRestore(file, now)).toBe('failed');
    expect(stored()).toEqual({});
    expect(writeStorage.setItem('plansays.unit', 'mi')).toBe(false);
    other.release();
    expect(writeStorage.setItem('plansays.unit', 'mi')).toBe(true);
  });
});
