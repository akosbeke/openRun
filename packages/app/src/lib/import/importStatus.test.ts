import { vi } from 'vitest';
import {
  IMPORT_FAILED_KEY,
  clearImportFailure,
  isLockedError,
  loadImportFailure,
  saveImportFailure,
} from './importStatus';

const storage = () => {
  const items = new Map<string, string>();
  return {
    getItem: (k: string) => items.get(k) ?? null,
    setItem: (k: string, v: string) => !!items.set(k, v),
    removeItem: (k: string) => void items.delete(k),
  };
};

describe('import failure', () => {
  it('reads back the time it saved', () => {
    const s = storage();
    saveImportFailure(s, new Date('2026-12-13T13:02:00Z'));
    expect(loadImportFailure(s)).toBe('2026-12-13T13:02:00.000Z');
  });

  it('has none when nothing is saved or it was cleared', () => {
    const s = storage();
    expect(loadImportFailure(s)).toBeUndefined();
    saveImportFailure(s, new Date());
    clearImportFailure(s);
    expect(loadImportFailure(s)).toBeUndefined();
  });

  it.each(['not json', '{"at":5}', '{"at":"soon"}', '[]'])('ignores %s with a warning', (bad) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const s = storage();
    s.setItem(IMPORT_FAILED_KEY, bad);
    expect(loadImportFailure(s)).toBeUndefined();
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });

  it('recognises a locked phone by its error code only', () => {
    expect(isLockedError({ code: 'locked' })).toBe(true);
    expect(isLockedError({ code: 'other' })).toBe(false);
    expect(isLockedError(new Error('locked'))).toBe(false);
    expect(isLockedError(undefined)).toBe(false);
  });
});
