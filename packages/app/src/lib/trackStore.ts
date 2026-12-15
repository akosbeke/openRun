import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { isNotFound } from './fileStorage';

// Tracks load on demand, so they stay out of the key-value storage that is read whole at launch
export interface TrackStore {
  read(id: string): Promise<string | undefined>; // undefined when missing
  write(id: string, data: string): Promise<void>;
  remove(id: string): Promise<void>; // missing is fine
}

export const TRACKS_FOLDER = 'openrun-tracks';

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
  };
}

export function webTrackStore(storage: {
  getItem(key: string): string | null;
  setItem(key: string, value: string): boolean;
  removeItem(key: string): boolean;
}): TrackStore {
  const key = (id: string) => `openrun.track.${id}`;
  return {
    read: async (id) => storage.getItem(key(id)) ?? undefined,
    async write(id, data) {
      if (!storage.setItem(key(id), data)) throw new Error(`Could not store the track ${id}`);
    },
    async remove(id) {
      if (!storage.removeItem(key(id))) throw new Error(`Could not remove the track ${id}`);
    },
  };
}
