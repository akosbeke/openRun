import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { AppSettings, RunImport, WatchScheduler } from '@openrun/capacitor-watch';
import { EXPORT_FOLDER } from '../export/saveFile';
import { DATA_FOLDER, capacitorBackend, fileName, isNotFound } from '../fileStorage';
import { TRACKS_FOLDER } from '../trackStore';
import { CLEAR_KEY } from '../watch/sync';
import { errorName, type WipeDevice } from './launch';

// In sessionStorage after a delete in the browser, so the next launch can say it is done
export const DELETED_FLAG = 'openrun-deleted';

// Outside the folders it deletes
const MARKER = { path: 'openrun-delete', directory: Directory.Library };
// Anything else in the marker is a half write: the delete was then never decided
const MARKED = 'delete';

async function ignoreMissing(task: Promise<unknown>): Promise<void> {
  try {
    await task;
  } catch (e) {
    if (!isNotFound(e)) throw e;
  }
}

export function capacitorWipeDevice(): WipeDevice {
  return {
    async marked() {
      try {
        const { data } = await Filesystem.readFile({ ...MARKER, encoding: Encoding.UTF8 });
        return data === MARKED;
      } catch (e) {
        if (isNotFound(e)) return false;
        throw e;
      }
    },
    async mark() {
      await Filesystem.writeFile({ ...MARKER, data: MARKED, encoding: Encoding.UTF8 });
    },
    unmark: () => ignoreMissing(Filesystem.deleteFile(MARKER)),
    async resetNative() {
      await RunImport.reset();
      await AppSettings.setTheme({ theme: 'system' });
    },
    async removeFolders() {
      const folders = [
        { path: DATA_FOLDER, directory: Directory.Library },
        { path: TRACKS_FOLDER, directory: Directory.Library },
        { path: EXPORT_FOLDER, directory: Directory.Cache },
      ];
      for (const folder of folders) {
        await ignoreMissing(Filesystem.rmdir({ ...folder, recursive: true }));
      }
    },
    async clearWatch() {
      try {
        const { supported, authorization } = await WatchScheduler.status();
        if (!supported || authorization === 'notDetermined') return true;
        if (authorization === 'authorized') {
          await WatchScheduler.replaceAll({ workouts: [] });
          return true;
        }
        console.error(`Could not empty the watch: ${authorization}`);
      } catch (e) {
        console.error(`Could not empty the watch: ${errorName(e)}`);
      }
      return false;
    },
    clearWatchLater: () => capacitorBackend().write(fileName(CLEAR_KEY), '1'),
  };
}
