import {
  generatePlan,
  logFor,
  logSession,
  runByPlannedId,
  undoPlan,
  watchWorkout,
} from '@plansays/engine';
import type { IsoDate, Plan, RunSession, SessionLog } from '@plansays/engine';
import { fixturePlans } from './plans.test-helpers.js';
import { newChainState } from './plan.js';
import { IMPORT_KEEP_DAYS, applyDeletions, importRuns, pruneImportState } from './runImport.js';
import type { ImportInput, ImportState } from './runImport.js';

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

  it('ignores deleted ids Plan Says Run holds no record for', () => {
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

describe('importRuns: Watch efforts', () => {
  const today = runs[3]?.date as IsoDate;
  const chain = newChainState(plan, 'p1');
  const input = (over: Partial<ImportInput>): ImportInput => ({
    runs: [],
    unreadable: [],
    sent: {},
    recordOnly: false,
    fromWatch: [],
    treadmill: [],
    efforts: [],
    moveEntryId: 'm1',
    ...over,
  });

  it('gives a waiting treadmill run the first effort Health has for its workout', () => {
    const { outcome } = importRuns(
      chain,
      input({
        treadmill: [
          { planId: 'old', plannedId: 'a', date: today, workoutId: 'w1' },
          { planId: 'old', plannedId: 'b', date: today, workoutId: 'w2', effort: 3 },
          { planId: 'old', plannedId: 'c', date: today },
        ],
        efforts: [
          { workoutId: 'w1', effort: 4.4 },
          { workoutId: 'w1', effort: 9 },
          { workoutId: 'w2' },
        ],
      }),
      today,
      new Set(),
    );
    expect(outcome.state.treadmill).toEqual([
      { planId: 'old', plannedId: 'a', date: today, workoutId: 'w1', effort: 4 },
      { planId: 'old', plannedId: 'b', date: today, workoutId: 'w2', effort: 3 },
      { planId: 'old', plannedId: 'c', date: today },
    ]);
  });

  it('takes time in proportion to the lists, not their product', () => {
    const treadmill = Array.from({ length: 50_000 }, (_, i) => ({
      planId: 'old',
      plannedId: `s${i}`,
      date: today,
      workoutId: `w${i}`,
    }));
    const efforts = Array.from({ length: 200_000 }, (_, i) => ({ workoutId: `w${i}`, effort: 3 }));
    const started = performance.now();
    const { outcome } = importRuns(chain, input({ treadmill, efforts }), today, new Set());
    expect(performance.now() - started).toBeLessThan(2000);
    expect(outcome.state.treadmill).toHaveLength(50_000);
    expect(outcome.state.treadmill.every((t) => t.effort === 3)).toBe(true);
  }, 120_000);
});

describe('importRuns: a run done in a neighbouring week', () => {
  const runOf = (p: Plan, date: IsoDate): RunSession => {
    const session = p.weeks.flatMap((w) => w.sessions).find((s) => s.date === date);
    if (session?.kind !== 'run') throw new Error(`expected a run on ${date}`);
    return session;
  };
  const importedOn = (current: Plan, session: RunSession, date: IsoDate, next?: Plan) => {
    const chain = newChainState(current, 'p1');
    return importRuns(
      next ? { ...chain, next: { plan: next, lined: true, id: 'p2' } } : chain,
      {
        runs: [
          {
            workoutId: 'w1',
            date,
            planId: 'sent-1',
            source: { bundleId: 'com.apple.health', name: 'Health' },
            start: `${date}T08:00:00.000Z`,
            end: `${date}T09:00:00.000Z`,
            indoor: false,
            distanceM: 10000,
            movingS: 3500,
            elapsedS: 3600,
            steps: [],
            track: [],
          },
        ],
        unreadable: [],
        sent: {
          'sent-1': { plannedId: session.id, workout: watchWorkout(session, 'outdoor', 'km') },
        },
        recordOnly: false,
        fromWatch: [],
        treadmill: [],
        efforts: [],
        moveEntryId: 'm1',
      },
      date,
      new Set(),
    );
  };
  const monday = runOf(plan, '2026-12-07');

  it("moves Monday's workout done on Sunday, and says from which day", () => {
    const { current, outcome } = importedOn(plan, monday, '2026-12-06');
    const moved = runByPlannedId(current, monday.id);
    expect(moved).toMatchObject({ date: '2026-12-06', movedFrom: monday.date });
    expect(logFor(current, moved?.id ?? '')).toMatchObject({ date: '2026-12-06', runId: 'w1' });
    expect(outcome.moved).toEqual([{ sessionId: moved?.id, fromDate: monday.date }]);
    expect(outcome.records[0]?.planned?.nameId).toBe(monday.nameId);
    const undone = undoPlan(plan, current);
    expect(undone.weeks).toEqual(plan.weeks);
    expect(logFor(undone, monday.id)).toMatchObject({ date: monday.date, runId: 'w1' });
  });

  it('with another run on that day logs it on its planned day and moves nothing', () => {
    const { current, outcome } = importedOn(plan, monday, '2026-12-05');
    expect(current.weeks).toEqual(plan.weeks);
    expect(logFor(current, monday.id)).toMatchObject({ date: monday.date, runId: 'w1' });
    expect(outcome.moved).toEqual([]);
  });

  it('keeps a run done after its base gave way to the next plan on the last day it was planned', () => {
    const base = fixturePlans.baseOpenEnded;
    const start = '2026-12-28';
    const next = generatePlan({ ...base.request, startDate: start });
    const last = runOf(base, addDays(start, -1));
    const { current, outcome } = importedOn(base, last, addDays(start, 1), next);
    expect(current.weeks).toEqual(base.weeks);
    expect(logFor(current, last.id)).toMatchObject({ date: last.date, runId: 'w1' });
    expect(outcome.moved).toEqual([]);
  });
});
