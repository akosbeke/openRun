import { logFor, logSession } from '@openrun/engine';
import type { IsoDate, RunSession, SessionLog } from '@openrun/engine';
import { fixturePlans } from './plans.test-helpers.js';
import { IMPORT_KEEP_DAYS, applyDeletions, pruneImportState } from './runImport.js';
import type { ImportState } from './runImport.js';

const plan = fixturePlans.benchmark;
const runs = plan.weeks.flatMap((w) => w.sessions).filter((s): s is RunSession => s.kind === 'run');

const addDays = (d: IsoDate, n: number): IsoDate => {
  const date = new Date(`${d}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + n);
  return date.toISOString().slice(0, 10);
};

const entryOn = (sessionId: string, date: IsoDate): SessionLog => ({
  sessionId,
  date,
  status: 'done',
  where: 'outdoors',
});

describe('pruneImportState', () => {
  it(`drops items older than ${IMPORT_KEEP_DAYS} days and treadmill runs since logged`, () => {
    const [logged, pending] = runs.slice(5, 7) as [RunSession, RunSession];
    const today = addDays(pending.date, 1);
    const withLog = logSession(
      plan,
      { sessionId: logged.id, date: logged.date, status: 'skipped', skipReason: 'ill' },
      today,
    );
    const old = addDays(today, -IMPORT_KEEP_DAYS - 1);
    const kept = addDays(today, -IMPORT_KEEP_DAYS);
    const state: ImportState = {
      fromWatch: [
        { plannedId: 'old', workoutId: 'w1', date: old, entry: entryOn('old', old) },
        { plannedId: 'kept', workoutId: 'w2', date: kept, entry: entryOn('kept', kept) },
      ],
      treadmill: [
        { planId: 'p1', plannedId: logged.id, date: logged.date },
        { planId: 'p1', plannedId: pending.id, date: pending.date, effort: 6 },
        { planId: 'p1', plannedId: 'old', date: old },
      ],
    };
    expect(pruneImportState(state, withLog, 'p1', today)).toEqual({
      fromWatch: [{ plannedId: 'kept', workoutId: 'w2', date: kept, entry: entryOn('kept', kept) }],
      treadmill: [{ planId: 'p1', plannedId: pending.id, date: pending.date, effort: 6 }],
    });
  });

  it('keeps a treadmill item whose session is gone, as an undo can bring it back', () => {
    const today = runs[0]?.date ?? '2026-12-01';
    const state: ImportState = {
      fromWatch: [],
      treadmill: [{ planId: 'p1', plannedId: 'gone', date: today }],
    };
    expect(pruneImportState(state, plan, 'p1', today)).toEqual(state);
  });
});

describe('applyDeletions', () => {
  const [a, b] = runs as [RunSession, RunSession];
  const done = (s: RunSession, runId: string): SessionLog => ({
    sessionId: s.id,
    date: s.date,
    status: 'done',
    where: 'outdoors',
    runId,
  });
  const linked = [done(a, 'w1'), done(b, 'w2')].reduce((p, l) => logSession(p, l, b.date), plan);

  it('removes records deleted from Health and unlinks their logs', () => {
    const result = applyDeletions(linked, ['w1', 'w2'], ['w1']);
    expect(result.removed).toEqual(['w1']);
    expect(logFor(result.plan, a.id)).not.toHaveProperty('runId');
    expect(logFor(result.plan, a.id)?.status).toBe('done');
    expect(logFor(result.plan, b.id)?.runId).toBe('w2');
  });

  it('ignores deleted ids openRun holds no record for', () => {
    const result = applyDeletions(linked, ['w2'], ['w1', 'w9']);
    expect(result.removed).toEqual([]);
    expect(result.plan).toBe(linked);
  });

  it('an empty deletion list changes nothing', () => {
    const result = applyDeletions(linked, ['w1', 'w2'], []);
    expect(result.plan).toBe(linked);
    expect(result.removed).toEqual([]);
  });
});
