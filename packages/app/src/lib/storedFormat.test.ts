import exampleJson from './export/example-export.json';
import type { RestoreFile } from './restore/read';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkStoredFormat } from './storedFormat';

const MARKER = 'plansays.format';
const OLD_PLAN = JSON.stringify({ version: 2, plan: {}, history: [] });
const NEW_PLAN = JSON.stringify({ version: 3, plan: {}, history: [] });

const storageOf = (entries: Record<string, string>, loaded = true) => {
  const data = new Map(Object.entries(entries));
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: vi.fn((key: string, value: string) => {
      data.set(key, value);
      return true;
    }),
    loaded: () => loaded,
  };
};

function check(entries: Record<string, string>, loaded = true) {
  const storage = storageOf(entries, loaded);
  const format = checkStoredFormat(storage);
  return { format, storage };
}

describe('checkStoredFormat', () => {
  it('marks an empty phone', () => {
    const { format, storage } = check({});
    expect(format).toBe('ok');
    expect([...storage.data]).toEqual([[MARKER, '7']]);
  });

  it('marks a phone that holds only preferences', () => {
    const { format, storage } = check({
      'plansays.unit': 'mi',
      'plansays.theme': 'dark',
      'plansays.welcomed': '1',
      'plansays.watch.off': '1',
      'plansays.watch.indoor': '[]',
      'plansays.watch.clearPending': '1',
      'plansays.calendar.on': '1',
      'plansays.calendar.removePending': '1',
    });
    expect(format).toBe('ok');
    expect(storage.data.get(MARKER)).toBe('7');
  });

  it.each([
    'plansays.plan',
    'plansays.request',
    'plansays.archive',
    'plansays.fitness',
    'plansays.runSummaries',
    'plansays.activities',
    'plansays.sync',
    'plansays.import',
    'plansays.backfill',
    'plansays.setupDraft',
    'plansays.hr',
    'plansays.watch.sent',
  ])('calls a phone with only %s and no marker old, and writes nothing', (key) => {
    const { format, storage } = check({ [key]: key === 'plansays.plan' ? OLD_PLAN : '[]' });
    expect(format).toBe('old');
    expect(storage.setItem).not.toHaveBeenCalled();
  });

  it('takes a marked phone as it is, also with a plan it cannot read', () => {
    for (const plan of [NEW_PLAN, OLD_PLAN, 'garbage']) {
      const { format, storage } = check({ [MARKER]: '7', 'plansays.plan': plan });
      expect(format).toBe('ok');
      expect(storage.setItem).not.toHaveBeenCalled();
    }
  });

  it.each(['5', '6'])(
    'opens a phone marked %s, changes nothing in it, and marks it 7',
    (marker) => {
      const { format, storage } = check({ [MARKER]: marker, 'plansays.plan': NEW_PLAN });
      expect(format).toBe('ok');
      expect(Object.fromEntries(storage.data)).toEqual({
        [MARKER]: '7',
        'plansays.plan': NEW_PLAN,
      });
    },
  );

  it.each(['4', '0', '', 'x', '5.5', '-5', 'null'])('calls training marked %j old', (marker) => {
    const { format, storage } = check({ [MARKER]: marker, 'plansays.plan': OLD_PLAN });
    expect(format).toBe('old');
    expect(storage.setItem).not.toHaveBeenCalled();
  });

  it.each(['5', '6', '7', '9'])(
    'opens data marked %s in a later app, and marks it again',
    (marker) => {
      const storage = storageOf({ [MARKER]: marker, 'plansays.plan': NEW_PLAN });
      expect(checkStoredFormat(storage, 9)).toBe('ok');
      expect(storage.data.get(MARKER)).toBe('9');
      const old = storageOf({ [MARKER]: '4', 'plansays.plan': NEW_PLAN });
      expect(checkStoredFormat(old, 9)).toBe('old');
    },
  );

  it('writes a damaged marker again when there is no training', () => {
    const { format, storage } = check({ [MARKER]: '' });
    expect(format).toBe('ok');
    expect(storage.data.get(MARKER)).toBe('7');
  });

  it.each([undefined, '', 'x'])(
    'never calls a plan of this version old when the marker is %j',
    (marker) => {
      const { format, storage } = check({
        ...(marker !== undefined && { [MARKER]: marker }),
        'plansays.plan': NEW_PLAN,
        'plansays.runSummaries': '[]',
      });
      expect(format).toBe('ok');
      expect(storage.data.get(MARKER)).toBe('7');
    },
  );

  const planBy = (engineVersion: unknown) => ({ engineVersion, weeks: [] });
  const archive = (...versions: unknown[]) => ({
    'plansays.archive': JSON.stringify(versions.map((_, i) => `p${i}`)),
    ...Object.fromEntries(
      versions.map((v, i) => [`plansays.archive.p${i}`, JSON.stringify({ plan: planBy(v) })]),
    ),
    'plansays.runSummaries': '[]',
  });
  const synced = (v: unknown) => ({
    'plansays.sync': JSON.stringify({
      confirmed: { version: 1, doc: { chain: { current: { plan: planBy(v) } } } },
    }),
  });

  it.each([
    ['a past plan of engine 0.3.0', archive('0.3.0')],
    ['a past plan of a later engine', archive('0.2.0', '0.10.1')],
    ['a synced plan of engine 0.3.0', synced('0.3.0')],
  ])('never calls data with %s old when the marker is lost', (_, entries) => {
    for (const marker of [{}, { [MARKER]: 'x' }]) {
      const { format, storage } = check({ ...marker, ...entries });
      expect(format).toBe('ok');
      expect(storage.data.get(MARKER)).toBe('7');
    }
    expect(check({ [MARKER]: '4', ...entries }).format).toBe('old');
  });

  it.each([
    ['past plans of older engines', archive('0.2.0', '0.1.9')],
    ['a past plan without an engine', archive(undefined)],
    ['a synced plan of an older engine', synced('0.2.0')],
    ['an archive that is not a list', { 'plansays.archive': '{}' }],
    ['a past plan that is missing', { 'plansays.archive': '["gone"]' }],
    ['garbage', { 'plansays.archive': 'x', 'plansays.sync': 'null' }],
  ])('calls data with %s old', (_, entries) => {
    expect(check(entries).format).toBe('old');
  });

  it.each([true, false])('leaves a higher marker alone (all files read: %s)', (loaded) => {
    const { format, storage } = check({ [MARKER]: '8', 'plansays.plan': NEW_PLAN }, loaded);
    expect(format).toBe('newer');
    expect(storage.setItem).not.toHaveBeenCalled();
  });

  it.each([{}, { 'plansays.plan': OLD_PLAN }, { [MARKER]: '5' }, { [MARKER]: '7' }])(
    'decides nothing when a stored file could not be read: %j',
    (entries) => {
      const { format, storage } = check(entries, false);
      expect(format).toBe('unreadable');
      expect(storage.setItem).not.toHaveBeenCalled();
    },
  );
});

describe('secureStoredFormat', () => {
  const launch = async () => {
    vi.resetModules();
    return { ...(await import('./storage')), ...(await import('./storedFormat')) };
  };

  beforeEach(() => {
    vi.stubGlobal('localStorage', new Storage());
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('lets the app save once the marker is stored', async () => {
    const app = await launch();
    expect(app.checkStoredFormat(app.readWriteStorage)).toBe('ok');
    await app.secureStoredFormat();
    expect(app.writeStorage.setItem('plansays.hr', '{}')).toBe(true);
  });

  // The marker's write fails; full.mockRestore() makes room again
  const unmarked = async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const app = await launch();
    const full = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    expect(app.checkStoredFormat(app.readWriteStorage)).toBe('ok');
    await app.secureStoredFormat();
    return { ...app, full };
  };

  it('refuses every save when the marker could not be stored', async () => {
    const app = await unmarked();
    app.full.mockRestore();
    expect(app.savingBlocked()).toBe(true);
    expect(app.storageHeld()).toBe(true);
    expect(app.writeStorage.setItem('plansays.hr', '{}')).toBe(false);
    expect(app.writeStorage.removeItem('plansays.hr')).toBe(false);
    await expect(app.trackStore().write('r1', '[]')).rejects.toThrow();
    expect(localStorage.length).toBe(0);
  });

  it('saves again once the marker could be stored on another try', async () => {
    const app = await unmarked();
    expect(await app.retryStoredFormat()).toBe('blocked');
    expect(app.writeStorage.setItem('plansays.hr', '{}')).toBe(false);
    app.full.mockRestore();
    expect(await app.retryStoredFormat()).toBe('saved');
    expect(app.savingBlocked()).toBe(false);
    expect(localStorage.getItem(MARKER)).toBe('7');
    expect(app.writeStorage.setItem('plansays.hr', '{}')).toBe(true);
  });

  it('keeps the training that was there, and saves beside it', async () => {
    localStorage.setItem('plansays.plan', NEW_PLAN);
    const app = await unmarked();
    app.writeStorage.setItem('plansays.unit', 'mi');
    app.full.mockRestore();
    expect(await app.retryStoredFormat()).toBe('saved');
    expect({ ...localStorage }).toEqual({
      [MARKER]: '7',
      'plansays.plan': NEW_PLAN,
      'plansays.unit': 'mi',
    });
  });

  it.each([
    ['this', { [MARKER]: '7', 'plansays.plan': NEW_PLAN }],
    ['later', { [MARKER]: '8', 'plansays.plan': NEW_PLAN }],
    ['earlier', { 'plansays.plan': OLD_PLAN }],
  ])('writes nothing over what another tab saved (%s format)', async (_, saved) => {
    const app = await unmarked();
    app.writeStorage.setItem('plansays.plan', 'the plan of this tab');
    app.full.mockRestore();
    for (const [key, value] of Object.entries(saved)) localStorage.setItem(key, value);
    expect(await app.retryStoredFormat()).toBe('changed');
    expect(app.writeStorage.setItem('plansays.hr', '{}')).toBe(false);
    // Not on a later try either, nor through a restore
    expect(await app.retryStoredFormat()).toBe('changed');
    const { runRestore } = await import('./restore/run');
    const { readRestoreFile } = await import('./restore/read');
    const file = readRestoreFile(JSON.stringify(exampleJson), '2026-12-16') as RestoreFile;
    expect(await runRestore(file, new Date('2026-12-16T12:00:00'))).toBe('failed');
    expect({ ...localStorage }).toEqual(saved);
  });

  it('refuses saves while an earlier marker could not be replaced', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    localStorage.setItem(MARKER, '4');
    const app = await launch();
    await app.secureStoredFormat();
    expect(app.savingBlocked()).toBe(true);
  });

  it('does not stop a delete', async () => {
    localStorage.setItem('plansays.theme', 'dark');
    const app = await unmarked();
    const { runWipe } = await import('./wipe/run');
    expect(await runWipe()).toBe('deleted');
    expect(localStorage.length).toBe(0);
    // The delete holds the storage, so no other try saves anything before the restart
    app.full.mockRestore();
    expect(await app.retryStoredFormat()).not.toBe('saved');
    expect(localStorage.length).toBe(0);
  });

  it('is saved together with a restore or a download', async () => {
    const app = await unmarked();
    app.full.mockRestore();
    const hold = app.holdStorage();
    await hold.commit({ set: new Map([['plansays.plan', NEW_PLAN]]), remove: ['plansays.hr'] });
    expect({ ...localStorage }).toEqual({ [MARKER]: '7', 'plansays.plan': NEW_PLAN });
  });

  it('leaves nothing without a marker when a restore fails', async () => {
    const app = await unmarked();
    const hold = app.holdStorage();
    await expect(
      hold.commit({ set: new Map([['plansays.plan', NEW_PLAN]]), remove: [] }),
    ).rejects.toThrow();
    hold.release();
    expect(localStorage.length).toBe(0);
    expect(app.writeStorage.setItem('plansays.hr', '{}')).toBe(false);
  });
});
