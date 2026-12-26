import { Capacitor } from '@capacitor/core';
import {
  ReadOnlyStorageError,
  capacitorBackend,
  createFileStorage,
  type FileStorage,
} from './fileStorage';
import { moveOldFiles, oldValueChanges } from './oldNames';
import type { KeyChanges } from './restore/merge';
import { commitStaged, finishStaged } from './restore/staged';
import {
  capacitorTrackStore,
  closedTrackStore,
  webTrackStore,
  type TrackStore,
} from './trackStore';
import { DELETED_FLAG, capacitorWipeDevice } from './wipe/device';
import { errorName, finishWipe, type Wiped } from './wipe/launch';

// Set natively by initStorage: iOS can clear WebView localStorage, so data lives in files there
let fileStorage: FileStorage | undefined;

// Where a browser keeps the values; each may throw as localStorage does
export type BrowserValues = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> & {
  keys(): readonly string[];
};

let browser: BrowserValues = {
  getItem: (key) => localStorage.getItem(key),
  setItem: (key, value) => localStorage.setItem(key, value),
  removeItem: (key) => localStorage.removeItem(key),
  keys: () => Object.keys(localStorage),
};
// undefined: beside the values
let browserTracks: TrackStore | undefined;

// Before anything is read or saved: a page that a server serves keeps no training in the browser
export function keepInstead(values: BrowserValues, tracks: TrackStore): void {
  browser = values;
  browserTracks = tracks;
}

// A delete could not be finished, so what is left must not be shown or added to. Or what an older
// version stored could not be moved, and a new folder would keep it from being moved later
let closed = false;

// The browser deletes before it restarts, so only the news is left to read, once
function webWiped(): Wiped | undefined {
  try {
    if (sessionStorage.getItem(DELETED_FLAG) === null) return undefined;
    sessionStorage.removeItem(DELETED_FLAG);
    return 'done';
  } catch (e) {
    if (isStorageDenied(e)) return undefined;
    throw e;
  }
}

// Rejects in a browser whose stored values could not be moved to their new names; none is lost
// restored: this launch completed a restore
// wiped: how a delete that was asked for ended; undefined without one
export async function initStorage(): Promise<{ restored: boolean; wiped: Wiped | undefined }> {
  if (!Capacitor.isNativePlatform()) {
    moveOldValues();
    return { restored: false, wiped: webWiped() };
  }
  const backend = capacitorBackend();
  let restored = false;
  let readOnly = false;
  const wiped = await finishWipe(capacitorWipeDevice());
  closed = wiped === 'failed';
  if (!closed) {
    try {
      restored = await moveOldFiles();
    } catch (e) {
      closed = true;
      console.error(`Could not move the stored data to its new names: ${errorName(e)}`);
    }
  }
  if (!closed) {
    try {
      restored = (await finishStaged(backend)) || restored;
    } catch (e) {
      // Nothing may be saved over a half-finished restore; the next launch finishes it
      readOnly = true;
      console.error('Could not finish a restore; changes will not be saved.', e);
    }
  }
  fileStorage = await createFileStorage(backend, { readOnly, empty: closed });
  return { restored, wiped };
}

export function onStorageWriteError(listener: (e: unknown) => void): () => void {
  return fileStorage?.onWriteError(listener) ?? (() => undefined);
}

// Resolves once every change (or only those of the given keys) is on disk; web storage writes
// synchronously
export function flushStorage(keys?: readonly string[]): Promise<void> {
  return fileStorage?.flush(keys) ?? Promise.resolve();
}

// Only the browser's storage throws these
export const isStorageDenied = (e: unknown) =>
  e instanceof DOMException && (e.name === 'SecurityError' || e.name === 'QuotaExceededError');

export const readStorage = {
  // False when a stored file could not be read at launch. Then nothing here may be replaced or
  // uploaded as if it were whole
  loaded: () => fileStorage?.loaded() ?? true,
  getItem(key: string): string | null {
    if (fileStorage) return fileStorage.getItem(key);
    try {
      return browser.getItem(key);
    } catch (e) {
      if (isStorageDenied(e)) return null;
      throw e;
    }
  },
};

// False when storage is denied or full, so callers can say the change was not kept
function write(change: () => void): boolean {
  try {
    change();
    return true;
  } catch (e) {
    if (!isStorageDenied(e)) throw e;
    console.warn('Storage is unavailable; your changes will not persist.', e);
    return false;
  }
}

const unheldStorage = {
  setItem(key: string, value: string): boolean {
    return fileStorage ? fileStorage.setItem(key, value) : write(() => browser.setItem(key, value));
  },
  removeItem(key: string): boolean {
    return fileStorage ? fileStorage.removeItem(key) : write(() => browser.removeItem(key));
  },
};

let held: StorageHold | undefined;

// The key and value that mark the format of the stored data
type Mark = { readonly key: string; readonly value: string };

// Set while the mark could not be saved. Training without it would look old at the next launch, so
// nothing else is saved before it; a restore, a download or a delete still can. missed: the latest
// refused value of each key, undefined when it was removed. found: what the browser held then, as
// another tab can save meanwhile
let blocked:
  | {
      readonly mark: Mark;
      readonly missed: Map<string, string | undefined>;
      readonly found: ReadonlyMap<string, string | null>;
    }
  | undefined;

export const savingBlocked = (): boolean => blocked !== undefined;

export function blockSaving(mark: Mark): void {
  blocked = { mark, missed: new Map(), found: webValues() };
}

// None on an iPhone, where the app alone writes its files
function webValues(): ReadonlyMap<string, string | null> {
  const keys = fileStorage ? [] : webKeys().filter((key) => key.startsWith('plansays'));
  return new Map(keys.map((key) => [key, readStorage.getItem(key)]));
}

function sameValues(
  a: ReadonlyMap<string, string | null>,
  b: ReadonlyMap<string, string | null>,
): boolean {
  return a.size === b.size && [...a].every(([key, value]) => b.get(key) === value);
}

// changed: another tab saved meanwhile, so nothing of this one may be saved over it
export type Unblocked = 'saved' | 'blocked' | 'changed';

// Saves the mark, then what was refused meanwhile. Rejects when the mark's file could not be written
export async function unblockSaving(): Promise<Unblocked> {
  if (!blocked) return 'saved';
  if (held) return 'blocked';
  const { mark, missed, found } = blocked;
  if (!sameValues(found, webValues())) return 'changed';
  if (!unheldStorage.setItem(mark.key, mark.value)) return 'blocked';
  await flushStorage([mark.key]);
  blocked = undefined;
  for (const [key, value] of missed) {
    if (value === undefined) writeStorage.removeItem(key);
    else writeStorage.setItem(key, value);
  }
  return 'saved';
}

// Nothing is saved while a restore or delete holds the storage, or before the format is marked
export const storageHeld = (): boolean => held !== undefined || blocked !== undefined;

export const writeStorage = {
  setItem(key: string, value: string): boolean {
    if (!storageHeld()) return unheldStorage.setItem(key, value);
    blocked?.missed.set(key, value);
    return false;
  },
  removeItem(key: string): boolean {
    if (!storageHeld()) return unheldStorage.removeItem(key);
    blocked?.missed.set(key, undefined);
    return false;
  },
};

export const readWriteStorage = { ...readStorage, ...writeStorage };

function webKeys(): readonly string[] {
  try {
    return browser.keys();
  } catch (e) {
    if (isStorageDenied(e)) return [];
    throw e;
  }
}

// The keys of the stored values; tracks are not among them on iOS
export const storedKeys = (): readonly string[] => fileStorage?.keys() ?? webKeys();

// Tracks are files on iOS so they are not all loaded at launch; the browser keeps them in storage
function unheldTrackStore(): TrackStore {
  if (closed) return closedTrackStore;
  if (fileStorage) return capacitorTrackStore();
  return browserTracks ?? webTrackStore({ ...readStorage, ...unheldStorage, keys: webKeys });
}

export function trackStore(): TrackStore {
  const store = unheldTrackStore();
  const checkNotHeld = () => {
    if (storageHeld()) throw new Error('Storage is on hold');
  };
  return {
    ...store,
    async write(id, data) {
      checkNotHeld();
      await store.write(id, data);
    },
    async remove(id) {
      checkNotHeld();
      await store.remove(id);
    },
  };
}

// One synchronous run, so no other code sees or saves anything halfway
function commitWeb(changes: KeyChanges): void {
  const touched = [...changes.set.keys(), ...changes.remove];
  const before = touched.map((key) => [key, browser.getItem(key)] as const);
  const clear = () => touched.forEach((key) => browser.removeItem(key));
  try {
    // Removing first makes room for the new values
    clear();
    for (const [key, value] of changes.set) browser.setItem(key, value);
  } catch (e) {
    try {
      clear();
      for (const [key, value] of before) if (value !== null) browser.setItem(key, value);
    } catch (rollbackError) {
      console.error('Could not put the earlier values back after a failed restore', rollbackError);
    }
    throw e;
  }
}

// The old values go only once all the new ones are there, so a browser closed halfway loses none.
// Without room for both, all or nothing
function moveOldValues(): void {
  const changes = oldValueChanges(webKeys(), readStorage.getItem);
  if (!changes) return;
  try {
    for (const [key, value] of changes.set) browser.setItem(key, value);
  } catch (e) {
    if (!isStorageDenied(e)) throw e;
    for (const key of changes.set.keys()) browser.removeItem(key);
    commitWeb(changes);
    return;
  }
  for (const key of changes.remove) browser.removeItem(key);
}

export type StorageHold = {
  readonly tracks: TrackStore; // still writes
  // All or nothing; rejects with nothing changed. On iOS the values change at the next launch.
  commit(changes: KeyChanges): Promise<void>;
  // For a failed restore or delete only: after a success the hold must stay until the restart, or a
  // save would mix old values into the restored ones
  release(): void;
};

// While held, every other save is refused: setItem and removeItem return false, track writes reject
export function holdStorage(): StorageHold {
  if (held) throw new Error('Storage is already on hold');
  const hold: StorageHold = {
    tracks: unheldTrackStore(),
    async commit(changes) {
      if (blocked) {
        const { key, value } = blocked.mark;
        changes = { ...changes, set: new Map([[key, value], ...changes.set]) };
      }
      if (!fileStorage) return commitWeb(changes);
      // The files may be a half-finished restore, whose marker a new commit would remove
      if (!fileStorage.loaded()) throw new ReadOnlyStorageError();
      await commitStaged(capacitorBackend(), changes);
    },
    release() {
      if (held === hold) held = undefined;
    },
  };
  held = hold;
  return hold;
}
