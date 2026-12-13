import { logFor, logSession } from '@openrun/engine';
import type { RunSession, SessionLog } from '@openrun/engine';
import { fixturePlans } from '../../test/plans';
import { applyDeletions } from './deletions';

const base = fixturePlans.benchmark;
const [a, b] = base.weeks
  .flatMap((w) => w.sessions)
  .filter((s): s is RunSession => s.kind === 'run') as [RunSession, RunSession];
const done = (s: RunSession, runId: string): SessionLog => ({
  sessionId: s.id,
  date: s.date,
  status: 'done',
  where: 'outdoors',
  runId,
});
const plan = [done(a, 'w1'), done(b, 'w2')].reduce((p, l) => logSession(p, l, b.date), base);

describe('applyDeletions', () => {
  it('removes records deleted from Health and unlinks their logs', () => {
    const result = applyDeletions(plan, ['w1', 'w2'], ['w1']);
    expect(result.removed).toEqual(['w1']);
    expect(logFor(result.plan, a.id)).not.toHaveProperty('runId');
    expect(logFor(result.plan, a.id)?.status).toBe('done');
    expect(logFor(result.plan, b.id)?.runId).toBe('w2');
  });

  it('ignores deleted ids openRun holds no record for', () => {
    const result = applyDeletions(plan, ['w2'], ['w1', 'w9']);
    expect(result.removed).toEqual([]);
    expect(result.plan).toBe(plan);
  });

  it('an empty deletion list changes nothing', () => {
    const result = applyDeletions(plan, ['w1', 'w2'], []);
    expect(result.plan).toBe(plan);
    expect(result.removed).toEqual([]);
  });
});
