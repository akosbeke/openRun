import { Capacitor } from '@capacitor/core';
import { capacitorBackend, createFileStorage, type FileStorage } from './fileStorage';
import { capacitorTrackStore, webTrackStore, type TrackStore } from './trackStore';

// Set natively by initStorage: iOS can clear WebView localStorage, so data lives in files there
let fileStorage: FileStorage | undefined;

export async function initStorage(): Promise<void> {
  if (Capacitor.isNativePlatform()) fileStorage = await createFileStorage(capacitorBackend());
}

export function onStorageWriteError(listener: (e: unknown) => void): () => void {
  return fileStorage?.onWriteError(listener) ?? (() => undefined);
}

// Resolves once every change (or only those of the given keys) is on disk; web storage writes
// synchronously
export function flushStorage(keys?: readonly string[]): Promise<void> {
  return fileStorage?.flush(keys) ?? Promise.resolve();
}

const isStorageDenied = (e: unknown) =>
  e instanceof DOMException && (e.name === 'SecurityError' || e.name === 'QuotaExceededError');

export const readStorage = {
  // False when a stored file could not be read at launch
  loaded: () => fileStorage?.loaded() ?? true,
  getItem(key: string): string | null {
    if (fileStorage) return fileStorage.getItem(key);
    try {
      return localStorage.getItem(key);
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

export const writeStorage = {
  setItem(key: string, value: string): boolean {
    return fileStorage
      ? fileStorage.setItem(key, value)
      : write(() => localStorage.setItem(key, value));
  },
  removeItem(key: string): boolean {
    return fileStorage ? fileStorage.removeItem(key) : write(() => localStorage.removeItem(key));
  },
};

export const readWriteStorage = { ...readStorage, ...writeStorage };

function webKeys(): readonly string[] {
  try {
    return Object.keys(localStorage);
  } catch (e) {
    if (isStorageDenied(e)) return [];
    throw e;
  }
}

// Tracks are files on iOS so they are not all loaded at launch; the browser keeps them in storage
export function trackStore(): TrackStore {
  return fileStorage
    ? capacitorTrackStore()
    : webTrackStore({ ...readWriteStorage, keys: webKeys });
}
