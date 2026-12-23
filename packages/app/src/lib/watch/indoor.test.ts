import { generatePlan } from '@plansays/engine';
import type { RunSession } from '@plansays/engine';
import { vi } from 'vitest';
import { fixturePlans } from '../../test/plans';
import { INDOOR_KEY, loadIndoor, pruneIndoor, pruneTakenOver, saveIndoor } from './indoor';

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

  it('drops a choice on a base session after its follower takes over, which shares its id', () => {
    const base = fixturePlans.baseOpenEnded;
    const follower = generatePlan({ ...base.request, startDate: '2026-12-23' });
    const taken = '2026-12-23-run-1';
    expect(follower.weeks[0]?.sessions.some((s) => s.id === taken)).toBe(true);
    const ids = ['2026-12-21-run-1', taken, '2026-12-25-run-1', 'other'];
    expect(pruneTakenOver(ids, base, follower)).toEqual(['2026-12-21-run-1', 'other']);
    expect(pruneTakenOver(ids, base, undefined)).toEqual(ids);
  });
});
