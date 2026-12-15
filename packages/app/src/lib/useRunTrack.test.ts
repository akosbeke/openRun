import { act, renderHook, waitFor } from '@testing-library/react';
import { summarize } from '@openrun/engine';
import type { RunRecord, RunSummary } from '@openrun/engine';
import { vi } from 'vitest';
import runFixture from '../test/fixtures/run.json';
import { useRunTrack } from './useRunTrack';

const tracks = vi.hoisted(() => ({ read: vi.fn(), write: vi.fn(), remove: vi.fn() }));
vi.mock('./storage', () => ({ trackStore: () => tracks }));

const tempo = runFixture as RunRecord;
const first = summarize(tempo);
const second: RunSummary = { ...first, id: 'run-2' };

afterEach(() => vi.resetAllMocks());

describe('useRunTrack', () => {
  it('is ready with no points for a run without a track, without reading', () => {
    const { result } = renderHook(() => useRunTrack({ ...first, hasTrack: false }));
    expect(result.current).toEqual({ kind: 'ready', track: [] });
    expect(tracks.read).not.toHaveBeenCalled();
  });

  it('loads the track, then is ready with it', async () => {
    tracks.read.mockResolvedValue(JSON.stringify(tempo.track));
    const { result } = renderHook(() => useRunTrack(first));
    expect(result.current).toEqual({ kind: 'loading' });
    await waitFor(() => expect(result.current).toEqual({ kind: 'ready', track: tempo.track }));
  });

  it('is unreadable when the track is missing', async () => {
    tracks.read.mockResolvedValue(undefined);
    const { result } = renderHook(() => useRunTrack(first));
    await waitFor(() => expect(result.current).toEqual({ kind: 'unreadable' }));
  });

  it('ignores a track read for a run the screen has left', async () => {
    let finishFirst: (data: string) => void = () => undefined;
    tracks.read.mockImplementation((id: string) =>
      id === first.id
        ? new Promise<string>((resolve) => (finishFirst = resolve))
        : new Promise<string>(() => undefined),
    );
    const { result, rerender } = renderHook(({ run }) => useRunTrack(run), {
      initialProps: { run: first },
    });
    rerender({ run: second });
    await act(async () => finishFirst(JSON.stringify(tempo.track)));
    expect(result.current).toEqual({ kind: 'loading' });
  });

  it('keeps the track of the run shown when an earlier read for another run ends late', async () => {
    let finishSecond: (data: string) => void = () => undefined;
    tracks.read.mockImplementation((id: string) =>
      id === second.id
        ? new Promise<string>((resolve) => (finishSecond = resolve))
        : Promise.resolve(JSON.stringify(tempo.track)),
    );
    const { result, rerender } = renderHook(({ run }) => useRunTrack(run), {
      initialProps: { run: first },
    });
    rerender({ run: second });
    rerender({ run: first });
    await waitFor(() => expect(result.current).toEqual({ kind: 'ready', track: tempo.track }));
    await act(async () => finishSecond('[]'));
    expect(result.current).toEqual({ kind: 'ready', track: tempo.track });
  });
});
