import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { runWipe } from './run';
import { useWipe } from './useWipe';

// A delete that worked holds the storage until the restart
vi.mock('./run', () => ({ runWipe: vi.fn() }));
const run = vi.mocked(runWipe);

const render = () => {
  const restart = vi.fn();
  return { ...renderHook(() => useWipe({ restart })), restart };
};

beforeEach(() => run.mockReset().mockResolvedValue('deleted'));

describe('useWipe', () => {
  it('stays deleting until the delete is done, then restarts once', async () => {
    let finish: (result: 'deleted') => void = () => undefined;
    run.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const { result, restart } = render();
    expect(result.current).toMatchObject({ phase: 'closed', failed: false });
    act(() => result.current.open());
    expect(result.current.phase).toBe('open');
    let confirming = Promise.resolve();
    act(() => void (confirming = result.current.confirm()));
    expect(result.current.phase).toBe('deleting');
    expect(restart).not.toHaveBeenCalled();
    await act(async () => {
      finish('deleted');
      await confirming;
    });
    expect(restart).toHaveBeenCalledTimes(1);
    expect(result.current.phase).toBe('deleting');
  });

  it('deletes once when confirmed twice in one tick', async () => {
    const { result, restart } = render();
    act(() => result.current.open());
    await act(
      async () => void (await Promise.all([result.current.confirm(), result.current.confirm()])),
    );
    expect(run).toHaveBeenCalledTimes(1);
    expect(restart).toHaveBeenCalledTimes(1);
  });

  it('ignores cancel while deleting and confirm while closed', async () => {
    let finish: (result: 'deleted') => void = () => undefined;
    run.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const { result } = render();
    await act(() => result.current.confirm());
    expect(run).not.toHaveBeenCalled();
    expect(result.current.phase).toBe('closed');
    act(() => result.current.open());
    act(() => void result.current.confirm());
    act(() => result.current.cancel());
    expect(result.current.phase).toBe('deleting');
    await act(async () => finish('deleted'));
  });

  it('goes back to open without a restart when the delete fails, until opened again', async () => {
    run.mockResolvedValue('failed');
    const { result, restart } = render();
    act(() => result.current.open());
    await act(() => result.current.confirm());
    expect(result.current).toMatchObject({ phase: 'open', failed: true });
    expect(restart).not.toHaveBeenCalled();
    act(() => result.current.cancel());
    expect(result.current.phase).toBe('closed');
    act(() => result.current.open());
    expect(result.current).toMatchObject({ phase: 'open', failed: false });
  });
});
