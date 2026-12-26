import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';

export interface FileBackend {
  read(name: string): Promise<string | undefined>;
  write(name: string, data: string): Promise<void>;
  remove(name: string): Promise<void>;
  list(): Promise<string[]>;
  rename(from: string, to: string): Promise<void>; // replaces `to`
}

export interface FileStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): boolean;
  removeItem(key: string): boolean;
  keys(): string[];
  onWriteError(listener: (e: unknown) => void): () => void;
  // Resolves once every queued write has settled; rejects while a key's latest write failed
  // or while storage is read-only. With keys, only those keys count.
  flush(keys?: readonly string[]): Promise<void>;
  // False when a stored file could not be read: its key then looks missing
  loaded(): boolean;
}

export class UnsavedFilesError extends Error {
  override readonly name = 'UnsavedFilesError';
  constructor(readonly keys: readonly string[]) {
    super(`Not saved to disk: ${keys.join(', ')}`);
  }
}

export class ReadOnlyStorageError extends Error {
  override readonly name = 'ReadOnlyStorageError';
  constructor() {
    super('Stored files could not be read, so no change is saved to disk');
  }
}

const EXTENSION = '.json';
export const fileName = (key: string) => `${key}${EXTENSION}`;

// Loads every file into memory so reads stay synchronous; writes go to the files in the background
// empty: loads nothing and is read-only, for files that must not be shown any more
export async function createFileStorage(
  backend: FileBackend,
  options: { readOnly?: boolean; empty?: boolean } = {},
): Promise<FileStorage> {
  const items = new Map<string, string>();
  const queues = new Map<string, Promise<void>>();
  const listeners = new Set<(e: unknown) => void>();
  // Keys whose latest write failed, so memory and disk differ
  const failed = new Set<string>();

  // Never write over files we could not read: a save would replace data the user still has
  let readOnly = options.readOnly === true || options.empty === true;
  const loadFailed = (message: string, e: unknown) => {
    readOnly = true;
    console.error(`${message}; changes will not be saved.`, e);
  };

  let names: string[] = [];
  try {
    if (!options.empty) names = await backend.list();
  } catch (e) {
    loadFailed('Could not list stored files', e);
  }
  await Promise.all(
    names
      .filter((name) => name.endsWith(EXTENSION))
      .map(async (name) => {
        try {
          const data = await backend.read(name);
          if (data !== undefined) items.set(name.slice(0, -EXTENSION.length), data);
        } catch (e) {
          loadFailed(`Could not read stored file ${name}`, e);
        }
      }),
  );

  const enqueue = (key: string, task: () => Promise<void>) => {
    const next = (queues.get(key) ?? Promise.resolve()).then(task).then(
      () => void failed.delete(key),
      (e: unknown) => {
        failed.add(key);
        console.warn(`Could not save ${key}.`, e);
        listeners.forEach((listener) => listener(e));
      },
    );
    queues.set(key, next);
  };

  return {
    getItem: (key) => items.get(key) ?? null,
    keys: () => [...items.keys()],
    setItem(key, value) {
      if (readOnly) return false;
      items.set(key, value);
      enqueue(key, () => backend.write(fileName(key), value));
      return true;
    },
    removeItem(key) {
      if (readOnly) return false;
      if (items.delete(key)) enqueue(key, () => backend.remove(fileName(key)));
      return true;
    },
    onWriteError(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    async flush(keys) {
      if (readOnly) throw new ReadOnlyStorageError();
      const wanted = (key: string) => keys === undefined || keys.includes(key);
      await Promise.all([...queues].filter(([key]) => wanted(key)).map(([, queue]) => queue));
      const unsaved = [...failed].filter(wanted);
      if (unsaved.length > 0) throw new UnsavedFilesError(unsaved);
    },
    loaded: () => !readOnly,
  };
}

export const DATA_FOLDER = 'plansays';
const FILE_NOT_FOUND = 'OS-PLUG-FILE-0008';
export const isNotFound = (e: unknown) =>
  typeof e === 'object' && e !== null && 'code' in e && e.code === FILE_NOT_FOUND;

export function capacitorBackend(folder = DATA_FOLDER): FileBackend {
  const path = (name: string) => `${folder}/${name}`;
  return {
    async read(name) {
      const { data } = await Filesystem.readFile({
        path: path(name),
        directory: Directory.Library,
        encoding: Encoding.UTF8,
      });
      if (typeof data !== 'string') throw new Error(`Expected text from ${name}`);
      return data;
    },
    async write(name, data) {
      await Filesystem.writeFile({
        path: path(name),
        data,
        directory: Directory.Library,
        encoding: Encoding.UTF8,
        recursive: true,
      });
    },
    async remove(name) {
      try {
        await Filesystem.deleteFile({ path: path(name), directory: Directory.Library });
      } catch (e) {
        if (!isNotFound(e)) throw e;
      }
    },
    // iOS deletes an existing target before it moves the file, so a kill can leave only `from`
    async rename(from, to) {
      await Filesystem.rename({
        from: path(from),
        to: path(to),
        directory: Directory.Library,
        toDirectory: Directory.Library,
      });
    },
    // mkdir only when the folder is missing: iOS rejects it for an existing folder
    async list() {
      try {
        const { files } = await Filesystem.readdir({
          path: folder,
          directory: Directory.Library,
        });
        return files.map((file) => file.name);
      } catch (e) {
        if (!isNotFound(e)) throw e;
        await Filesystem.mkdir({
          path: folder,
          directory: Directory.Library,
          recursive: true,
        });
        return [];
      }
    },
  };
}
