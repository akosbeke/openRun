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

function write(change: () => void): void {
  try {
    change();
  } catch (e) {
    if (!isStorageDenied(e)) throw e;
    console.warn('Storage is unavailable; your changes will not persist.', e);
  }
}

export const writeStorage = {
  setItem(key: string, value: string): void {
    write(() => localStorage.setItem(key, value));
  },
  removeItem(key: string): void {
    write(() => localStorage.removeItem(key));
  },
};

export const readWriteStorage = { ...readStorage, ...writeStorage };
