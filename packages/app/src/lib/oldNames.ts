import { Directory, Filesystem } from '@capacitor/filesystem';
import { DATA_FOLDER, capacitorBackend, isNotFound } from './fileStorage';
import { finishStaged } from './restore/staged';
import { TRACKS_FOLDER } from './trackStore';

// The app was called openRun up to version 1.0.1, and so was all it stored. The first launch of a
// later version moves that to the new names, before anything is read

export const OLD_DATA_FOLDER = 'openrun';
export const OLD_TRACKS_FOLDER = 'openrun-tracks';
export const OLD_EXPORT_FOLDER = 'openrun-export';
export const OLD_DELETE_MARKER = 'openrun-delete';
const OLD_RESTORE_PREFIX = 'openrun.restore.';

// The same name when it is not an old one
const newName = (name: string): string => name.replace(/^openrun(?=[.-])/, 'plansays');

async function hasFolder(path: string): Promise<boolean> {
  try {
    await Filesystem.readdir({ path, directory: Directory.Library });
    return true;
  } catch (e) {
    if (isNotFound(e)) return false;
    throw e;
  }
}

// Both are there when an older version was installed again after the move. What the newer one stored
// is kept, and the other folder stays until all data is deleted
async function mustMove(from: string, to: string): Promise<boolean> {
  if (!(await hasFolder(from))) return false;
  if (!(await hasFolder(to))) return true;
  console.warn(`Leaving the folder ${from} alone: ${to} is there already`);
  return false;
}

const moveFolder = (from: string, to: string): Promise<void> =>
  Filesystem.rename({
    from,
    to,
    directory: Directory.Library,
    toDirectory: Directory.Library,
  });

// iOS only. Every step can run again, and the folder with the values goes last, so a kill at any step
// leaves the rest to the next launch. Rejects when something could not be moved: until it is, nothing
// may be shown or saved. True when it completed a restore that was waiting
export async function moveOldFiles(): Promise<boolean> {
  if (await mustMove(OLD_TRACKS_FOLDER, TRACKS_FOLDER)) {
    await moveFolder(OLD_TRACKS_FOLDER, TRACKS_FOLDER);
  }
  if (!(await mustMove(OLD_DATA_FOLDER, DATA_FOLDER))) return false;
  const old = capacitorBackend(OLD_DATA_FOLDER);
  // First, as its marker lists the old names
  const restored = await finishStaged(old, OLD_RESTORE_PREFIX);
  for (const name of await old.list()) {
    if (newName(name) !== name) await old.rename(name, newName(name));
  }
  await moveFolder(OLD_DATA_FOLDER, DATA_FOLDER);
  return restored;
}

// FORMAT_KEY of storedFormat.ts, which can't be imported here: it reads the storage
const MOVED_KEY = 'plansays.format';

// The values of a browser under their new names, the format last: with it, everything has moved.
// undefined when there is nothing to move: after the move an old value is from an older version opened
// again, and stays until all data is deleted. Before it, one with the new name is from a move that was
// cut short, and the old one goes over it
export function oldValueChanges(
  keys: readonly string[],
  getItem: (key: string) => string | null,
): { set: ReadonlyMap<string, string>; remove: readonly string[] } | undefined {
  if (keys.includes(MOVED_KEY)) return undefined;
  const old = keys.filter((key) => newName(key) !== key);
  if (old.length === 0) return undefined;
  old.sort((a, b) => Number(newName(a) === MOVED_KEY) - Number(newName(b) === MOVED_KEY));
  const set = new Map<string, string>();
  for (const key of old) {
    const value = getItem(key);
    if (value !== null) set.set(newName(key), value);
  }
  return { set, remove: old };
}
