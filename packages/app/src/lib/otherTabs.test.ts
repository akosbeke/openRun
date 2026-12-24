import { vi } from 'vitest';
import { archiveKey } from './archiveStore';
import { FORMAT_KEY } from './storedFormat';
import { PLAN_KEY } from './planStore';
import { RUN_SUMMARIES_KEY } from './runStore';
import { DRAFT_KEY } from './setup/storage';
import { holdStorage } from './storage';
import { THEME_KEY } from './theme';
import { watchOtherTabs } from './otherTabs';

describe('watchOtherTabs', () => {
  const reload = vi.fn();
  let stop: () => void;
  beforeEach(() => {
    reload.mockClear();
    stop = watchOtherTabs(reload);
  });
  afterEach(() => stop());

  const saved = (key: string | null, storageArea: Storage = localStorage) =>
    window.dispatchEvent(new StorageEvent('storage', { key, storageArea }));

  it.each([
    ['the plan', PLAN_KEY],
    ['a run', RUN_SUMMARIES_KEY],
    ['a past plan', archiveKey('p1')],
    ['data in another format', FORMAT_KEY],
    ['an emptied storage', null],
  ])('loads the page again when another tab saved %s', (_, key) => {
    saved(key);
    expect(reload).toHaveBeenCalledOnce();
  });

  it.each([
    ['the theme', THEME_KEY],
    ['a setup draft', DRAFT_KEY],
    ['something of another app', 'other'],
  ])('leaves the page alone when another tab saved %s', (_, key) => {
    saved(key);
    saved(PLAN_KEY, sessionStorage);
    expect(reload).not.toHaveBeenCalled();
  });

  it('leaves a restore or delete in this tab alone', () => {
    const hold = holdStorage();
    saved(PLAN_KEY);
    expect(reload).not.toHaveBeenCalled();
    hold.release();
  });

  it('loads the page again when Back brings it from memory, as it missed what was saved', () => {
    const show = (persisted: boolean) =>
      window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted }));
    show(false);
    expect(reload).not.toHaveBeenCalled();
    show(true);
    expect(reload).toHaveBeenCalledOnce();
  });
});
