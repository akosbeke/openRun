import type { FitnessEntry, Plan } from '@openrun/engine';
import { nextFitnessLog, newChainState } from '@openrun/training';
import { afterEach, vi } from 'vitest';
import { fixturePlans } from '../test/plans';
import { FITNESS_KEY, FITNESS_REJECTED_KEY, loadFitnessLog, saveFitnessLog } from './fitnessLog';

const benchmark = fixturePlans.benchmark;

const memoryStorage = (entries: Record<string, string> = {}) => {
  const data = new Map(Object.entries(entries));
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => {
      data.set(k, v);
      return true;
    },
    removeItem: (k: string) => void data.delete(k),
  };
};

const seedOf = (plan: Plan) =>
  nextFitnessLog([], undefined, newChainState(plan, 'current'), '2026-12-11');

afterEach(() => vi.restoreAllMocks());

describe('loadFitnessLog', () => {
  it('reports none when nothing is stored', () => {
    expect(loadFitnessLog(memoryStorage())).toEqual({ kind: 'none' });
  });

  it('copies an unreadable log aside', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const storage = memoryStorage({ [FITNESS_KEY]: '{"x":1}' });
    expect(loadFitnessLog(storage)).toEqual({ kind: 'rejected', kept: true });
    expect(storage.data.get(FITNESS_REJECTED_KEY)).toBe('{"x":1}');
    expect(warn).toHaveBeenCalled();
  });

  it('reports a rejected log that could not be copied aside', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const storage = { ...memoryStorage({ [FITNESS_KEY]: '{"x":1}' }), setItem: () => false };
    expect(loadFitnessLog(storage)).toEqual({ kind: 'rejected', kept: false });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('could not be kept'));
  });

  it('reads back a saved log', () => {
    const log: FitnessEntry[] = seedOf(benchmark);
    const storage = memoryStorage();
    expect(saveFitnessLog(storage, log)).toBe(true);
    expect(loadFitnessLog(storage)).toEqual({ kind: 'ok', log });
  });
});
