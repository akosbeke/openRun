import { act, renderHook, waitFor } from '@testing-library/react';
import { summarize } from '@openrun/engine';
import type { RunRecord, RunSummary } from '@openrun/engine';
import { vi } from 'vitest';
import runFixture from '../test/fixtures/run.json';
import { useRunTrack } from './useRunTrack';

const tracks = vi.hoisted(() => ({ read: vi.fn(), write: vi.fn(), remove: vi.fn() }));
vi.mock('./storage', () => ({ trackStore: () => tracks }));

const tempo = runFixture as RunRecord;
// The track read last is kept between tests, so each has its own runs
let count = 0;
const newRun = (): RunSummary => ({ ...summarize(tempo), id: `run-${++count}` });
let first = newRun();
let second = newRun();

beforeEach(() => {
  first = newRun();
  second = newRun();
});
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

  it('shows the run read last at once, and still reads it again', async () => {
    tracks.read.mockResolvedValue(JSON.stringify(tempo.track));
    const { result, unmount } = renderHook(() => useRunTrack(first));
    await waitFor(() => expect(result.current.kind).toBe('ready'));
    unmount();

    const shown: string[] = [];
    const again = renderHook(() => {
      const state = useRunTrack(first);
      shown.push(state.kind);
      return state;
    });
    expect(shown[0]).toBe('ready');
    expect(again.result.current).toEqual({ kind: 'ready', track: tempo.track });
    expect(tracks.read).toHaveBeenCalledTimes(2);
    await act(() => Promise.resolve());
  });

  it('starts another run than the one read last without a track', async () => {
    tracks.read.mockResolvedValueOnce(JSON.stringify(tempo.track));
    const { result, unmount } = renderHook(() => useRunTrack(first));
    await waitFor(() => expect(result.current.kind).toBe('ready'));
    unmount();
    tracks.read.mockReturnValue(new Promise(() => undefined));
    expect(renderHook(() => useRunTrack(second)).result.current).toEqual({ kind: 'loading' });
  });

  it('replaces the track read last when the new read finds it unreadable', async () => {
    tracks.read.mockResolvedValueOnce(JSON.stringify(tempo.track));
    const { result, unmount } = renderHook(() => useRunTrack(first));
    await waitFor(() => expect(result.current.kind).toBe('ready'));
    unmount();
    tracks.read.mockResolvedValue(undefined);
    const again = renderHook(() => useRunTrack(first));
    await waitFor(() => expect(again.result.current).toEqual({ kind: 'unreadable' }));
  });

  it('starts loading again when the track read last was found unreadable since', async () => {
    tracks.read.mockResolvedValueOnce(JSON.stringify(tempo.track));
    const { result, unmount } = renderHook(() => useRunTrack(first));
    await waitFor(() => expect(result.current.kind).toBe('ready'));
    unmount();
    tracks.read.mockResolvedValueOnce(undefined);
    const gone = renderHook(() => useRunTrack(first));
    await waitFor(() => expect(gone.result.current).toEqual({ kind: 'unreadable' }));
    gone.unmount();
    tracks.read.mockReturnValue(new Promise(() => undefined));
    expect(renderHook(() => useRunTrack(first)).result.current).toEqual({ kind: 'loading' });
  });

  it('starts loading again when the read of the track read last failed', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    tracks.read.mockResolvedValueOnce(JSON.stringify(tempo.track));
    const { result, unmount } = renderHook(() => useRunTrack(first));
    await waitFor(() => expect(result.current.kind).toBe('ready'));
    unmount();
    tracks.read.mockRejectedValueOnce(new Error('disk'));
    const failed = renderHook(() => useRunTrack(first));
    await waitFor(() => expect(failed.result.current).toEqual({ kind: 'unreadable' }));
    failed.unmount();
    tracks.read.mockReturnValue(new Promise(() => undefined));
    expect(renderHook(() => useRunTrack(first)).result.current).toEqual({ kind: 'loading' });
  });
});
