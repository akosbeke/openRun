import type { Plan } from '@openrun/engine';
import { advance, lineUp, newChainState, rebuildNext } from '@openrun/training';
import type { ArchivedPlan, ChainState } from '@openrun/training';
import { describe, expect, it } from 'vitest';
import { fixturePlans } from '../test/plans';
import { archivePlan, loadArchive } from './archiveStore';

const NOW = '2027-01-25T08:00:00.000Z';

const chainOf = (plan: Plan): ChainState => rebuildNext(newChainState(plan, 'current'), 'km');

const memoryStorage = () => {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => {
      data.set(k, v);
      return true;
    },
    removeItem: (k: string) => void data.delete(k),
  };
};

describe('advance with the archive store', () => {
  it('a switch retried after a lost plan write archives the plan once', () => {
    const state = chainOf(fixturePlans.benchmark);
    const storage = memoryStorage();
    const archive = (e: ArchivedPlan) => archivePlan(storage, e);
    // The archive entry was written but the plan document was not, so the switch runs again
    advance(state, '2027-01-25', archive, NOW, 'km');
    const retried = advance(state, '2027-01-25', archive, NOW, 'km');
    expect(retried.current.plan.request.kind).toBe('recovery');
    expect(loadArchive(storage).entries.map((e) => e.id)).toEqual([state.currentId]);
  });

  it('a walk retried after a lost plan write archives each plan once', () => {
    const state = chainOf(fixturePlans.benchmark);
    const storage = memoryStorage();
    const archive = (e: ArchivedPlan) => archivePlan(storage, e);
    advance(state, '2027-02-03', archive, NOW, 'km');
    advance(state, '2027-02-03', archive, '2027-02-03T09:00:00.000Z', 'km');
    expect(
      loadArchive(storage)
        .entries.map((e) => e.plan.request.kind)
        .sort(),
    ).toEqual(['race', 'recovery']);
  });

  it('an open-ended base replaced by a lined plan is loaded cut at the day before it', () => {
    const request = fixturePlans.benchmark.request;
    if (request.kind !== 'race') throw new Error('benchmark is a race request');
    const state = lineUp(
      chainOf(fixturePlans.baseOpenEnded),
      { ...request, startDate: '2027-01-06', race: { ...request.race, date: '2027-05-02' } },
      '2026-12-01',
      'km',
    );
    const entries: ArchivedPlan[] = [];
    advance(state, '2027-01-06', (e) => entries.push(e) > 0, NOW, 'km');
    const [entry] = entries;
    if (!entry) throw new Error('expected an archived base');
    const storage = memoryStorage();
    archivePlan(storage, entry);
    const [loaded] = loadArchive(storage).entries;
    const dates = loaded?.plan.weeks.flatMap((w) => w.sessions).map((s) => s.date) ?? [];
    expect(dates.length).toBeGreaterThan(0);
    expect(dates.every((d) => d <= '2027-01-05')).toBe(true);
    expect(loaded?.plan.weeks.at(-1)?.startDate).toBe('2027-01-04');
  });
});
