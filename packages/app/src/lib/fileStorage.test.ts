import { describe, expect, it, vi } from 'vitest';
import { createFileStorage, type FileBackend } from './fileStorage';

function fakeBackend(initial: Record<string, string> = {}) {
  const files = new Map(Object.entries(initial));
  const backend: FileBackend = {
    read: async (name) => files.get(name),
    write: async (name, data) => void files.set(name, data),
    remove: async (name) => void files.delete(name),
    list: async () => [...files.keys()],
  };
  return { files, backend };
}

describe('file storage', () => {
  it('loads existing files so reads are synchronous after init', async () => {
    const { backend } = fakeBackend({ 'openrun.plan.json': '{"a":1}' });
    const storage = await createFileStorage(backend);
    expect(storage.getItem('openrun.plan')).toBe('{"a":1}');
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

  it('starts empty and keeps working when listing files fails', async () => {
    const { files, backend } = fakeBackend();
    backend.list = async () => {
      throw new Error('no folder');
    };
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const storage = await createFileStorage(backend);
    expect(storage.getItem('k')).toBeNull();
    storage.setItem('k', 'v');
    expect(storage.getItem('k')).toBe('v');
    await vi.waitFor(() => expect(files.get('k.json')).toBe('v'));
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('skips a file that cannot be read and loads the others', async () => {
    const { backend } = fakeBackend({ 'bad.json': 'x', 'good.json': 'y' });
    const read = backend.read;
    backend.read = async (name) => {
      if (name === 'bad.json') throw new Error('corrupt');
      return read(name);
    };
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const storage = await createFileStorage(backend);
    expect(storage.getItem('bad')).toBeNull();
    expect(storage.getItem('good')).toBe('y');
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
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
