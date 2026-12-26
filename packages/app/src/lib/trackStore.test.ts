import { afterEach, describe, expect, it, vi } from 'vitest';
import { TRACKS_FOLDER, capacitorTrackStore, webTrackStore } from './trackStore';

const fs = vi.hoisted(() => ({
  readFile: vi.fn(),
  writeFile: vi.fn(),
  deleteFile: vi.fn(),
  readdir: vi.fn(),
}));
vi.mock('@capacitor/filesystem', () => ({
  Directory: { Library: 'LIBRARY' },
  Encoding: { UTF8: 'utf8' },
  Filesystem: fs,
}));

const codedError = (code: string) => Object.assign(new Error(code), { code });

afterEach(() => vi.resetAllMocks());

describe('web track store', () => {
  it('round-trips a track through plansays.track.<id>', async () => {
    const data = new Map<string, string>();
    const store = webTrackStore({
      getItem: (k) => data.get(k) ?? null,
      setItem: (k, v) => !!data.set(k, v),
      removeItem: (k) => data.delete(k) || true,
      keys: () => [...data.keys()],
    });
    await store.write('a', '[1]');
    expect(data.get('plansays.track.a')).toBe('[1]');
    expect(await store.read('a')).toBe('[1]');
    await store.remove('a');
    expect(await store.read('a')).toBeUndefined();
  });
});

describe('web track store list', () => {
  it('lists the ids of stored tracks only', async () => {
    const store = webTrackStore({
      getItem: () => null,
      setItem: () => true,
      removeItem: () => true,
      keys: () => ['plansays.track.a', 'plansays.runSummaries', 'plansays.track.b'],
    });
    expect(await store.list()).toEqual(['a', 'b']);
  });
});

describe('web track store with denied storage', () => {
  it('rejects a removal that did not happen', async () => {
    const store = webTrackStore({
      getItem: () => '[1]',
      setItem: () => true,
      removeItem: () => false,
      keys: () => [],
    });
    await expect(store.remove('a')).rejects.toThrow('Could not remove the track a');
  });
});

describe('capacitor track store', () => {
  it('writes to the tracks folder in the library, creating it', async () => {
    await capacitorTrackStore().write('a', '[1]');
    expect(fs.writeFile).toHaveBeenCalledWith({
      path: `${TRACKS_FOLDER}/a.json`,
      data: '[1]',
      directory: 'LIBRARY',
      encoding: 'utf8',
      recursive: true,
    });
  });

  it('reads a track, or undefined when the file is missing', async () => {
    fs.readFile.mockResolvedValueOnce({ data: '[1]' });
    expect(await capacitorTrackStore().read('a')).toBe('[1]');
    expect(fs.readFile).toHaveBeenCalledWith({
      path: 'plansays-tracks/a.json',
      directory: 'LIBRARY',
      encoding: 'utf8',
    });
    fs.readFile.mockRejectedValueOnce(codedError('OS-PLUG-FILE-0008'));
    expect(await capacitorTrackStore().read('b')).toBeUndefined();
  });

  it('rejects a read that fails for another reason', async () => {
    fs.readFile.mockRejectedValueOnce(new Error('io'));
    await expect(capacitorTrackStore().read('a')).rejects.toThrow('io');
  });

  it('lists the ids of the track files in the tracks folder', async () => {
    fs.readdir.mockResolvedValueOnce({
      files: [{ name: 'a.json' }, { name: '.DS_Store' }, { name: 'b.json' }, { name: 'c.tmp' }],
    });
    expect(await capacitorTrackStore().list()).toEqual(['a', 'b']);
    expect(fs.readdir).toHaveBeenCalledWith({ path: TRACKS_FOLDER, directory: 'LIBRARY' });
  });

  it('lists no tracks when the folder does not exist', async () => {
    fs.readdir.mockRejectedValueOnce(codedError('OS-PLUG-FILE-0008'));
    expect(await capacitorTrackStore().list()).toEqual([]);
  });

  it('rejects a listing that fails for another reason', async () => {
    fs.readdir.mockRejectedValueOnce(new Error('io'));
    await expect(capacitorTrackStore().list()).rejects.toThrow('io');
  });

  it('treats removing a missing track as success', async () => {
    fs.deleteFile.mockRejectedValueOnce(codedError('OS-PLUG-FILE-0008'));
    await expect(capacitorTrackStore().remove('a')).resolves.toBeUndefined();
    fs.deleteFile.mockRejectedValueOnce(new Error('io'));
    await expect(capacitorTrackStore().remove('a')).rejects.toThrow('io');
  });
});
