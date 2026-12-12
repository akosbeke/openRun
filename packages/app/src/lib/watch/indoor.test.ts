import type { RunSession } from '@openrun/engine';
import { vi } from 'vitest';
import { fixturePlans } from '../../test/plans';
import { INDOOR_KEY, loadIndoor, pruneIndoor, saveIndoor } from './indoor';

const plan = fixturePlans.benchmark;
const runs = plan.weeks.flatMap((w) => w.sessions).filter((s): s is RunSession => s.kind === 'run');

function memoryStorage() {
  const items = new Map<string, string>();
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => {
      items.set(key, value);
      return true;
    },
  };
}

describe('indoor', () => {
  it('stores and loads the treadmill session ids', () => {
    const storage = memoryStorage();
    expect(loadIndoor(storage)).toEqual([]);
    expect(saveIndoor(storage, ['a', 'b'])).toBe(true);
    expect(JSON.parse(storage.getItem(INDOOR_KEY) ?? '')).toEqual(['a', 'b']);
    expect(loadIndoor(storage)).toEqual(['a', 'b']);
  });

  it('loads nothing from an unreadable value', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const storage = memoryStorage();
    storage.setItem(INDOOR_KEY, '{');
    expect(loadIndoor(storage)).toEqual([]);
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
    storage.setItem(INDOOR_KEY, '[1, "a"]');
    expect(loadIndoor(storage)).toEqual(['a']);
  });

  it('prunes ids that left the plan or are in the past', () => {
    const [past, current, future] = [runs[0], runs[5], runs[9]];
    if (!past || !current || !future) throw new Error('expected runs');
    const ids = [past.id, current.id, 'gone', future.id];
    expect(pruneIndoor(ids, plan, current.date)).toEqual([current.id, future.id]);
  });
});
