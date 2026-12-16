import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WipeDevice } from './launch';

const native = vi.hoisted(() => ({ on: false }));
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => native.on },
  registerPlugin: () => ({}),
}));

// No files to read; the device is faked below
const fs = vi.hoisted(() => ({
  readdir: vi.fn(async () => ({ files: [] })),
  readFile: vi.fn(async () => {
    throw Object.assign(new Error('no such file'), { code: 'OS-PLUG-FILE-0008' });
  }),
  writeFile: vi.fn(async (): Promise<void> => undefined),
}));
vi.mock('@capacitor/filesystem', () => ({
  Directory: { Library: 'LIBRARY' },
  Encoding: { UTF8: 'utf8' },
  Filesystem: fs,
}));

const device = vi.hoisted(() => ({
  calls: [] as string[],
  mark: vi.fn(),
  unmark: vi.fn(),
}));
vi.mock('./device', () => ({
  DELETED_FLAG: 'openrun-deleted',
  capacitorWipeDevice: (): Partial<WipeDevice> => ({
    marked: async () => false,
    mark: device.mark,
    unmark: device.unmark,
  }),
}));

// Fresh modules: a delete that worked holds the storage until the restart
async function launch() {
  vi.resetModules();
  const storage = await import('../storage');
  await storage.initStorage();
  return { ...storage, ...(await import('./run')) };
}

// Every logged argument is text: an error object could carry stored data
function logged(): unknown[][] {
  const calls = vi.mocked(console.error).mock.calls;
  for (const args of calls) for (const arg of args) expect(typeof arg).toBe('string');
  return calls;
}

const denied = () => new DOMException('denied', 'SecurityError');

beforeEach(() => {
  native.on = false;
  device.mark.mockReset().mockResolvedValue(undefined);
  device.unmark.mockReset().mockResolvedValue(undefined);
  fs.writeFile.mockReset().mockResolvedValue(undefined);
  vi.stubGlobal('localStorage', new Storage());
  vi.stubGlobal('sessionStorage', new Storage());
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('runWipe on iOS', () => {
  beforeEach(() => void (native.on = true));

  it('lets running saves finish before it marks, then refuses every save', async () => {
    const { runWipe, writeStorage, trackStore } = await launch();
    let finished = false;
    fs.writeFile.mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      finished = true;
    });
    writeStorage.setItem('openrun.unit', 'mi');
    device.mark.mockImplementation(async () => {
      expect(finished).toBe(true);
      expect(writeStorage.setItem('openrun.late', 'x')).toBe(false);
    });
    expect(await runWipe()).toBe('deleted');
    expect(device.mark).toHaveBeenCalledTimes(1);
    expect(writeStorage.setItem('openrun.unit', 'km')).toBe(false);
    await expect(trackStore().write('a', '[]')).rejects.toThrow('on hold');
  });

  it('still marks when the files cannot be flushed', async () => {
    const { runWipe, writeStorage } = await launch();
    fs.writeFile.mockRejectedValue(new TypeError('private details'));
    writeStorage.setItem('openrun.unit', 'mi');
    expect(await runWipe()).toBe('deleted');
    expect(device.mark).toHaveBeenCalledTimes(1);
    expect(logged()).toEqual([['Could not delete the data (flush): UnsavedFilesError']]);
  });

  it('tries to unmark and saves again when the marker cannot be written', async () => {
    const { runWipe, writeStorage } = await launch();
    device.mark.mockRejectedValue(new TypeError('private details'));
    expect(await runWipe()).toBe('failed');
    expect(device.unmark).toHaveBeenCalledTimes(1);
    expect(writeStorage.setItem('openrun.unit', 'mi')).toBe(true);
    expect(logged()).toEqual([['Could not delete the data (delete): TypeError']]);
  });

  it('saves again when the marker can be neither written nor removed', async () => {
    const { runWipe, writeStorage } = await launch();
    device.mark.mockRejectedValue(new TypeError('no'));
    device.unmark.mockRejectedValue(new TypeError('no'));
    expect(await runWipe()).toBe('failed');
    expect(writeStorage.setItem('openrun.unit', 'mi')).toBe(true);
  });

  it('does not mark twice while the storage is on hold', async () => {
    const { runWipe } = await launch();
    expect(await runWipe()).toBe('deleted');
    expect(await runWipe()).toBe('failed');
    expect(device.mark).toHaveBeenCalledTimes(1);
  });
});

describe('runWipe in the browser', () => {
  it('removes every openRun key, leaves other apps alone and leaves a note', async () => {
    const { runWipe, writeStorage } = await launch();
    for (const key of ['openrun.plan', 'openrun.track.a', 'openrun.plan.rejected', 'other.app']) {
      localStorage.setItem(key, 'x');
    }
    expect(await runWipe()).toBe('deleted');
    expect({ ...localStorage }).toEqual({ 'other.app': 'x' });
    expect(sessionStorage.getItem('openrun-deleted')).not.toBeNull();
    expect(writeStorage.setItem('openrun.plan', 'x')).toBe(false);
  });

  it('fails and saves again when localStorage is denied', async () => {
    const { runWipe, writeStorage } = await launch();
    const items = new Map([['openrun.plan', 'x']]);
    // Listing the keys is what a denied browser refuses
    vi.stubGlobal(
      'localStorage',
      new Proxy(
        {
          getItem: (key: string) => items.get(key) ?? null,
          setItem: (key: string, value: string) => void items.set(key, value),
          removeItem: (key: string) => void items.delete(key),
        },
        {
          ownKeys() {
            throw denied();
          },
        },
      ),
    );
    expect(await runWipe()).toBe('failed');
    expect(localStorage.getItem('openrun.plan')).toBe('x');
    expect(writeStorage.setItem('openrun.unit', 'mi')).toBe(true);
  });

  it('still deletes when sessionStorage is denied', async () => {
    const { runWipe } = await launch();
    localStorage.setItem('openrun.plan', 'x');
    vi.spyOn(sessionStorage, 'setItem').mockImplementation(() => {
      throw denied();
    });
    expect(await runWipe()).toBe('deleted');
    expect({ ...localStorage }).toEqual({});
  });
});
