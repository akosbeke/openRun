import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const native = vi.hoisted(() => ({ on: false }));
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => native.on, getPlatform: () => 'ios' },
}));

// Files by path, as in the iOS library folder
const files = vi.hoisted(() => new Map<string, string>());
const fs = vi.hoisted(() => {
  const missing = () => Object.assign(new Error('missing'), { code: 'OS-PLUG-FILE-0008' });
  const read = (path: string) => {
    const data = files.get(path);
    if (data === undefined) throw missing();
    return data;
  };
  return {
    readFile: vi.fn(async ({ path }: { path: string }) => ({ data: read(path) })),
    writeFile: vi.fn(
      async ({ path, data }: { path: string; data: string }) => void files.set(path, data),
    ),
    deleteFile: vi.fn(async ({ path }: { path: string }) => {
      read(path);
      files.delete(path);
    }),
    rename: vi.fn(async ({ from, to }: { from: string; to: string }) => {
      // As iOS does: the target goes first, even when there is nothing to move
      files.delete(to);
      files.set(to, read(from));
      files.delete(from);
    }),
    readdir: vi.fn(async ({ path }: { path: string }) => ({
      files: [...files.keys()]
        .filter((file) => file.startsWith(`${path}/`))
        .map((file) => ({ name: file.slice(path.length + 1) })),
    })),
    mkdir: vi.fn(async () => undefined),
    rmdir: vi.fn(async ({ path }: { path: string; directory: string }) => {
      const inside = [...files.keys()].filter((file) => file.startsWith(`${path}/`));
      if (inside.length === 0) throw missing();
      inside.forEach((file) => files.delete(file));
    }),
  };
});
vi.mock('@capacitor/filesystem', () => ({
  Directory: { Library: 'LIBRARY', Cache: 'CACHE' },
  Encoding: { UTF8: 'utf8' },
  Filesystem: fs,
}));

const plugins = vi.hoisted(() => ({
  reset: vi.fn(async () => undefined),
  setTheme: vi.fn(async () => undefined),
  status: vi.fn(async () => ({ supported: false, authorization: 'notDetermined' })),
  replaceAll: vi.fn(async () => ({ scheduled: [], missing: [] })),
  removeCalendar: vi.fn(async () => undefined),
}));
const keychain = vi.hoisted(() => ({ getKey: vi.fn(async (): Promise<{ key?: string }> => ({})) }));
vi.mock('./sync/serverConnect', () => ({ ServerConnect: keychain }));
vi.mock('@plansays/capacitor-watch', () => ({
  RunImport: { reset: plugins.reset },
  AppSettings: { setTheme: plugins.setTheme },
  WatchScheduler: { status: plugins.status, replaceAll: plugins.replaceAll },
  CalendarSync: { remove: plugins.removeCalendar },
}));

// A fresh module is a fresh launch
async function launch() {
  vi.resetModules();
  const storage = await import('./storage');
  return { ...storage, ...(await storage.initStorage()) };
}

const CHANGES = {
  set: new Map([
    ['openrun.fitness', 'new fitness'],
    ['openrun.plan', 'new plan'],
  ]),
  remove: ['openrun.setupDraft'],
};

beforeEach(() => {
  native.on = false;
  files.clear();
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(() => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe.each([
  ['web', false],
  ['native', true],
])('a hold on %s storage', (_name, on) => {
  beforeEach(() => {
    native.on = on;
  });

  it('refuses every other save until it is released', async () => {
    const { holdStorage, readStorage, trackStore, writeStorage } = await launch();
    writeStorage.setItem('openrun.unit', 'km');
    const earlier = trackStore();
    await earlier.write('a', '[1]');

    const hold = holdStorage();
    expect(writeStorage.setItem('openrun.unit', 'mi')).toBe(false);
    expect(writeStorage.removeItem('openrun.unit')).toBe(false);
    expect(readStorage.getItem('openrun.unit')).toBe('km');
    for (const tracks of [earlier, trackStore()]) {
      await expect(tracks.write('a', '[2]')).rejects.toThrow('on hold');
      await expect(tracks.remove('a')).rejects.toThrow('on hold');
      expect(await tracks.read('a')).toBe('[1]');
      expect(await tracks.list()).toEqual(['a']);
    }

    hold.release();
    expect(writeStorage.setItem('openrun.unit', 'mi')).toBe(true);
    expect(writeStorage.removeItem('openrun.unit')).toBe(true);
    await earlier.write('a', '[2]');
    expect(await trackStore().read('a')).toBe('[2]');
    await trackStore().remove('a');
    expect(await earlier.list()).toEqual([]);
  });

  it('still writes and removes tracks of its own', async () => {
    const { holdStorage, trackStore } = await launch();
    const hold = holdStorage();
    await hold.tracks.write('a', '[1]');
    expect(await trackStore().read('a')).toBe('[1]');
    await hold.tracks.remove('a');
    expect(await trackStore().list()).toEqual([]);
  });

  it('allows one hold at a time, and an old hold cannot release a new one', async () => {
    const { holdStorage, writeStorage } = await launch();
    const first = holdStorage();
    expect(() => holdStorage()).toThrow('already on hold');
    first.release();
    const second = holdStorage();
    first.release();
    expect(writeStorage.setItem('openrun.unit', 'mi')).toBe(false);
    second.release();
    expect(writeStorage.setItem('openrun.unit', 'mi')).toBe(true);
  });
});

describe('web commit', () => {
  const OLD = { 'openrun.plan': 'old plan', 'openrun.setupDraft': 'draft', 'openrun.unit': 'km' };
  beforeEach(() => {
    for (const [key, value] of Object.entries(OLD)) localStorage.setItem(key, value);
  });

  it('sets and removes the keys', async () => {
    const { holdStorage, restored } = await launch();
    expect(restored).toBe(false);
    await holdStorage().commit(CHANGES);
    expect({ ...localStorage }).toEqual({
      'openrun.plan': 'new plan',
      'openrun.fitness': 'new fitness',
      'openrun.unit': 'km',
    });
  });

  const full = new DOMException('full', 'QuotaExceededError');
  const unexpected = new Error('unexpected');
  it.each([
    ['the browser is out of space', 1, full],
    ['the browser is out of space', 2, full],
    ['the browser is out of space', 3, full],
    ['any other error is thrown', 1, unexpected],
    ['any other error is thrown', 2, unexpected],
    ['any other error is thrown', 3, unexpected],
  ])('keeps every old value when %s at write %i', async (_case, failing, failure) => {
    const { holdStorage } = await launch();
    const changes = { ...CHANGES, set: new Map([...CHANGES.set, ['openrun.runSummaries', '[]']]) };
    const setItem = localStorage.setItem.bind(localStorage);
    let calls = 0;
    vi.spyOn(localStorage, 'setItem').mockImplementation((key, value) => {
      if (++calls === failing) throw failure;
      setItem(key, value);
    });
    await expect(holdStorage().commit(changes)).rejects.toBe(failure);
    expect(calls).toBeGreaterThan(failing);
    vi.restoreAllMocks();
    expect({ ...localStorage }).toEqual(OLD);
  });

  it('rejects with the first error when the old values cannot be put back', async () => {
    const { holdStorage } = await launch();
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const failure = new DOMException('full', 'QuotaExceededError');
    vi.spyOn(localStorage, 'setItem')
      .mockImplementationOnce(() => {
        throw failure;
      })
      .mockImplementation(() => {
        throw new Error('still full');
      });
    await expect(holdStorage().commit(CHANGES)).rejects.toBe(failure);
    expect(error).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(error.mock.calls)).not.toContain('old plan');
  });
});

describe('native commit', () => {
  beforeEach(() => {
    native.on = true;
    files.set('openrun/openrun.plan.json', 'old plan');
    files.set('openrun/openrun.setupDraft.json', 'draft');
  });

  it('keeps the old values until the next launch, which completes the restore', async () => {
    const before = await launch();
    expect(before.restored).toBe(false);
    await before.holdStorage().commit(CHANGES);
    expect(before.readStorage.getItem('openrun.plan')).toBe('old plan');

    const after = await launch();
    expect(after.restored).toBe(true);
    expect(after.readStorage.getItem('openrun.plan')).toBe('new plan');
    expect(after.readStorage.getItem('openrun.fitness')).toBe('new fitness');
    expect(after.readStorage.getItem('openrun.setupDraft')).toBeNull();
    expect((await launch()).restored).toBe(false);
  });

  it('opens read-only when a restore cannot be finished, and finishes it at the next launch', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await (await launch()).holdStorage().commit(CHANGES);
    fs.rename.mockRejectedValueOnce(new Error('io'));

    const stuck = await launch();
    expect(stuck.restored).toBe(false);
    expect(stuck.readStorage.loaded()).toBe(false);
    expect(stuck.writeStorage.setItem('openrun.plan', 'later')).toBe(false);
    expect(error).toHaveBeenCalledTimes(1);
    // A new restore would drop the marker of the half-finished one
    await expect(stuck.holdStorage().commit(CHANGES)).rejects.toThrow('could not be read');

    const next = await launch();
    expect(next.restored).toBe(true);
    expect(next.readStorage.getItem('openrun.plan')).toBe('new plan');
  });
});

describe('a delete at launch on native storage', () => {
  const MARKER = 'openrun-delete';
  const CLEAR_PENDING = 'openrun/openrun.watch.clearPending.json';
  let error: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    native.on = true;
    files.set('openrun/openrun.plan.json', 'old plan');
    files.set('openrun/openrun.plan.rejected.json', 'damaged');
    files.set('openrun-tracks/a.json', '[1]');
    files.set('openrun-export/openrun.json', '{}');
  });

  it('deletes everything at the launch after a delete was asked for', async () => {
    files.set(MARKER, 'delete');
    const { readStorage, writeStorage, trackStore, wiped } = await launch();
    expect(wiped).toBe('done');
    expect(readStorage.getItem('openrun.plan')).toBeNull();
    expect(await trackStore().list()).toEqual([]);
    expect([...files.keys()]).toEqual([]);
    expect(plugins.reset).toHaveBeenCalledTimes(1);
    expect(plugins.setTheme).toHaveBeenCalledExactlyOnceWith({ theme: 'system' });
    expect(fs.rmdir.mock.calls.map(([{ path, directory }]) => [path, directory])).toEqual([
      ['openrun', 'LIBRARY'],
      ['openrun-tracks', 'LIBRARY'],
      ['openrun-export', 'CACHE'],
    ]);
    expect(writeStorage.setItem('openrun.unit', 'mi')).toBe(true);
    expect((await launch()).wiped).toBeUndefined();
    expect(error).not.toHaveBeenCalled();
  });

  it('wins over a restore that waits to be finished', async () => {
    await (await launch()).holdStorage().commit(CHANGES);
    files.set(MARKER, 'delete');
    const { restored, wiped } = await launch();
    expect({ restored, wiped }).toEqual({ restored: false, wiped: 'done' });
    expect([...files.keys()]).toEqual([]);
  });

  it.each(['del', ''])('ignores a marker that was not written whole: "%s"', async (half) => {
    files.set(MARKER, half);
    const { readStorage, wiped } = await launch();
    expect(wiped).toBeUndefined();
    expect(readStorage.getItem('openrun.plan')).toBe('old plan');
    expect(plugins.reset).not.toHaveBeenCalled();
  });

  it('finishes a delete that the device marked', async () => {
    const { capacitorWipeDevice } = await import('./wipe/device');
    await capacitorWipeDevice().mark();
    expect((await launch()).wiped).toBe('done');
    expect(plugins.removeCalendar).toHaveBeenCalledTimes(1);
    expect([...files.keys()]).toEqual([]);
  });

  it('takes a mark back, also when there is none', async () => {
    const { capacitorWipeDevice } = await import('./wipe/device');
    const device = capacitorWipeDevice();
    await device.mark();
    await device.unmark();
    await device.unmark();
    expect(files.has(MARKER)).toBe(false);
  });

  it('shows and saves nothing when a folder stays, and finishes at the next launch', async () => {
    files.set(MARKER, 'delete');
    fs.rmdir.mockRejectedValueOnce(new Error('old plan'));
    const { holdStorage, readStorage, writeStorage, trackStore, wiped } = await launch();
    expect(wiped).toBe('failed');
    expect(readStorage.getItem('openrun.plan')).toBeNull();
    expect(readStorage.loaded()).toBe(false);
    expect(writeStorage.setItem('openrun.plan', 'new')).toBe(false);
    for (const tracks of [trackStore(), holdStorage().tracks]) {
      expect(await tracks.list()).toEqual([]);
      expect(await tracks.read('a')).toBeUndefined();
      await expect(tracks.write('b', '[2]')).rejects.toThrow();
      await expect(tracks.remove('a')).rejects.toThrow();
    }
    expect(files.get('openrun-tracks/a.json')).toBe('[1]');
    expect(files.has('openrun-tracks/b.json')).toBe(false);
    expect(error.mock.calls).toEqual([
      ['Could not finish deleting the data (removeFolders): Error'],
    ]);

    expect((await launch()).wiped).toBe('done');
    expect([...files.keys()]).toEqual([]);
  });

  it.each([0, 1, 2])('finishes after a stop at folder %i', async (done) => {
    files.set(MARKER, 'delete');
    const rmdir = fs.rmdir.getMockImplementation();
    if (!rmdir) throw new Error('no fake rmdir');
    for (let i = 0; i < done; i++) fs.rmdir.mockImplementationOnce(rmdir);
    fs.rmdir.mockRejectedValueOnce(new Error('io'));
    expect((await launch()).wiped).toBe('failed');
    expect(files.has(MARKER)).toBe(true);
    expect((await launch()).wiped).toBe('done');
    expect([...files.keys()]).toEqual([]);
  });

  it('finishes after a stop at the marker', async () => {
    files.set(MARKER, 'delete');
    fs.deleteFile.mockRejectedValueOnce(new Error('io'));
    expect((await launch()).wiped).toBe('failed');
    expect((await launch()).wiped).toBe('done');
    expect([...files.keys()]).toEqual([]);
  });

  it('shows nothing and leaves a restore waiting when the marker cannot be read', async () => {
    await (await launch()).holdStorage().commit(CHANGES);
    files.set(MARKER, 'delete');
    fs.readFile.mockRejectedValueOnce(new Error('locked'));
    const { readStorage, writeStorage, trackStore, restored, wiped } = await launch();
    expect({ restored, wiped }).toEqual({ restored: false, wiped: 'failed' });
    expect(readStorage.getItem('openrun.plan')).toBeNull();
    expect(readStorage.loaded()).toBe(false);
    expect(writeStorage.setItem('openrun.plan', 'new')).toBe(false);
    expect(await trackStore().list()).toEqual([]);
    expect(files.get('openrun/openrun.plan.json')).toBe('old plan');
    expect(error.mock.calls).toEqual([['Could not finish deleting the data (marked): Error']]);

    expect((await launch()).wiped).toBe('done');
    expect([...files.keys()]).toEqual([]);
  });

  // The folders are deleted first, so what is left to do may not depend on them
  it('removes the calendar also at the launch after a stop at a folder', async () => {
    files.set(MARKER, 'delete');
    const rmdir = fs.rmdir.getMockImplementation();
    if (!rmdir) throw new Error('no fake rmdir');
    fs.rmdir.mockImplementationOnce(rmdir).mockRejectedValueOnce(new Error('io'));
    expect((await launch()).wiped).toBe('failed');
    expect(plugins.removeCalendar).not.toHaveBeenCalled();
    expect((await launch()).wiped).toBe('done');
    expect(plugins.removeCalendar).toHaveBeenCalledTimes(1);
    expect([...files.keys()]).toEqual([]);
  });

  it('notes to remove the calendar later when it cannot', async () => {
    files.set(MARKER, 'delete');
    plugins.removeCalendar.mockRejectedValueOnce(
      Object.assign(new Error('private details'), { code: 'failed' }),
    );
    const { readStorage, wiped } = await launch();
    expect(wiped).toBe('doneExceptCalendar');
    expect([...files.keys()]).toEqual(['openrun/openrun.calendar.removePending.json']);
    expect(readStorage.getItem('openrun.calendar.removePending')).toBe('1');
    expect(error.mock.calls).toEqual([['Could not remove the calendar: failed']]);
  });

  it.each([
    ['is there', () => Promise.resolve({ key: 'secret' }), true],
    ['cannot be read', () => Promise.reject(new Error('locked')), true],
    ['is not there', () => Promise.resolve({}), false],
  ])(
    'notes to remove the runs at intervals.icu when the access %s: %#',
    async (_case, answer, noted) => {
      files.set(MARKER, 'delete');
      keychain.getKey.mockImplementationOnce(answer);
      const { readStorage, wiped } = await launch();
      expect(wiped).toBe('done');
      expect(keychain.getKey).toHaveBeenLastCalledWith({ of: 'intervals' });
      expect(readStorage.getItem('openrun.intervals.removePending')).toBe(noted ? '1' : null);
      expect(files.has(MARKER)).toBe(false);
    },
  );

  it('empties the watch', async () => {
    files.set(MARKER, 'delete');
    plugins.status.mockResolvedValueOnce({ supported: true, authorization: 'authorized' });
    expect((await launch()).wiped).toBe('done');
    expect(plugins.replaceAll).toHaveBeenCalledExactlyOnceWith({ workouts: [] });
    expect([...files.keys()]).toEqual([]);
  });

  it.each([
    ['cannot be emptied', 'authorized'],
    ['is off limits', 'denied'],
  ])('notes to empty the watch later when it %s', async (_case, authorization) => {
    files.set(MARKER, 'delete');
    plugins.status.mockResolvedValueOnce({ supported: true, authorization });
    if (authorization === 'authorized') {
      plugins.replaceAll.mockRejectedValueOnce(new Error('watch is away'));
    }
    const { readStorage, wiped } = await launch();
    expect(wiped).toBe('doneExceptWatch');
    expect([...files]).toEqual([[CLEAR_PENDING, '1']]);
    expect(readStorage.getItem('openrun.watch.clearPending')).toBe('1');
    expect(error.mock.calls).toEqual([
      [
        authorization === 'authorized'
          ? 'Could not empty the watch: Error'
          : 'Could not empty the watch: denied',
      ],
    ]);
  });

  it.each([
    ['not supported', { supported: false, authorization: 'authorized' }],
    ['never asked for', { supported: true, authorization: 'notDetermined' }],
  ])('leaves the watch alone when it is %s', async (_case, status) => {
    files.set(MARKER, 'delete');
    plugins.status.mockResolvedValueOnce(status);
    expect((await launch()).wiped).toBe('done');
    expect(plugins.replaceAll).not.toHaveBeenCalled();
    expect([...files.keys()]).toEqual([]);
  });
});

describe('a delete in the browser', () => {
  it('is reported once, at the launch after it', async () => {
    sessionStorage.setItem('openrun-deleted', '1');
    expect((await launch()).wiped).toBe('done');
    expect((await launch()).wiped).toBeUndefined();
  });

  it('is not reported when session storage is denied', async () => {
    vi.spyOn(sessionStorage, 'getItem').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError');
    });
    expect((await launch()).wiped).toBeUndefined();
  });
});
