import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { AppSettings, CalendarSync, RunImport, WatchScheduler } from '@plansays/capacitor-watch';
import { REMOVE_KEY, calendarErrorLabel } from '../calendar/sync';
import { EXPORT_FOLDER } from '../export/saveFile';
import { REMOVE_KEY as REMOVE_RUNS_KEY } from '../intervals/sync';
import { DATA_FOLDER, capacitorBackend, fileName, isNotFound } from '../fileStorage';
import {
  OLD_DATA_FOLDER,
  OLD_DELETE_MARKER,
  OLD_EXPORT_FOLDER,
  OLD_TRACKS_FOLDER,
} from '../oldNames';
import { ServerConnect } from '../sync/serverConnect';
import { TRACKS_FOLDER } from '../trackStore';
import { CLEAR_KEY } from '../watch/sync';
import { errorName, type WipeDevice } from './launch';

// In sessionStorage after a delete in the browser, so the next launch can say it is done
export const DELETED_FLAG = 'plansays-deleted';

// Outside the folders it deletes
const MARKER = { path: 'plansays-delete', directory: Directory.Library };
// Of a delete asked for just before the update
const OLD_MARKER = { ...MARKER, path: OLD_DELETE_MARKER };
// Anything else in the marker is a half write: the delete was then never decided
const MARKED = 'delete';

async function ignoreMissing(task: Promise<unknown>): Promise<void> {
  try {
    await task;
  } catch (e) {
    if (!isNotFound(e)) throw e;
  }
}

async function isMarked(marker: typeof MARKER): Promise<boolean> {
  try {
    const { data } = await Filesystem.readFile({ ...marker, encoding: Encoding.UTF8 });
    return data === MARKED;
  } catch (e) {
    if (isNotFound(e)) return false;
    throw e;
  }
}

const CLEAR_LIMIT_MS = 10_000;

// Runs before the first render, so a call that never answers must not block the launch.
// task: the reason it failed, or undefined when it worked
async function withinLimit(
  what: string,
  task: (limit: AbortSignal) => Promise<string | undefined>,
): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new AbortController();
  const expired = new Promise<string>((resolve) => {
    timer = setTimeout(() => {
      limit.abort();
      resolve('timeout');
    }, CLEAR_LIMIT_MS);
  });
  const failure = await Promise.race([task(limit.signal), expired]).finally(() =>
    clearTimeout(timer),
  );
  if (failure === undefined) return true;
  console.error(`Could not ${what}: ${failure}`);
  return false;
}

// The reason the watch could not be emptied, or undefined when it is empty or has nothing to empty
async function emptyWatch(limit: AbortSignal): Promise<string | undefined> {
  try {
    const { supported, authorization } = await WatchScheduler.status();
    if (!supported || authorization === 'notDetermined') return undefined;
    if (authorization !== 'authorized') return authorization;
    // The app has moved on: the watch may hold the workouts of a new plan
    if (limit.aborted) return 'timeout';
    await WatchScheduler.replaceAll({ workouts: [] });
    return undefined;
  } catch (e) {
    return errorName(e);
  }
}

export function capacitorWipeDevice(): WipeDevice {
  return {
    marked: async () => (await isMarked(MARKER)) || (await isMarked(OLD_MARKER)),
    async mark() {
      await Filesystem.writeFile({ ...MARKER, data: MARKED, encoding: Encoding.UTF8 });
    },
    async unmark() {
      for (const marker of [MARKER, OLD_MARKER]) {
        await ignoreMissing(Filesystem.deleteFile(marker));
      }
    },
    async resetNative() {
      await RunImport.reset();
      await AppSettings.setTheme({ theme: 'system' });
    },
    async removeFolders() {
      const folders = [
        { path: DATA_FOLDER, directory: Directory.Library },
        { path: TRACKS_FOLDER, directory: Directory.Library },
        { path: EXPORT_FOLDER, directory: Directory.Cache },
        { path: OLD_DATA_FOLDER, directory: Directory.Library },
        { path: OLD_TRACKS_FOLDER, directory: Directory.Library },
        { path: OLD_EXPORT_FOLDER, directory: Directory.Cache },
      ];
      for (const folder of folders) {
        await ignoreMissing(Filesystem.rmdir({ ...folder, recursive: true }));
      }
    },
    clearWatch: () => withinLimit('empty the watch', emptyWatch),
    clearWatchLater: () => capacitorBackend().write(fileName(CLEAR_KEY), '1'),
    async removeCalendar() {
      if (Capacitor.getPlatform() !== 'ios') return true;
      // Also when the switch was off: it is deleted by now, and without a calendar this does nothing
      return withinLimit('remove the calendar', () =>
        CalendarSync.remove().then(() => undefined, calendarErrorLabel),
      );
    },
    removeCalendarLater: () => capacitorBackend().write(fileName(REMOVE_KEY), '1'),
    async removeRunsLater() {
      if (Capacitor.getPlatform() !== 'ios') return;
      let key: string | undefined;
      const answered = await withinLimit('read the access to intervals.icu', () =>
        ServerConnect.getKey({ of: 'intervals' }).then((held) => {
          key = held.key;
          return undefined;
        }, errorName),
      );
      // Only an access that is there can remove them; one that can't be read may be
      if (answered && key === undefined) return;
      await capacitorBackend().write(fileName(REMOVE_RUNS_KEY), answered ? 'runs' : 'unsure');
    },
  };
}
