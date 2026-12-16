import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const native = vi.hoisted(() => ({ on: false }));
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => native.on } }));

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
  };
});
vi.mock('@capacitor/filesystem', () => ({
  Directory: { Library: 'LIBRARY' },
  Encoding: { UTF8: 'utf8' },
  Filesystem: fs,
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
});
afterEach(() => vi.restoreAllMocks());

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
