import { act, renderHook, waitFor } from '@testing-library/react';
import { vi } from 'vitest';
import { useHealthBirthDate } from './useHealthBirthDate';

const plugin = vi.hoisted(() => ({ birthDate: vi.fn() }));
vi.mock('@plansays/capacitor-watch', () => ({ RunImport: plugin }));
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => true } }));

beforeEach(() => plugin.birthDate.mockResolvedValue({ birthDate: '1990-06-01' }));
afterEach(() => vi.resetAllMocks());

describe('useHealthBirthDate', () => {
  it('reads the birth date once while the import is on and it is wanted', async () => {
    const { result, rerender } = renderHook(({ wanted }) => useHealthBirthDate(wanted, true), {
      initialProps: { wanted: true },
    });
    await waitFor(() => expect(result.current).toBe('1990-06-01'));
    rerender({ wanted: false });
    rerender({ wanted: true });
    expect(plugin.birthDate).toHaveBeenCalledTimes(1);
  });

  it('does not read while the import is off', () => {
    renderHook(() => useHealthBirthDate(true, false));
    expect(plugin.birthDate).not.toHaveBeenCalled();
  });

  it('forgets the birth date when the import turns off, and reads it again when it turns on', async () => {
    const { result, rerender } = renderHook(({ on }) => useHealthBirthDate(true, on), {
      initialProps: { on: true },
    });
    await waitFor(() => expect(result.current).toBe('1990-06-01'));
    rerender({ on: false });
    await waitFor(() => expect(result.current).toBeUndefined());
    rerender({ on: true });
    await waitFor(() => expect(result.current).toBe('1990-06-01'));
    expect(plugin.birthDate).toHaveBeenCalledTimes(2);
  });

  it('ignores a read that finishes after the import turned off', async () => {
    let finish: (v: { birthDate: string }) => void = () => undefined;
    plugin.birthDate.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    const { result, rerender } = renderHook(({ on }) => useHealthBirthDate(true, on), {
      initialProps: { on: true },
    });
    rerender({ on: false });
    await act(async () => finish({ birthDate: '1990-06-01' }));
    expect(result.current).toBeUndefined();
  });

  it('drops a birth date that gives no valid age, and keeps the age out of the log', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const born = `${new Date().getFullYear() - 5}-01-01`;
    plugin.birthDate.mockResolvedValue({ birthDate: born });
    const { result } = renderHook(() => useHealthBirthDate(true, true));
    await waitFor(() => expect(warn).toHaveBeenCalledOnce());
    expect(warn.mock.calls[0]).toEqual(['Ignoring the Health birth date: invalid hr.birthDate']);
    expect(result.current).toBeUndefined();
    warn.mockRestore();
  });
});
