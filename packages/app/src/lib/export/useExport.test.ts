import { act, renderHook } from '@testing-library/react';
import { summarize } from '@openrun/engine';
import type { RunRecord } from '@openrun/engine';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import runFixture from '../../test/fixtures/run.json';
import { RUN_SUMMARIES_KEY } from '../runStore';
import { PLAN_KEY } from '../planStore';
import { saveFile } from './saveFile';
import type { ExportFile } from './saveFile';
import { useExport } from './useExport';

vi.mock('./saveFile', () => ({ saveFile: vi.fn() }));

const save = vi.mocked(saveFile);
const drain = async (_file: ExportFile, chunks: AsyncIterable<string>) => {
  for await (const chunk of chunks) void chunk;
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
      { name: 'openrun-2026-12-16.json', type: 'application/json' },
      { name: 'openrun-runs-2026-12-16.csv', type: 'text/csv' },
    ]);
  });

  it('ignores a second tap while a file is made', async () => {
    const sheet = gate();
    save.mockImplementation(async (file, chunks) => {
      await drain(file, chunks);
      await sheet.closed;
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
});
