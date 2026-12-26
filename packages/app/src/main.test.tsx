import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { use } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import exampleJson from './lib/export/example-export.json';
import type { RestoreFile } from './lib/restore/read';

const native = vi.hoisted(() => ({ on: false }));
vi.mock('@capacitor/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@capacitor/core')>();
  return {
    ...actual,
    Capacitor: { ...actual.Capacitor, isNativePlatform: () => native.on, getPlatform: () => 'ios' },
  };
});
const region = vi.hoisted(() => vi.fn(async (): Promise<{ region?: string }> => ({})));
vi.mock('@plansays/capacitor-watch', () => ({
  RunImport: { reset: vi.fn(async () => undefined) },
  AppSettings: {
    region,
    setTheme: vi.fn(async () => undefined),
    setLanguage: vi.fn(async () => undefined),
    setStatusBar: vi.fn(async () => undefined),
  },
  CalendarSync: { remove: vi.fn(async () => undefined) },
  WatchScheduler: { status: async () => ({ supported: false, authorization: 'notDetermined' }) },
}));
vi.mock('./lib/sync/serverConnect', () => ({
  ServerConnect: { deleteKey: vi.fn(async () => undefined), getKey: vi.fn(async () => ({})) },
}));

// Files by path, as in the folders of the phone
const files = vi.hoisted(() => new Map<string, string>());
const fs = vi.hoisted(() => {
  const missing = () => Object.assign(new Error('missing'), { code: 'OS-PLUG-FILE-0008' });
  const under = (path: string) => [...files.keys()].filter((file) => file.startsWith(`${path}/`));
  const read = (path: string) => {
    const data = files.get(path);
    if (data === undefined) throw missing();
    return data;
  };
  return {
    readFile: vi.fn(async ({ path }: { path: string }) => ({ data: read(path) })),
    writeFile: vi.fn(
      async ({ path, data }: { path: string; data: string }) => void files.set(path, data),
    ),
    deleteFile: vi.fn(async ({ path }: { path: string }) => {
      read(path);
      files.delete(path);
    }),
    rename: vi.fn(async ({ from, to }: { from: string; to: string }) => {
      files.set(to, read(from));
      files.delete(from);
    }),
    readdir: vi.fn(async ({ path }: { path: string }) => ({
      files: under(path).map((file) => ({ name: file.slice(path.length + 1) })),
    })),
    mkdir: vi.fn(async () => undefined),
    rmdir: vi.fn(async ({ path }: { path: string }) => {
      const inside = under(path);
      if (inside.length === 0) throw missing();
      inside.forEach((file) => files.delete(file));
    }),
  };
});
vi.mock('@capacitor/filesystem', () => ({
  Directory: { Library: 'LIBRARY', Cache: 'CACHE' },
  Encoding: { UTF8: 'utf8' },
  Filesystem: fs,
}));

const app = vi.hoisted(() => ({ rendered: vi.fn() }));
// One module for all launches, so App below reads the context main sets
vi.mock(
  './lib/text',
  async (importOriginal) => await importOriginal<typeof import('./lib/text')>(),
);
vi.mock('./App', async () => {
  const { TextContext } = await import('./lib/text');
  return {
    App: () => {
      app.rendered(use(TextContext).format.distance(5200, 'km'));
      return <p>the app</p>;
    },
  };
});
const restart = vi.hoisted(() => ({ restartApp: vi.fn() }));
vi.mock('./lib/restart', () => restart);

const OLD_TITLE = 'This data is from an earlier Plan Says Run';
const OLD_TITLE_HU = 'Ezek az adatok egy korábbi Plan Says Runból származnak';
const NEWER_TITLE = 'This data is from a newer Plan Says Run';
const RESET = 'Delete and set up again';
const OLD = {
  'plansays.plan': '{"version":2,"plan":{},"history":[]}',
  'plansays.runSummaries': '[]',
  'plansays.track.gone': '[]',
  'plansays.theme': 'dark',
};
const FORMAT = 'plansays.format';
const path = (key: string) => `plansays/${key}.json`;
const seedFiles = (entries: Record<string, string>) => {
  for (const [key, value] of Object.entries(entries)) files.set(path(key), value);
};
const seedWeb = (entries: Record<string, string>) => {
  for (const [key, value] of Object.entries(entries)) localStorage.setItem(key, value);
};
const web = () => ({ ...localStorage }) as Record<string, string>;

// A fresh module is a fresh launch
async function launch() {
  document.body.innerHTML = '<div id="root"></div>';
  vi.resetModules();
  await act(async () => {
    await import('./main');
  });
  await waitFor(() => expect(document.getElementById('root')?.textContent).not.toBe(''));
}

beforeEach(() => {
  native.on = false;
  files.clear();
  vi.stubGlobal('localStorage', new Storage());
  vi.stubGlobal('sessionStorage', new Storage());
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe('a launch in a browser', () => {
  it('marks an empty browser and opens the app', async () => {
    await launch();
    screen.getByText('the app');
    expect(web()).toEqual({ [FORMAT]: '7' });
  });

  it.each([
    ['en-DE', '5,2 km'],
    ['en-IE', '5.2 km'],
    ['hu', '5.2 km'],
  ])('formats numbers by the region of %s from the first render on', async (language, distance) => {
    const spy = vi.spyOn(navigator, 'language', 'get').mockReturnValue(language);
    await launch();
    expect(app.rendered.mock.calls[0]).toEqual([distance]);
    expect(region).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it.each([
    ['of the device', ['hu-HU', 'en'], undefined, 'hu'],
    ['chosen in the app', ['hu-HU'], 'en', 'en'],
    ['of the device, not one this version does not know', ['hu-HU'], 'fr', 'hu'],
  ])('starts in the language %s', async (_, languages, chosen, language) => {
    const spy = vi.spyOn(navigator, 'languages', 'get').mockReturnValue(languages);
    seedWeb({ ...OLD, ...(chosen !== undefined && { 'plansays.language': chosen }) });
    await launch();
    const title = language === 'hu' ? OLD_TITLE_HU : OLD_TITLE;
    screen.getByRole('heading', { level: 1, name: title });
    expect(document.documentElement.lang).toBe(language);
    spy.mockRestore();
  });

  it('is in the language of the device again after a delete', async () => {
    seedWeb({ ...OLD, 'plansays.language': 'hu' });
    await launch();
    screen.getByRole('heading', { level: 1, name: OLD_TITLE_HU });
    fireEvent.click(screen.getByRole('button', { name: 'Törlés és újbóli beállítás' }));
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Minden adat törlése' }),
    );
    await waitFor(() => expect(restart.restartApp).toHaveBeenCalledOnce());
    expect(web()).not.toHaveProperty('plansays.language');
    await launch();
    expect(document.documentElement.lang).toBe('en');
  });

  it('sweeps orphan tracks of marked data', async () => {
    seedWeb({ ...OLD, [FORMAT]: '7' });
    await launch();
    screen.getByText('the app');
    expect(web()).not.toHaveProperty('plansays.track.gone');
  });

  it('shows old data its own page, without opening the app or changing anything', async () => {
    seedWeb(OLD);
    await launch();
    screen.getByRole('heading', { level: 1, name: OLD_TITLE });
    screen.getByText(
      "Earlier test versions saved plans in a way this version can't read. Delete the data on this device and set up again.",
    );
    expect(app.rendered).not.toHaveBeenCalled();
    expect(web()).toEqual(OLD);
  });

  it('keeps old data on Cancel, and deletes it only once confirmed', async () => {
    seedWeb({ ...OLD, 'other.app': 'x' });
    await launch();
    fireEvent.click(screen.getByRole('button', { name: RESET }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(web()).toEqual({ ...OLD, 'other.app': 'x' });

    fireEvent.click(screen.getByRole('button', { name: RESET }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete everything' }));
    await waitFor(() => expect(restart.restartApp).toHaveBeenCalledOnce());
    expect(web()).toEqual({ 'other.app': 'x' });

    await launch();
    screen.getByText('the app');
    expect(web()).toEqual({ [FORMAT]: '7', 'other.app': 'x' });
  });

  it('reloads instead of deleting when another tab replaced the old data meanwhile', async () => {
    seedWeb(OLD);
    await launch();
    fireEvent.click(screen.getByRole('button', { name: RESET }));
    // The other tab deleted it, set up again and trained
    localStorage.clear();
    const trained = {
      [FORMAT]: '7',
      'plansays.plan': '{"version":3,"plan":{},"history":[]}',
      'plansays.runSummaries': '[{"id":"new"}]',
      'plansays.track.new': '[]',
    };
    seedWeb(trained);
    fireEvent.click(screen.getByRole('button', { name: 'Delete everything' }));
    await waitFor(() => expect(restart.restartApp).toHaveBeenCalledOnce());
    expect(web()).toEqual(trained);
    // Nor does the next launch say that something was deleted
    expect(sessionStorage.length).toBe(0);
  });

  it('only asks for an update when the data is newer', async () => {
    const newer = { ...OLD, [FORMAT]: '8' };
    seedWeb(newer);
    await launch();
    screen.getByRole('heading', { level: 1, name: NEWER_TITLE });
    screen.getByText('Update Plan Says Run to open it.');
    expect(screen.queryByRole('button')).toBeNull();
    expect(app.rendered).not.toHaveBeenCalled();
    expect(web()).toEqual(newer);
  });
});

describe('a launch on iOS', () => {
  beforeEach(() => void (native.on = true));

  it('formats numbers by the region of the phone from the first render on', async () => {
    region.mockResolvedValueOnce({ region: 'DE' });
    await launch();
    expect(app.rendered.mock.calls[0]).toEqual(['5,2 km']);
  });

  it('opens without a region that does not answer, and stays so when it does', async () => {
    let arrive: (r: { region: string }) => void = () => undefined;
    region.mockReturnValueOnce(new Promise((resolve) => (arrive = resolve)));
    await launch();
    screen.getByText('the app');
    await act(async () => arrive({ region: 'DE' }));
    expect(new Set(app.rendered.mock.calls.flat())).toEqual(new Set(['5.2 km']));
  });

  it('opens without a region when the phone cannot tell it', async () => {
    region.mockRejectedValueOnce(new Error('nope'));
    await launch();
    expect(app.rendered.mock.calls[0]).toEqual(['5.2 km']);
  });

  it('has the format on disk before the app opens', async () => {
    let onDisk: string | undefined;
    app.rendered.mockImplementationOnce(() => (onDisk = files.get(path(FORMAT))));
    await launch();
    expect(onDisk).toBe('7');
  });

  it('leaves old files alone, tracks and shared exports too', async () => {
    seedFiles(OLD);
    files.set('plansays-tracks/gone.json', '[]');
    files.set('plansays-export/plansays.json', '{}');
    const before = new Map(files);
    await launch();
    screen.getByRole('heading', { level: 1, name: OLD_TITLE });
    screen.getByText(/set up again\. Your runs can be read from Health again\.$/);
    expect(app.rendered).not.toHaveBeenCalled();
    expect(files).toEqual(before);
  });

  it('names the calendar among what goes while its switch is on', async () => {
    seedFiles({ ...OLD, 'plansays.calendar.on': '1' });
    await launch();
    fireEvent.click(screen.getByRole('button', { name: RESET }));
    screen.getByText('The sessions Plan Says Run added to its calendar');
  });

  it('deletes old files at the launch after the runner confirmed, then marks the phone', async () => {
    seedFiles(OLD);
    files.set('plansays-tracks/gone.json', '[]');
    await launch();
    fireEvent.click(screen.getByRole('button', { name: RESET }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete everything' }));
    await waitFor(() => expect(restart.restartApp).toHaveBeenCalledOnce());

    await launch();
    screen.getByText('the app');
    expect([...files]).toEqual([[path(FORMAT), '7']]);
  });

  it.each(['plansays.plan', FORMAT])(
    'opens the app and writes no format when %s cannot be read',
    async (failing) => {
      seedFiles(failing === FORMAT ? { ...OLD, [FORMAT]: '7' } : OLD);
      const before = new Map(files);
      const read = fs.readFile.getMockImplementation();
      if (!read) throw new Error('no read');
      fs.readFile.mockImplementation(async (options) => {
        if (options.path === path(failing)) throw new Error('disk error');
        return read(options);
      });
      await launch();
      fs.readFile.mockImplementation(read);
      screen.getByText('the app');
      expect(files).toEqual(before);
    },
  );

  it('starts in the language chosen on the phone', async () => {
    seedFiles({ ...OLD, 'plansays.language': 'hu' });
    await launch();
    screen.getByRole('heading', { level: 1, name: OLD_TITLE_HU });
    expect(document.documentElement.lang).toBe('hu');
  });

  it('keeps the format through a restore that finishes at the next launch', async () => {
    await launch();
    const { readRestoreFile } = await import('./lib/restore/read');
    const { runRestore } = await import('./lib/restore/run');
    const file = readRestoreFile(JSON.stringify(exampleJson), '2026-12-16') as RestoreFile;
    expect(await runRestore(file, new Date('2026-12-16T12:00:00'))).toBe('restored');

    app.rendered.mockClear();
    await launch();
    expect(app.rendered).toHaveBeenCalled();
    expect(files.get(path(FORMAT))).toBe('7');
    expect(files.has(path('plansays.plan'))).toBe(true);
  });

  it('saves nothing when the format cannot be written', async () => {
    fs.writeFile.mockRejectedValueOnce(new Error('disk full'));
    await launch();
    const { writeStorage } = await import('./lib/storage');
    expect(writeStorage.setItem('plansays.hr', '{}')).toBe(false);
    expect(files.size).toBe(0);
  });

  it('saves again, or restores, once the format could be written after all', async () => {
    fs.writeFile.mockRejectedValueOnce(new Error('disk full'));
    await launch();
    const { retryStoredFormat } = await import('./lib/storedFormat');
    fs.writeFile.mockRejectedValueOnce(new Error('disk full'));
    expect(await retryStoredFormat()).toBe('blocked');
    expect(files.size).toBe(0);

    const { readRestoreFile } = await import('./lib/restore/read');
    const { runRestore } = await import('./lib/restore/run');
    const file = readRestoreFile(JSON.stringify(exampleJson), '2026-12-16') as RestoreFile;
    expect(await runRestore(file, new Date('2026-12-16T12:00:00'))).toBe('restored');
    await launch();
    expect(files.get(path(FORMAT))).toBe('7');
    expect(files.has(path('plansays.plan'))).toBe(true);
  });

  it('deletes everything although the format cannot be written', async () => {
    seedFiles({ 'plansays.theme': 'dark' });
    const write = fs.writeFile.getMockImplementation();
    if (!write) throw new Error('no write');
    fs.writeFile.mockImplementation(async (options) => {
      if (options.path === path(FORMAT)) throw new Error('disk error');
      return write(options);
    });
    await launch();
    const { runWipe } = await import('./lib/wipe/run');
    expect(await runWipe()).toBe('deleted');
    fs.writeFile.mockImplementation(write);
    await launch();
    expect([...files]).toEqual([[path(FORMAT), '7']]);
  });
});
