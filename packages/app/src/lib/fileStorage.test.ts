import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ReadOnlyStorageError,
  UnsavedFilesError,
  capacitorBackend,
  createFileStorage,
  type FileBackend,
} from './fileStorage';

const fs = vi.hoisted(() => ({ readdir: vi.fn(), mkdir: vi.fn(), rename: vi.fn() }));
vi.mock('@capacitor/filesystem', () => ({
  Directory: { Library: 'LIBRARY' },
  Encoding: { UTF8: 'utf8' },
  Filesystem: fs,
}));

const codedError = (code: string) => Object.assign(new Error(code), { code });

function fakeBackend(initial: Record<string, string> = {}) {
  const files = new Map(Object.entries(initial));
  const backend: FileBackend = {
    read: async (name) => files.get(name),
    write: async (name, data) => void files.set(name, data),
    remove: async (name) => void files.delete(name),
    list: async () => [...files.keys()],
    async rename(from, to) {
      files.set(to, files.get(from) ?? '');
      files.delete(from);
    },
  };
  return { files, backend };
}

describe('file storage', () => {
  it('loads existing files so reads are synchronous after init', async () => {
    const { backend } = fakeBackend({ 'plansays.plan.json': '{"a":1}' });
    const storage = await createFileStorage(backend);
    expect(storage.getItem('plansays.plan')).toBe('{"a":1}');
    expect(storage.getItem('missing')).toBeNull();
  });

  it('writes through to the backend in call order for the same key', async () => {
    const { files, backend } = fakeBackend();
    const delays = [30, 0];
    backend.write = async (name, data) => {
      await new Promise((r) => setTimeout(r, delays.shift()));
      files.set(name, data);
    };
    const storage = await createFileStorage(backend);
    expect(storage.setItem('k', 'first')).toBe(true);
    expect(storage.setItem('k', 'last')).toBe(true);
    expect(storage.getItem('k')).toBe('last');
    await vi.waitFor(() => expect(files.get('k.json')).toBe('last'));
    await new Promise((r) => setTimeout(r, 50));
    expect(files.get('k.json')).toBe('last');
  });

  it('keeps the value in memory and reports when a file write fails', async () => {
    const { backend } = fakeBackend();
    const failure = new Error('disk full');
    backend.write = async () => {
      throw failure;
    };
    const storage = await createFileStorage(backend);
    const listener = vi.fn();
    storage.onWriteError(listener);
    expect(storage.setItem('k', 'v')).toBe(true);
    expect(storage.getItem('k')).toBe('v');
    await vi.waitFor(() => expect(listener).toHaveBeenCalledWith(failure));
  });

  it('removes the file when an item is removed', async () => {
    const { files, backend } = fakeBackend({ 'k.json': 'v' });
    const storage = await createFileStorage(backend);
    expect(storage.removeItem('k')).toBe(true);
    expect(storage.getItem('k')).toBeNull();
    await vi.waitFor(() => expect(files.has('k.json')).toBe(false));
  });

  it('lists the keys of the stored values, changes included', async () => {
    const { backend } = fakeBackend({
      'a.json': '1',
      'b.json': '2',
      'plansays.restore.marker': '',
    });
    const storage = await createFileStorage(backend);
    storage.setItem('c', '3');
    storage.removeItem('a');
    expect(storage.keys().sort()).toEqual(['b', 'c']);
  });

  it('reads and saves nothing when opened empty', async () => {
    const { files, backend } = fakeBackend({ 'plansays.plan.json': 'old' });
    const list = vi.spyOn(backend, 'list');
    const read = vi.spyOn(backend, 'read');
    const storage = await createFileStorage(backend, { empty: true });
    expect(storage.getItem('plansays.plan')).toBeNull();
    expect(storage.loaded()).toBe(false);
    expect(storage.setItem('plansays.plan', 'new')).toBe(false);
    expect(storage.removeItem('plansays.plan')).toBe(false);
    expect(list).not.toHaveBeenCalled();
    expect(read).not.toHaveBeenCalled();
    expect(files.get('plansays.plan.json')).toBe('old');
  });

  it('goes read-only when listing files fails, so no save overwrites unread data', async () => {
    const { files, backend } = fakeBackend({ 'plansays.plan.json': 'saved' });
    backend.list = async () => {
      throw new Error('no folder');
    };
    const write = vi.spyOn(backend, 'write');
    const remove = vi.spyOn(backend, 'remove');
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const storage = await createFileStorage(backend);
    expect(storage.getItem('plansays.plan')).toBeNull();
    expect(storage.setItem('plansays.plan', 'new')).toBe(false);
    expect(storage.removeItem('plansays.plan')).toBe(false);
    await new Promise((r) => setTimeout(r, 10));
    expect(write).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
    expect(files.get('plansays.plan.json')).toBe('saved');
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });

  it('goes read-only when a file cannot be read and still serves the others', async () => {
    const { files, backend } = fakeBackend({ 'bad.json': 'x', 'good.json': 'y' });
    const read = backend.read;
    backend.read = async (name) => {
      if (name === 'bad.json') throw new Error('corrupt');
      return read(name);
    };
    const write = vi.spyOn(backend, 'write');
    const remove = vi.spyOn(backend, 'remove');
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const storage = await createFileStorage(backend);
    expect(storage.getItem('bad')).toBeNull();
    expect(storage.getItem('good')).toBe('y');
    expect(storage.setItem('bad', 'new')).toBe(false);
    expect(storage.removeItem('good')).toBe(false);
    expect(storage.getItem('good')).toBe('y');
    await new Promise((r) => setTimeout(r, 10));
    expect(write).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
    expect(files.get('bad.json')).toBe('x');
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });

  it('says whether every stored file was read', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect((await createFileStorage(fakeBackend({ 'a.json': 'x' }).backend)).loaded()).toBe(true);
    const failing = fakeBackend({ 'a.json': 'x' });
    failing.backend.read = () => Promise.reject(new Error('locked'));
    expect((await createFileStorage(failing.backend)).loaded()).toBe(false);
    const unlisted = fakeBackend();
    unlisted.backend.list = () => Promise.reject(new Error('io'));
    expect((await createFileStorage(unlisted.backend)).loaded()).toBe(false);
    error.mockRestore();
  });

  it('serves the files but saves nothing when started read-only', async () => {
    const { files, backend } = fakeBackend({ 'k.json': 'v' });
    const storage = await createFileStorage(backend, { readOnly: true });
    expect(storage.loaded()).toBe(false);
    expect(storage.getItem('k')).toBe('v');
    expect(storage.setItem('k', 'new')).toBe(false);
    await expect(storage.flush()).rejects.toBeInstanceOf(ReadOnlyStorageError);
    expect(files.get('k.json')).toBe('v');
  });

  it('reports no write error when removing a key that has no file', async () => {
    const { files, backend } = fakeBackend();
    backend.remove = async (name) => {
      if (!files.has(name)) throw new Error('File does not exist.');
    };
    const storage = await createFileStorage(backend);
    const listener = vi.fn();
    storage.onWriteError(listener);
    expect(storage.removeItem('never-saved')).toBe(true);
    await new Promise((r) => setTimeout(r, 10));
    expect(listener).not.toHaveBeenCalled();
  });

  it('flush resolves once every queued write is on disk', async () => {
    const { files, backend } = fakeBackend();
    const write = backend.write;
    backend.write = async (name, data) => {
      await new Promise((r) => setTimeout(r, 20));
      return write(name, data);
    };
    const storage = await createFileStorage(backend);
    storage.setItem('a', '1');
    storage.setItem('b', '2');
    await storage.flush();
    expect(files.get('a.json')).toBe('1');
    expect(files.get('b.json')).toBe('2');
  });

  it('flush rejects while the latest write of a key failed, and the failure is still reported', async () => {
    const { files, backend } = fakeBackend();
    const write = backend.write;
    let fail = true;
    backend.write = async (name, data) => {
      if (fail) throw new Error('disk full');
      return write(name, data);
    };
    const storage = await createFileStorage(backend);
    const listener = vi.fn();
    storage.onWriteError(listener);
    storage.setItem('k', 'v');
    await expect(storage.flush()).rejects.toBeInstanceOf(UnsavedFilesError);
    expect(listener).toHaveBeenCalledOnce();
    fail = false;
    storage.setItem('k', 'w');
    await storage.flush();
    expect(files.get('k.json')).toBe('w');
  });

  it("flush of given keys ignores another key's failed write", async () => {
    const { files, backend } = fakeBackend();
    const write = backend.write;
    backend.write = async (name, data) => {
      if (name === 'bad.json') throw new Error('disk full');
      return write(name, data);
    };
    const storage = await createFileStorage(backend);
    storage.setItem('bad', 'x');
    storage.setItem('good', 'y');
    await storage.flush(['good']);
    expect(files.get('good.json')).toBe('y');
    await expect(storage.flush()).rejects.toBeInstanceOf(UnsavedFilesError);
  });

  it('flush of given keys rejects when one of them failed', async () => {
    const { backend } = fakeBackend();
    const write = backend.write;
    backend.write = async (name, data) => {
      if (name === 'bad.json') throw new Error('disk full');
      return write(name, data);
    };
    const storage = await createFileStorage(backend);
    storage.setItem('bad', 'x');
    storage.setItem('good', 'y');
    await expect(storage.flush(['good', 'bad'])).rejects.toMatchObject({ keys: ['bad'] });
  });

  it('flush rejects while storage is read-only, as no change can reach the disk', async () => {
    const { backend } = fakeBackend({ 'bad.json': 'x' });
    backend.read = async () => {
      throw new Error('corrupt');
    };
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const storage = await createFileStorage(backend);
    expect(storage.setItem('k', 'v')).toBe(false);
    await expect(storage.flush()).rejects.toBeInstanceOf(ReadOnlyStorageError);
    error.mockRestore();
  });

  it('keeps writing after a failed write', async () => {
    const { files, backend } = fakeBackend();
    const write = backend.write;
    let calls = 0;
    backend.write = async (name, data) => {
      if (calls++ === 0) throw new Error('disk full');
      return write(name, data);
    };
    const storage = await createFileStorage(backend);
    const listener = vi.fn();
    storage.onWriteError(listener);
    storage.setItem('k', 'first');
    storage.setItem('k', 'second');
    await vi.waitFor(() => expect(files.get('k.json')).toBe('second'));
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe('capacitorBackend list', () => {
  afterEach(() => vi.resetAllMocks());

  it('lists an existing folder without creating it', async () => {
    fs.readdir.mockResolvedValue({ files: [{ name: 'plansays.plan.json' }] });
    expect(await capacitorBackend().list()).toEqual(['plansays.plan.json']);
    expect(fs.mkdir).not.toHaveBeenCalled();
  });

  it('creates a missing folder and lists nothing', async () => {
    fs.readdir.mockRejectedValue(codedError('OS-PLUG-FILE-0008'));
    fs.mkdir.mockResolvedValue(undefined);
    expect(await capacitorBackend().list()).toEqual([]);
    expect(fs.mkdir).toHaveBeenCalledWith({
      path: 'plansays',
      directory: 'LIBRARY',
      recursive: true,
    });
  });

  it('rethrows any other error from reading the folder', async () => {
    const failure = codedError('OS-PLUG-FILE-0005');
    fs.readdir.mockRejectedValue(failure);
    await expect(capacitorBackend().list()).rejects.toBe(failure);
    expect(fs.mkdir).not.toHaveBeenCalled();
  });
});

describe('capacitorBackend rename', () => {
  it('moves a file within the storage folder', async () => {
    await capacitorBackend().rename('a.staged', 'a.json');
    expect(fs.rename).toHaveBeenCalledWith({
      from: 'plansays/a.staged',
      to: 'plansays/a.json',
      directory: 'LIBRARY',
      toDirectory: 'LIBRARY',
    });
  });
});
