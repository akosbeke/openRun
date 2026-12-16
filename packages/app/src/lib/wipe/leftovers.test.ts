import { describe, expect, it } from 'vitest';
import { ARCHIVE_KEY, ARCHIVE_REJECTED_KEY } from '../archiveStore';
import { FITNESS_KEY, FITNESS_REJECTED_KEY } from '../fitnessLog';
import { LEGACY_KEY, PLAN_KEY, REJECTED_KEY } from '../planStore';
import { RUNS_REJECTED_KEY, RUN_SUMMARIES_KEY } from '../runStore';
import { DRAFT_KEY } from '../setup/storage';
import { THEME_KEY } from '../theme';
import { UNIT_KEY } from '../unit';
import { CLEAR_KEY } from '../watch/sync';
import { hasLeftovers } from './leftovers';

const storage = (values: Record<string, string>, loaded = true) => ({
  getItem: (key: string) => values[key] ?? null,
  loaded: () => loaded,
});

describe('hasLeftovers', () => {
  it.each([
    PLAN_KEY,
    LEGACY_KEY,
    REJECTED_KEY,
    ARCHIVE_KEY,
    ARCHIVE_REJECTED_KEY,
    FITNESS_KEY,
    FITNESS_REJECTED_KEY,
    RUN_SUMMARIES_KEY,
    RUNS_REJECTED_KEY,
  ])('finds %s, even when it cannot be read', (key) => {
    expect(hasLeftovers(storage({ [key]: 'garbage' }))).toBe(true);
  });

  it('assumes there is data when stored files could not be read', () => {
    expect(hasLeftovers(storage({}, false))).toBe(true);
  });

  it('finds nothing in empty storage or an empty run list', () => {
    expect(hasLeftovers(storage({}))).toBe(false);
    expect(hasLeftovers(storage({ [RUN_SUMMARIES_KEY]: '[]' }))).toBe(false);
  });

  it('does not count what a new setup stores itself', () => {
    const values = { [UNIT_KEY]: 'mi', [THEME_KEY]: 'dark', [DRAFT_KEY]: '{}', [CLEAR_KEY]: '1' };
    expect(hasLeftovers(storage(values))).toBe(false);
  });
});
