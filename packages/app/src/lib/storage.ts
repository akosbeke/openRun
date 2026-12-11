const isStorageDenied = (e: unknown) =>
  e instanceof DOMException && (e.name === 'SecurityError' || e.name === 'QuotaExceededError');

export const readStorage = {
  getItem(key: string): string | null {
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
    return write(() => localStorage.setItem(key, value));
  },
  removeItem(key: string): boolean {
    return write(() => localStorage.removeItem(key));
  },
};

export const readWriteStorage = { ...readStorage, ...writeStorage };
