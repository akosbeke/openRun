import { act, renderHook } from '@testing-library/react';
import { beforeEach } from 'vitest';
import { DRAFT_KEY } from '../../lib/setup/storage';
import { applyPatch, useSetupDraft } from './useSetupDraft';

beforeEach(() => localStorage.clear());

describe('useSetupDraft', () => {
  it('saves each change to storage', () => {
    const { result } = renderHook(() => useSetupDraft(() => ({ v: 1, mode: 'new' })));
    act(() => result.current[1]({ kind: 'base' }));
    expect(JSON.parse(localStorage.getItem(DRAFT_KEY) ?? 'null')).toEqual({
      v: 1,
      mode: 'new',
      kind: 'base',
    });
  });

  it('clears the stored draft, and keeps the answers on screen until setup is left', () => {
    const { result } = renderHook(() => useSetupDraft(() => ({ v: 1, mode: 'new' })));
    act(() => result.current[1]({ kind: 'base', base: { ceilingKm: 40 } }));
    act(() => result.current[2]());
    expect(result.current[0]).toEqual({ v: 1, mode: 'new', kind: 'base', base: { ceilingKm: 40 } });
    expect(localStorage.getItem(DRAFT_KEY)).toBeNull();
  });

  it('removes a key set to undefined instead of keeping it', () => {
    const { result } = renderHook(() => useSetupDraft(() => ({ v: 1, mode: 'new' })));
    act(() => result.current[1]({ kind: 'base', startDate: '2026-12-14' }));
    act(() => result.current[1]({ startDate: undefined }));
    expect('startDate' in result.current[0]).toBe(false);
    expect(result.current[0]).toEqual({ v: 1, mode: 'new', kind: 'base' });
  });
});

describe('applyPatch', () => {
  it('removes answers set to undefined and never lets a patch touch the version or mode', () => {
    const d = { v: 1, mode: 'new', kind: 'base', startDate: '2026-12-14' } as const;
    expect(applyPatch(d, { startDate: undefined })).toEqual({ v: 1, mode: 'new', kind: 'base' });
    // @ts-expect-error the version is not an answer
    applyPatch(d, { v: undefined });
    // @ts-expect-error the mode is not an answer
    applyPatch(d, { mode: undefined });
  });
});
