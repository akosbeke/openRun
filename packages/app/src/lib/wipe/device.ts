import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { AppSettings, CalendarSync, RunImport, WatchScheduler } from '@plansays/capacitor-watch';
import { REMOVE_KEY, calendarErrorLabel } from '../calendar/sync';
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
// The switch of the calendar is in a folder that is deleted before the calendar is removed, and a
// stop between the two must not forget it
const MARKED_WITH_CALENDAR = 'calendar+delete';

// undefined: there is no marker
async function readMarker(): Promise<unknown> {
  try {
    const { data } = await Filesystem.readFile({ ...MARKER, encoding: Encoding.UTF8 });
    return data;
  } catch (e) {
    if (isNotFound(e)) return undefined;
    throw e;
  }
}

async function ignoreMissing(task: Promise<unknown>): Promise<void> {
  try {
    await task;
  } catch (e) {
    if (!isNotFound(e)) throw e;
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
    async marked() {
      const marker = await readMarker();
      return marker === MARKED || marker === MARKED_WITH_CALENDAR;
    },
    async mark(calendar) {
      const data = calendar ? MARKED_WITH_CALENDAR : MARKED;
      await Filesystem.writeFile({ ...MARKER, data, encoding: Encoding.UTF8 });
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
    clearWatch: () => withinLimit('empty the watch', emptyWatch),
    clearWatchLater: () => capacitorBackend().write(fileName(CLEAR_KEY), '1'),
    async removeCalendar() {
      if ((await readMarker()) !== MARKED_WITH_CALENDAR) return true;
      return withinLimit('remove the calendar', () =>
        CalendarSync.remove().then(() => undefined, calendarErrorLabel),
      );
    },
    removeCalendarLater: () => capacitorBackend().write(fileName(REMOVE_KEY), '1'),
  };
}
