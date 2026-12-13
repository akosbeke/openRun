import { logSession } from '@openrun/engine';
import type { IsoDate, RunSession, SessionLog } from '@openrun/engine';
import { vi } from 'vitest';
import { addDays } from '../dates';
import { fixturePlans } from '../../test/plans';
import { IMPORT_KEEP_DAYS } from '../watch/sync';
import { IMPORT_KEY, loadImportState, pruneImportState, saveImportState } from './importState';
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
      fromWatch: [{ sessionId: 's1', workoutId: 'w1', date: '2026-12-01', entry }],
      treadmill: [{ sessionId: 's2', date: '2026-12-02', effort: 6 }],
    };
    expect(saveImportState(storage, state)).toBe(true);
    expect(JSON.parse(storage.getItem(IMPORT_KEY) ?? '')).toEqual(state);
    expect(loadImportState(storage)).toEqual(state);
  });

  it("keeps a treadmill item's workoutId", () => {
    const storage = memoryStorage();
    const item = { sessionId: 's2', date: '2026-12-02', workoutId: 'w2' };
    storage.setItem(IMPORT_KEY, JSON.stringify({ fromWatch: [], treadmill: [item] }));
    expect(loadImportState(storage).treadmill).toEqual([item]);
    storage.setItem(
      IMPORT_KEY,
      JSON.stringify({ fromWatch: [], treadmill: [{ ...item, workoutId: 4 }] }),
    );
    expect(loadImportState(storage).treadmill).toEqual([]);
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
          { sessionId: 's1', workoutId: 'w1', date: '2026-12-01', entry: { sessionId: 's1' } },
          { sessionId: 's2', date: '2026-12-01', entry: { sessionId: 's2' } },
          { sessionId: 's3', workoutId: 'w3', date: '2026-12-01' },
        ],
        treadmill: [
          { sessionId: 's4', date: 'soon' },
          { sessionId: 's5', date: '2026-12-01', effort: '7' },
          'x',
        ],
      }),
    );
    expect(loadImportState(storage)).toEqual({
      fromWatch: [
        { sessionId: 's1', workoutId: 'w1', date: '2026-12-01', entry: { sessionId: 's1' } },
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
        { sessionId: 'old', workoutId: 'w1', date: old, entry: entryOn('old', old) },
        { sessionId: 'kept', workoutId: 'w2', date: kept, entry: entryOn('kept', kept) },
      ],
      treadmill: [
        { sessionId: logged.id, date: logged.date },
        { sessionId: pending.id, date: pending.date, effort: 6 },
        { sessionId: 'old', date: old },
      ],
    };
    expect(pruneImportState(state, withLog, today)).toEqual({
      fromWatch: [{ sessionId: 'kept', workoutId: 'w2', date: kept, entry: entryOn('kept', kept) }],
      treadmill: [{ sessionId: pending.id, date: pending.date, effort: 6 }],
    });
  });
});
