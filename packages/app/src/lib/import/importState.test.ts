import { logSession, moveSession } from '@openrun/engine';
import type { IsoDate, RunSession, SessionLog } from '@openrun/engine';
import { vi } from 'vitest';
import { addDays } from '../dates';
import { fixturePlans } from '../../test/plans';
import { IMPORT_KEEP_DAYS } from '../watch/sync';
import {
  IMPORT_KEY,
  loadImportState,
  pendingTreadmill,
  pruneImportState,
  saveImportState,
} from './importState';
import type { ImportState } from './importState';

const plan = fixturePlans.benchmark;
const runs = plan.weeks.flatMap((w) => w.sessions).filter((s): s is RunSession => s.kind === 'run');

const entryOn = (sessionId: string, date: IsoDate): SessionLog => ({
  sessionId,
  date,
  status: 'done',
  where: 'outdoors',
});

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

describe('importState', () => {
  it('stores and loads the import bookkeeping', () => {
    const storage = memoryStorage();
    expect(loadImportState(storage)).toEqual({ fromWatch: [], treadmill: [] });
    const entry = { sessionId: 's1', date: '2026-12-01', status: 'done', effort: 7 } as const;
    const state: ImportState = {
      fromWatch: [{ plannedId: 's1', workoutId: 'w1', date: '2026-12-01', entry }],
      treadmill: [{ planId: 'p1', plannedId: 's2', date: '2026-12-02', effort: 6 }],
    };
    expect(saveImportState(storage, state)).toBe(true);
    expect(JSON.parse(storage.getItem(IMPORT_KEY) ?? '')).toEqual(state);
    expect(loadImportState(storage)).toEqual(state);
  });

  it("keeps a treadmill item's workoutId", () => {
    const storage = memoryStorage();
    const item = { planId: 'p1', plannedId: 's2', date: '2026-12-02', workoutId: 'w2' };
    storage.setItem(IMPORT_KEY, JSON.stringify({ fromWatch: [], treadmill: [item] }));
    expect(loadImportState(storage).treadmill).toEqual([item]);
    storage.setItem(
      IMPORT_KEY,
      JSON.stringify({ fromWatch: [], treadmill: [{ ...item, workoutId: 4 }] }),
    );
    expect(loadImportState(storage).treadmill).toEqual([]);
  });

  it('keeps the first item per planned session', () => {
    const storage = memoryStorage();
    const entry = entryOn('s1', '2026-12-01');
    const watch = { plannedId: 's1', date: '2026-12-01', entry };
    storage.setItem(
      IMPORT_KEY,
      JSON.stringify({
        fromWatch: [
          { ...watch, workoutId: 'w1' },
          { ...watch, workoutId: 'w2' },
        ],
        treadmill: [
          { planId: 'p1', plannedId: 's2', date: '2026-12-02', workoutId: 'a' },
          { planId: 'p1', plannedId: 's2', date: '2026-12-02', workoutId: 'b' },
        ],
      }),
    );
    const state = loadImportState(storage);
    expect(state.fromWatch.map((i) => i.workoutId)).toEqual(['w1']);
    expect(state.treadmill.map((i) => i.workoutId)).toEqual(['a']);
  });

  it('keeps one treadmill run per plan and session, and drops one that names no plan', () => {
    const storage = memoryStorage();
    const item = { plannedId: 's2', date: '2026-12-02' };
    const treadmill = [
      { ...item, planId: 'p1', workoutId: 'a' },
      { ...item, planId: 'p2', workoutId: 'b' },
      { ...item, planId: 'p1', workoutId: 'c' },
      { ...item, plannedId: 's3' },
      { ...item, plannedId: 's4', planId: 4 },
    ];
    storage.setItem(IMPORT_KEY, JSON.stringify({ fromWatch: [], treadmill }));
    expect(loadImportState(storage).treadmill).toEqual(treadmill.slice(0, 2));
  });

  it("keeps another plan's waiting run apart from the session with the same id", () => {
    const [a] = runs;
    if (!a) throw new Error('no runs');
    const left = { planId: 'old', plannedId: a.id, date: a.date };
    expect(pendingTreadmill(plan, 'p1', [left])).toEqual([]);
    expect(pendingTreadmill(plan, 'old', [left])).toEqual([{ ...left, sessionId: a.id }]);
    const logged = logSession(plan, entryOn(a.id, a.date), a.date);
    const state: ImportState = { fromWatch: [], treadmill: [left] };
    expect(pruneImportState(state, logged, 'p1', a.date).treadmill).toEqual([left]);
  });

  it('drops an effort outside 1–10 or not an integer', () => {
    const storage = memoryStorage();
    const efforts = [0, 11, 6.5, '7', 5];
    storage.setItem(
      IMPORT_KEY,
      JSON.stringify({
        fromWatch: [],
        treadmill: efforts.map((effort, i) => ({
          planId: 'p1',
          plannedId: `s${i}`,
          date: '2026-12-01',
          effort,
        })),
      }),
    );
    expect(loadImportState(storage).treadmill.map((i) => i.effort)).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
      5,
    ]);
    expect(loadImportState(storage).treadmill).toHaveLength(5);
  });

  it('loads nothing from an unreadable value and drops malformed items', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const storage = memoryStorage();
    storage.setItem(IMPORT_KEY, '{');
    expect(loadImportState(storage)).toEqual({ fromWatch: [], treadmill: [] });
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
    storage.setItem(
      IMPORT_KEY,
      JSON.stringify({
        fromWatch: [
          { plannedId: 's1', workoutId: 'w1', date: '2026-12-01', entry: { sessionId: 's1' } },
          { planId: 'p1', plannedId: 's2', date: '2026-12-01', entry: { sessionId: 's2' } },
          { plannedId: 's3', workoutId: 'w3', date: '2026-12-01' },
        ],
        treadmill: [{ planId: 'p1', plannedId: 's4', date: 'soon' }, 'x'],
      }),
    );
    expect(loadImportState(storage)).toEqual({
      fromWatch: [
        { plannedId: 's1', workoutId: 'w1', date: '2026-12-01', entry: { sessionId: 's1' } },
      ],
      treadmill: [],
    });
  });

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

  it('keeps a pending treadmill run on its own session after a hand move swaps it', () => {
    const [a, b] = plan.weeks[1]?.sessions.filter((s): s is RunSession => s.kind === 'run') ?? [];
    if (!a || !b) throw new Error('week 2 has fewer than two runs');
    const swapped = moveSession(plan, a.id, b.date).proposed;
    const movedA = swapped.weeks
      .flatMap((w) => w.sessions)
      .find((s) => s.kind === 'run' && s.date === b.date && s.movedFrom === a.date);
    if (!movedA) throw new Error('a did not move');
    const pending = pendingTreadmill(swapped, 'p1', [
      { planId: 'p1', plannedId: a.id, date: a.date, effort: 6 },
    ]);
    expect(pending).toEqual([
      { planId: 'p1', plannedId: a.id, sessionId: movedA.id, date: a.date, effort: 6 },
    ]);
  });

  it('shows no pending treadmill run for a logged or missing session', () => {
    const [a] = runs;
    if (!a) throw new Error('no runs');
    const logged = logSession(
      plan,
      { sessionId: a.id, date: a.date, status: 'skipped', skipReason: 'ill' },
      a.date,
    );
    expect(
      pendingTreadmill(logged, 'p1', [{ planId: 'p1', plannedId: a.id, date: a.date }]),
    ).toEqual([]);
    expect(
      pendingTreadmill(plan, 'p1', [{ planId: 'p1', plannedId: 'gone', date: a.date }]),
    ).toEqual([]);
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
