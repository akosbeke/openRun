import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { ReadOnlyStorageError, isNotFound } from './fileStorage';

// Tracks load on demand, so they stay out of the key-value storage that is read whole at launch
export interface TrackStore {
  read(id: string): Promise<string | undefined>; // undefined when missing
  write(id: string, data: string): Promise<void>;
  remove(id: string): Promise<void>; // missing is fine
  list(): Promise<string[]>; // ids of stored tracks
}

// The browser's storage is full or denied
export class TrackRefusedError extends Error {
  override readonly name = 'TrackRefusedError';
  constructor(id: string) {
    super(`Could not store the track ${id}`);
  }
}

export const TRACKS_FOLDER = 'plansays-tracks';

export function capacitorTrackStore(): TrackStore {
  const path = (id: string) => `${TRACKS_FOLDER}/${id}.json`;
  return {
    async read(id) {
      try {
        const { data } = await Filesystem.readFile({
          path: path(id),
          directory: Directory.Library,
          encoding: Encoding.UTF8,
        });
        if (typeof data !== 'string') throw new Error(`Expected text from track ${id}`);
        return data;
      } catch (e) {
        if (isNotFound(e)) return undefined;
        throw e;
      }
    },
    async write(id, data) {
      await Filesystem.writeFile({
        path: path(id),
        data,
        directory: Directory.Library,
        encoding: Encoding.UTF8,
        recursive: true,
      });
    },
    async remove(id) {
      try {
        await Filesystem.deleteFile({ path: path(id), directory: Directory.Library });
      } catch (e) {
        if (!isNotFound(e)) throw e;
      }
    },
    async list() {
      try {
        const { files } = await Filesystem.readdir({
          path: TRACKS_FOLDER,
          directory: Directory.Library,
        });
        return files.flatMap(({ name }) => (name.endsWith('.json') ? [name.slice(0, -5)] : []));
      } catch (e) {
        if (isNotFound(e)) return [];
        throw e;
      }
    },
  };
}

// Shows and saves nothing, while the stored tracks still wait to be deleted
export const closedTrackStore: TrackStore = {
  read: async () => undefined,
  write: () => Promise.reject(new ReadOnlyStorageError()),
  remove: () => Promise.reject(new ReadOnlyStorageError()),
  list: async () => [],
};

export function webTrackStore(storage: {
  getItem(key: string): string | null;
  setItem(key: string, value: string): boolean;
  removeItem(key: string): boolean;
  keys(): readonly string[];
}): TrackStore {
  const PREFIX = 'plansays.track.';
  const key = (id: string) => `${PREFIX}${id}`;
  return {
    read: async (id) => storage.getItem(key(id)) ?? undefined,
    async write(id, data) {
      if (!storage.setItem(key(id), data)) throw new TrackRefusedError(id);
    },
    async remove(id) {
      if (!storage.removeItem(key(id))) throw new Error(`Could not remove the track ${id}`);
    },
    list: async () =>
      storage
        .keys()
        .filter((k) => k.startsWith(PREFIX))
        .map((k) => k.slice(PREFIX.length)),
  };
}
