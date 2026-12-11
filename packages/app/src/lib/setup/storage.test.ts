import { describe, expect, it } from 'vitest';
import { emptyDraft } from './draft';
import { DRAFT_KEY, clearDraft, loadDraft, saveDraft } from './storage';

const storeOf = (value: string | null) => ({ getItem: () => value });

describe('loadDraft', () => {
  it('returns undefined when nothing is stored', () => {
    expect(loadDraft(storeOf(null))).toBeUndefined();
  });
  it('discards corrupt JSON', () => {
    expect(loadDraft(storeOf('{'))).toBeUndefined();
  });
  it('discards a draft of another version', () => {
    expect(loadDraft(storeOf('{ "v": 2 }'))).toBeUndefined();
  });
  it('discards stored values that are not objects', () => {
    expect(loadDraft(storeOf('null'))).toBeUndefined();
    expect(loadDraft(storeOf('3'))).toBeUndefined();
  });
  it('reads back what saveDraft wrote', () => {
    const data = new Map<string, string>();
    const d = { ...emptyDraft('new'), kind: 'base' as const };
    saveDraft({ setItem: (k, v) => void data.set(k, v) }, d);
    expect(data.has(DRAFT_KEY)).toBe(true);
    expect(loadDraft({ getItem: (k) => data.get(k) ?? null })).toEqual(d);
  });
});

describe('clearDraft', () => {
  it('removes the stored draft', () => {
    const removed: string[] = [];
    clearDraft({ removeItem: (k) => void removed.push(k) });
    expect(removed).toEqual([DRAFT_KEY]);
  });
});
