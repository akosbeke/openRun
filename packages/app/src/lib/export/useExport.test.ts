import { act, renderHook } from '@testing-library/react';
import { summarize } from '@plansays/engine';
import type { RunRecord } from '@plansays/engine';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import runFixture from '../../test/fixtures/run.json';
import { RUN_SUMMARIES_KEY } from '../runStore';
import { PLAN_KEY } from '../planStore';
import { UNIT_KEY } from '../unit';
import { saveFile } from './saveFile';
import type { ExportFile } from './saveFile';
import { exportEverything, resetExport, useExport } from './useExport';

vi.mock('./saveFile', () => ({ saveFile: vi.fn() }));

const save = vi.mocked(saveFile);
const drain = async (_file: ExportFile, chunks: AsyncIterable<string>) => {
  for await (const chunk of chunks) void chunk;
  return true;
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-16T12:00:00'));
  localStorage.clear();
  save.mockImplementation(drain);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  act(resetExport);
  save.mockReset();
});

const gate = () => {
  let open: () => void = () => undefined;
  const closed = new Promise<void>((resolve) => (open = resolve));
  return { closed, open };
};

describe('useExport', () => {
  it('names the file by the local date', async () => {
    const { result } = renderHook(() => useExport('1.0.0'));
    await act(() => result.current.run('json'));
    await act(() => result.current.run('csv'));
    expect(save.mock.calls.map(([file]) => file)).toEqual([
      { name: 'plan-says-run-2026-12-16.json', type: 'application/json' },
      { name: 'plan-says-run-runs-2026-12-16.csv', type: 'text/csv' },
    ]);
  });

  it('ignores a second tap while a file is made', async () => {
    const sheet = gate();
    save.mockImplementation(async (file, chunks) => {
      await drain(file, chunks);
      await sheet.closed;
      return true;
    });
    const { result } = renderHook(() => useExport('1.0.0'));
    let first: Promise<void> = Promise.resolve();
    act(() => {
      first = result.current.run('json');
      void result.current.run('json');
      void result.current.run('csv');
    });
    expect(result.current.busy).toBe('json');
    await act(async () => {
      sheet.open();
      await first;
    });
    expect(save).toHaveBeenCalledOnce();
    expect(result.current.busy).toBeUndefined();
  });

  it('keeps the export going and its note when the runner leaves and comes back', async () => {
    localStorage.setItem(PLAN_KEY, '{broken');
    const sheet = gate();
    save.mockImplementation(async (file, chunks) => {
      await drain(file, chunks);
      await sheet.closed;
      return true;
    });
    const left = renderHook(() => useExport('1.0.0'));
    let first: Promise<void> = Promise.resolve();
    act(() => {
      first = left.result.current.run('json');
    });
    left.unmount();

    const { result } = renderHook(() => useExport('1.0.0'));
    expect(result.current.busy).toBe('json');
    await act(() => result.current.run('csv'));
    expect(save).toHaveBeenCalledOnce();
    expect(result.current.busy).toBe('json');

    await act(async () => {
      sheet.open();
      await first;
    });
    expect(result.current.busy).toBeUndefined();
    expect(result.current.note).toBe('gaps');

    localStorage.clear();
    act(() => {
      first = result.current.run('csv');
    });
    expect(result.current.note).toBeUndefined();
    await act(() => first);
  });

  it('notes a gap under the CSV only when it touches the CSV', async () => {
    const { result } = renderHook(() => useExport('1.0.0'));
    localStorage.setItem(UNIT_KEY, 'furlong');
    await act(() => result.current.run('csv'));
    expect(result.current.note).toBeUndefined();
    await act(() => result.current.run('json'));
    expect(result.current.note).toBe('gaps');

    localStorage.setItem(RUN_SUMMARIES_KEY, '{}');
    await act(() => result.current.run('csv'));
    expect(result.current.note).toBe('gaps');
  });

  it('reports gaps found in storage or while writing', async () => {
    localStorage.setItem(PLAN_KEY, '{broken');
    const { result } = renderHook(() => useExport('1.0.0'));
    await act(() => result.current.run('json'));
    expect(result.current.note).toBe('gaps');

    localStorage.clear();
    const run = { ...summarize(runFixture as RunRecord), hasTrack: true };
    localStorage.setItem(RUN_SUMMARIES_KEY, JSON.stringify([run]));
    await act(() => result.current.run('json'));
    expect(result.current.note).toBe('gaps');
  });

  it('reports a failure and can run again', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    save.mockRejectedValueOnce(new Error('disk full'));
    const { result } = renderHook(() => useExport('1.0.0'));
    await act(() => result.current.run('json'));
    expect(result.current.note).toBe('failed');
    expect(result.current.busy).toBeUndefined();
    expect(error).toHaveBeenCalledOnce();

    await act(() => result.current.run('json'));
    expect(result.current.note).toBeUndefined();
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('closing the share sheet leaves no note', async () => {
    const { result } = renderHook(() => useExport('1.0.0'));
    await act(() => result.current.run('csv'));
    expect(result.current.note).toBeUndefined();
    expect(result.current.busy).toBeUndefined();
  });

  it('writes nothing to storage', async () => {
    localStorage.setItem(PLAN_KEY, '{broken');
    const write = vi.spyOn(Storage.prototype, 'setItem');
    const remove = vi.spyOn(Storage.prototype, 'removeItem');
    const { result } = renderHook(() => useExport('1.0.0'));
    await act(() => result.current.run('json'));
    expect(write).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
  });

  it('exporting everything for a flow resolves with its note', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(await act(() => exportEverything('1.0.0'))).toEqual({ note: undefined, shared: true });
    localStorage.setItem(PLAN_KEY, '{broken');
    expect(await act(() => exportEverything('1.0.0'))).toEqual({ note: 'gaps', shared: true });
    save.mockRejectedValueOnce(new Error('disk full'));
    expect(await act(() => exportEverything('1.0.0'))).toEqual({ note: 'failed', shared: false });
  });

  it('exporting everything for a flow reports a share sheet closed without sharing', async () => {
    save.mockImplementationOnce(async (file, chunks) => {
      await drain(file, chunks);
      return false;
    });
    expect(await act(() => exportEverything('1.0.0'))).toEqual({
      note: undefined,
      shared: false,
    });
  });

  it('exporting everything for a flow refuses while another export runs', async () => {
    const { closed, open } = gate();
    save.mockImplementationOnce(() => closed.then(() => true));
    const { result } = renderHook(() => useExport('1.0.0'));
    let first: Promise<void> | undefined;
    act(() => {
      first = result.current.run('json');
    });
    await expect(exportEverything('1.0.0')).rejects.toThrow();
    open();
    await act(() => first ?? Promise.resolve());
  });
});
