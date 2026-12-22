import { describe, expect, it } from 'vitest';
import { emptyDraft } from './draft';
import { firstIncomplete } from './steps';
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
  it.each([
    ['an unknown kind', { kind: 'bogus' }],
    ['an answer section that is not an object', { race: 'x' }],
    ['an answer section that is null', { week: null }],
    ['an answer section that is a list', { fitness: [] }],
    ['a start date that is not a date', { startDate: '2026-13-01' }],
    ['a start date that is not a string', { startDate: 20261201 }],
    ['an unknown mode', { mode: 'other' }],
  ])('discards a draft with %s', (_case, fields) => {
    const stored = JSON.stringify({ v: 1, mode: 'first', ...fields });
    expect(loadDraft(storeOf(stored))).toBeUndefined();
  });
  it('reads a next-plan draft', () => {
    expect(loadDraft(storeOf('{ "v": 1, "mode": "next" }'))).toEqual(emptyDraft('next'));
  });
  it('reads a complete draft as it was stored before texts moved out of the app', () => {
    const stored =
      '{"v":1,"mode":"new","kind":"race","race":{"date":"2027-01-24","distance":{"customM":15000},"elevation":"hilly","name":"Park 15"},"you":{"level":4,"injuryHistory":false},"week":{"runsPerWeek":3,"availableDays":["mon","wed","sat"],"longRunDay":"sat"},"fitness":{"result":"none","weeklyVolumeKm":20,"longestRunKm":8},"startDate":"2026-11-23","strength":{"mode":"checklist","sessionsPerWeek":1,"availableDays":["tue"],"legDay":"separate","focus":"overall","minutes":30,"equipment":"dumbbells"},"style":{"volume":"progressive","difficulty":"balanced"}}';
    const draft = loadDraft(storeOf(stored));
    expect(draft).toEqual(JSON.parse(stored));
    expect(draft && firstIncomplete(draft)).toBe('preview');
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
