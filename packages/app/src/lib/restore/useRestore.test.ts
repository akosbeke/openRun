import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import exampleJson from '../export/example-export.json';
import { EXPORT_VERSION } from '../export/json';
import { readStorage } from '../storage';
import { readRestoreFile } from './read';
import type { RestoreFile } from './read';
import { previewRestore, runRestore } from './run';
import type { RestoreResult } from './run';
import { useRestore } from './useRestore';

// Only the end is faked: a restore that worked holds the storage until the restart
vi.mock('./run', async (original) => {
  const run = await original<typeof import('./run')>();
  return { previewRestore: vi.fn(run.previewRestore), runRestore: vi.fn() };
});
const run = vi.mocked(runRestore);

const savedAt = (exportedAt: string) => JSON.stringify({ ...exampleJson, exportedAt });
const fileOf = (text: string) => new File([text], 'plansays.json', { type: 'application/json' });
const example = () => fileOf(JSON.stringify(exampleJson));

function gate<T>() {
  let open: (value: T) => void = () => undefined;
  const closed = new Promise<T>((resolve) => (open = resolve));
  return { closed, open };
}

// A file whose text arrives when the test says so
function slowFile() {
  const { closed, open } = gate<string>();
  return { file: Object.assign(fileOf(''), { text: () => closed }), open };
}

const render = () => {
  const restart = vi.fn();
  return { ...renderHook(() => useRestore(restart)), restart };
};

async function previewed() {
  const view = render();
  await act(() => view.result.current.pick(example()));
  expect(view.result.current.phase).toBe('preview');
  return view;
}

beforeEach(() => {
  localStorage.clear();
  run.mockReset().mockResolvedValue('restored');
  vi.mocked(previewRestore).mockClear();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

describe('useRestore', () => {
  it('goes from reading to the preview, then restores and restarts once', async () => {
    const { result, restart } = render();
    expect(result.current).toMatchObject({ phase: 'idle', summary: undefined, problem: undefined });
    let picking = Promise.resolve();
    act(() => void (picking = result.current.pick(example())));
    expect(result.current.phase).toBe('reading');
    await act(() => picking);
    expect(result.current.phase).toBe('preview');
    expect(result.current.summary).toMatchObject({ plan: { kind: 'restored' }, runsAdded: 2 });
    expect(run).not.toHaveBeenCalled();

    const { closed, open } = gate<RestoreResult>();
    run.mockReturnValue(closed);
    let restoring = Promise.resolve();
    act(() => void (restoring = result.current.confirm()));
    expect(result.current.phase).toBe('restoring');
    expect(result.current.summary?.runsAdded).toBe(2);
    expect(restart).not.toHaveBeenCalled();
    await act(async () => {
      open('restored');
      await restoring;
    });
    expect(restart).toHaveBeenCalledOnce();
    expect(result.current.phase).toBe('restoring');
  });

  it('restores once when confirm is called twice', async () => {
    const { result, restart } = await previewed();
    await act(async () => {
      const { confirm } = result.current;
      await Promise.all([confirm(), confirm()]);
    });
    expect(run).toHaveBeenCalledOnce();
    expect(restart).toHaveBeenCalledOnce();
  });

  it('restores nothing without a preview, such as after cancel', async () => {
    const { result } = await previewed();
    act(() => result.current.cancel());
    expect(result.current).toMatchObject({ phase: 'idle', summary: undefined });
    await act(() => result.current.confirm());
    expect(run).not.toHaveBeenCalled();
  });

  it('ignores cancel while restoring', async () => {
    const { closed, open } = gate<RestoreResult>();
    run.mockReturnValue(closed);
    const { result, restart } = await previewed();
    let restoring = Promise.resolve();
    act(() => void (restoring = result.current.confirm()));
    act(() => result.current.cancel());
    expect(result.current.phase).toBe('restoring');
    await act(() => result.current.pick(fileOf('x')));
    expect(result.current.phase).toBe('restoring');
    await act(async () => {
      open('restored');
      await restoring;
    });
    expect(restart).toHaveBeenCalledOnce();
  });

  it.each([
    ['notExport', '{"format":"other"}'],
    ['older', JSON.stringify({ ...exampleJson, version: 4 })],
    ['newer', JSON.stringify({ ...exampleJson, version: EXPORT_VERSION + 1 })],
  ])('stays idle and says why for %s', async (problem, text) => {
    const { result } = render();
    await act(() => result.current.pick(fileOf(text)));
    expect(result.current).toMatchObject({ phase: 'idle', summary: undefined, problem });
  });

  it('says it failed when the file cannot be read, and logs no message', async () => {
    const { result } = render();
    const file = Object.assign(fileOf(''), { text: () => Promise.reject(new Error('gone')) });
    await act(() => result.current.pick(file));
    expect(result.current).toMatchObject({ phase: 'idle', problem: 'failed' });
    expect(vi.mocked(console.error).mock.calls).toEqual([
      ['Could not read the file to restore.', 'Error'],
    ]);
  });

  it('says it failed when a file is nested too deep to check, without logging it', async () => {
    const { result } = render();
    const deep = `${'['.repeat(100_000)}${']'.repeat(100_000)}`;
    await act(() =>
      result.current.pick(fileOf(`{"format":"plansays-export","version":5,"fitness":${deep}}`)),
    );
    expect(result.current).toMatchObject({ phase: 'idle', problem: 'failed' });
    expect(vi.mocked(console.error).mock.calls).toEqual([
      ['Could not read the file to restore.', 'RangeError'],
    ]);
  });

  it('says it failed when the preview cannot be made', async () => {
    vi.mocked(previewRestore).mockRejectedValueOnce(new Error('from the file'));
    const { result } = render();
    await act(() => result.current.pick(example()));
    expect(result.current).toMatchObject({ phase: 'idle', problem: 'failed' });
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain('from the file');
  });

  it('refuses while stored files are unreadable', async () => {
    vi.spyOn(readStorage, 'loaded').mockReturnValue(false);
    const { result } = render();
    await act(() => result.current.pick(example()));
    expect(result.current).toMatchObject({ phase: 'idle', problem: 'unreadableHere' });
    expect(previewRestore).not.toHaveBeenCalled();
  });

  it.each([
    ['noSpace', 'tooBig'],
    ['failed', 'failed'],
  ] as const)('after a restore that ended in %s, says %s', async (ended, problem) => {
    run.mockResolvedValue(ended);
    const { result, restart } = await previewed();
    await act(() => result.current.confirm());
    expect(result.current).toMatchObject({ phase: 'idle', summary: undefined, problem });
    expect(restart).not.toHaveBeenCalled();
  });

  it('clears the last problem when another file is picked', async () => {
    const { result } = render();
    await act(() => result.current.pick(fileOf('x')));
    expect(result.current.problem).toBe('notExport');
    let picking = Promise.resolve();
    act(() => void (picking = result.current.pick(example())));
    expect(result.current.problem).toBeUndefined();
    await act(() => picking);
    expect(result.current).toMatchObject({ phase: 'preview', problem: undefined });
  });

  it.each([
    ['before', [0, 1]],
    ['after', [1, 0]],
  ])('shows the newest pick when an earlier one is read %s it', async (_when, order) => {
    const { result } = render();
    const dates = ['2026-12-01T08:00:00.000Z', '2026-12-09T08:00:00.000Z'];
    const picks = dates.map((date) => ({ ...slowFile(), text: savedAt(date) }));
    const done: Promise<void>[] = [];
    act(() => picks.forEach(({ file }) => done.push(result.current.pick(file))));
    for (const i of order) {
      await act(async () => {
        picks[i]?.open(picks[i].text);
        await done[i];
      });
      expect(result.current.phase).toBe(i === 0 && order[0] === 0 ? 'reading' : 'preview');
    }
    expect(result.current.summary?.savedAt).toBe(dates[1]);
    expect(previewRestore).toHaveBeenCalledOnce();
  });

  it('drops a file that is cancelled while it is read', async () => {
    const { result } = render();
    const { file, open } = slowFile();
    let picking = Promise.resolve();
    act(() => void (picking = result.current.pick(file)));
    act(() => result.current.cancel());
    await act(async () => {
      open(JSON.stringify(exampleJson));
      await picking;
    });
    expect(result.current.phase).toBe('idle');
  });

  it('drops a preview that is cancelled while it is made', async () => {
    const summary = await previewRestore(
      readRestoreFile(JSON.stringify(exampleJson), '2026-12-16') as RestoreFile,
      new Date(),
    );
    const { closed, open } = gate<typeof summary>();
    vi.mocked(previewRestore).mockClear().mockReturnValueOnce(closed);
    const { result } = render();
    let picking = Promise.resolve();
    act(() => void (picking = result.current.pick(example())));
    await vi.waitFor(() => expect(previewRestore).toHaveBeenCalledOnce());
    act(() => result.current.cancel());
    await act(async () => {
      open(summary);
      await picking;
    });
    expect(result.current.phase).toBe('idle');
  });

  it('lets the browser paint before it reads the file', async () => {
    const { result } = render();
    const file = Object.assign(fileOf(''), { text: async () => JSON.stringify(exampleJson) });
    const readWhenPainted = await act(async () => {
      const picking = result.current.pick(file);
      const painted = new Promise<boolean>((resolve) =>
        setTimeout(() => resolve(vi.mocked(previewRestore).mock.calls.length > 0), 0),
      );
      await picking;
      return painted;
    });
    expect(readWhenPainted).toBe(false);
    expect(result.current.phase).toBe('preview');
  });

  it('stops quietly when the screen is left while a file is read', async () => {
    const { result, unmount } = render();
    const { file, open } = slowFile();
    let picking = Promise.resolve();
    act(() => void (picking = result.current.pick(file)));
    unmount();
    open(JSON.stringify(exampleJson));
    await picking;
    expect(previewRestore).not.toHaveBeenCalled();
    expect(console.error).not.toHaveBeenCalled();
  });

  it('still restarts when the screen is left during the restore', async () => {
    const { closed, open } = gate<RestoreResult>();
    run.mockReturnValue(closed);
    const { result, restart, unmount } = await previewed();
    let restoring = Promise.resolve();
    act(() => void (restoring = result.current.confirm()));
    unmount();
    open('restored');
    await restoring;
    expect(restart).toHaveBeenCalledOnce();
    expect(console.error).not.toHaveBeenCalled();
  });

  it('does not call a restart that throws a failed restore', async () => {
    const { result, restart } = await previewed();
    restart.mockImplementation(() => {
      throw new Error('no reload');
    });
    await act(() => expect(result.current.confirm()).rejects.toThrow('no reload'));
    expect(result.current).toMatchObject({ phase: 'restoring', problem: undefined });
  });

  it('opens today in a fresh app by default', async () => {
    window.location.hash = '#/settings';
    const hashes: string[] = [];
    vi.spyOn(window.location, 'reload').mockImplementation(
      () => void hashes.push(window.location.hash),
    );
    const { result } = renderHook(() => useRestore());
    await act(() => result.current.pick(example()));
    await act(() => result.current.confirm());
    expect(hashes).toEqual(['#/today']);
  });
});
