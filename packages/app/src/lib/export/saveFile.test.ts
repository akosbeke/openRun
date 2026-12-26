import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearExports, saveFile } from './saveFile';

const fs = vi.hoisted(() => ({
  writeFile: vi.fn(),
  appendFile: vi.fn(),
  getUri: vi.fn(),
  rmdir: vi.fn(),
}));
vi.mock('@capacitor/filesystem', () => ({
  Directory: { Cache: 'CACHE' },
  Encoding: { UTF8: 'utf8' },
  Filesystem: fs,
}));
const native = vi.hoisted(() => ({ on: true }));
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => native.on } }));
const settings = vi.hoisted(() => ({ shareFile: vi.fn() }));
vi.mock('@plansays/capacitor-watch', () => ({ AppSettings: settings }));

const FILE = { name: 'plansays.json', type: 'application/json' } as const;
const LONE_SURROGATE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;
const codedError = (code: string) => Object.assign(new Error(code), { code });

async function* chunks(...parts: string[]) {
  for (const part of parts) yield part;
}

// Pieces in the order they were written
const pieces = () => {
  const order = [
    ...fs.writeFile.mock.invocationCallOrder,
    ...fs.appendFile.mock.invocationCallOrder,
  ];
  const all = [...fs.writeFile.mock.calls, ...fs.appendFile.mock.calls];
  return all
    .map((call, i) => ({ order: order[i] ?? 0, data: (call[0] as { data: string }).data }))
    .sort((a, b) => a.order - b.order)
    .map((p) => p.data);
};

beforeEach(() => {
  native.on = true;
  fs.writeFile.mockResolvedValue({ uri: 'file:///caches/plansays-export/plansays.json' });
  fs.appendFile.mockResolvedValue(undefined);
  fs.getUri.mockResolvedValue({ uri: 'file:///caches/plansays-export/plansays.json' });
  fs.rmdir.mockResolvedValue(undefined);
  settings.shareFile.mockResolvedValue({ completed: true });
});

afterEach(() => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe('saving an export', () => {
  it('writes the file in pieces and shares it', async () => {
    const part = 'a'.repeat(600_000);
    await saveFile(FILE, chunks(part, part, part));
    const all = pieces();
    expect(all.join('')).toBe(part.repeat(3));
    expect(Math.max(...all.map((p) => p.length))).toBeLessThanOrEqual(1_000_000);
    expect(fs.writeFile).toHaveBeenCalledTimes(1);
    expect(fs.writeFile.mock.calls[0]?.[0]).toMatchObject({
      path: 'plansays-export/plansays.json',
      directory: 'CACHE',
      encoding: 'utf8',
      recursive: true,
    });
    expect(fs.appendFile).toHaveBeenCalledTimes(all.length - 1);
    expect(fs.writeFile.mock.invocationCallOrder[0]).toBeLessThan(
      fs.appendFile.mock.invocationCallOrder[0] ?? 0,
    );
    expect(fs.appendFile.mock.invocationCallOrder.at(-1)).toBeLessThan(
      settings.shareFile.mock.invocationCallOrder[0] ?? 0,
    );
    expect(settings.shareFile).toHaveBeenCalledWith({
      path: 'file:///caches/plansays-export/plansays.json',
    });
    expect(settings.shareFile.mock.invocationCallOrder[0]).toBeLessThan(
      fs.rmdir.mock.invocationCallOrder.at(-1) ?? 0,
    );
    expect(fs.rmdir).toHaveBeenLastCalledWith({
      path: 'plansays-export',
      directory: 'CACHE',
      recursive: true,
    });
  });

  it('cuts one large chunk into pieces of at most 1,000,000 characters', async () => {
    const big = 'b'.repeat(2_500_000);
    await saveFile(FILE, chunks(big));
    const all = pieces();
    expect(all.join('')).toBe(big);
    expect(Math.max(...all.map((p) => p.length))).toBeLessThanOrEqual(1_000_000);
  });

  it('does not split an emoji across two pieces', async () => {
    const text = 'c'.repeat(999_999) + '😀' + 'd'.repeat(10);
    await saveFile(FILE, chunks(text));
    const all = pieces();
    expect(all.join('')).toBe(text);
    for (const piece of all) {
      expect(piece.length).toBeLessThanOrEqual(1_000_000);
      expect(piece).not.toMatch(LONE_SURROGATE);
    }
  });

  it('keeps a byte-order mark at the start of the file', async () => {
    await saveFile(FILE, chunks('﻿id,date\n'));
    expect(pieces()[0]?.startsWith('﻿')).toBe(true);
  });

  it('still creates a file when there are no chunks', async () => {
    await saveFile(FILE, chunks());
    expect(pieces()).toEqual(['']);
    expect(settings.shareFile).toHaveBeenCalledTimes(1);
  });

  it('resolves true when the runner completed the share', async () => {
    await expect(saveFile(FILE, chunks('x'))).resolves.toBe(true);
  });

  it('resolves false when the runner closed the share sheet without sharing', async () => {
    settings.shareFile.mockResolvedValue({ completed: false });
    await expect(saveFile(FILE, chunks('x'))).resolves.toBe(false);
    expect(fs.rmdir).toHaveBeenCalledTimes(2);
  });

  it.each([{}, { completed: 'yes' }])('rejects when the share sheet answers %j', async (answer) => {
    settings.shareFile.mockResolvedValue(answer);
    await expect(saveFile(FILE, chunks('x'))).rejects.toThrow('no answer');
    expect(fs.rmdir).toHaveBeenCalledTimes(2);
  });

  it('removes the file when sharing fails, and rejects with the same error', async () => {
    const failure = new Error('no view controller');
    settings.shareFile.mockRejectedValue(failure);
    await expect(saveFile(FILE, chunks('x'))).rejects.toBe(failure);
    expect(fs.rmdir).toHaveBeenCalledTimes(2);
  });

  it('removes the file when the chunks fail midway, without sharing', async () => {
    const failure = new Error('bad run');
    async function* broken() {
      yield 'x'.repeat(1_200_000);
      throw failure;
    }
    await expect(saveFile(FILE, broken())).rejects.toBe(failure);
    expect(settings.shareFile).not.toHaveBeenCalled();
    expect(fs.rmdir).toHaveBeenCalledTimes(2);
  });

  it('only warns when the folder cannot be removed afterwards', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    fs.rmdir.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('busy'));
    await expect(saveFile(FILE, chunks('x'))).resolves.toBe(true);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('downloads the file in the browser', async () => {
    native.on = false;
    const urls = { create: vi.fn(() => 'blob:export'), revoke: vi.fn() };
    vi.stubGlobal('URL', { createObjectURL: urls.create, revokeObjectURL: urls.revoke });
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);
    vi.useFakeTimers();
    try {
      await expect(saveFile(FILE, chunks('{"a":', '1}'))).resolves.toBe(true);
      const anchor = click.mock.contexts[0] as HTMLAnchorElement;
      expect(anchor.download).toBe('plansays.json');
      expect(anchor.href).toBe('blob:export');
      const blob = (urls.create.mock.calls[0] as unknown as [Blob])[0];
      expect(await blob.text()).toBe('{"a":1}');
      expect(blob.type).toBe('application/json');
      await vi.advanceTimersByTimeAsync(59_999);
      expect(urls.revoke).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(urls.revoke).toHaveBeenCalledWith('blob:export');
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
    expect(fs.writeFile).not.toHaveBeenCalled();
  });
});

describe('clearing leftover exports', () => {
  it('removes the export folder', async () => {
    await clearExports();
    expect(fs.rmdir).toHaveBeenCalledWith({
      path: 'plansays-export',
      directory: 'CACHE',
      recursive: true,
    });
  });

  it('ignores a missing folder when clearing', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    fs.rmdir.mockRejectedValue(codedError('OS-PLUG-FILE-0008'));
    await expect(clearExports()).resolves.toBeUndefined();
    expect(warn).not.toHaveBeenCalled();
  });

  it('warns but never throws on another failure', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    fs.rmdir.mockRejectedValue(new Error('busy'));
    await expect(clearExports()).resolves.toBeUndefined();
    // The folder of today and the one from before the new name
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it('does nothing in the browser', async () => {
    native.on = false;
    await clearExports();
    expect(fs.rmdir).not.toHaveBeenCalled();
  });
});
