import type { ActivityRecord, FitnessEntry, IsoDate, RunSummary } from '@plansays/engine';
import type { ArchivedPlan } from '@plansays/training';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { movedPhone } from '../test/oldPhone';
import exportText from '../../../training/src/fixtures/format5/export.json?raw';
import holdsJson from '../../../training/src/fixtures/format5/sync-holds.json';
import { ACTIVITIES_KEY } from './activityStore';
import { ARCHIVE_KEY, archiveKey } from './archiveStore';
import { collectExport } from './export/collect';
import type { ExportSnapshot } from './export/collect';
import { FITNESS_KEY } from './fitnessLog';
import { HR_KEY } from './hrSetting';
import { BACKFILL_KEY, loadBackfill } from './import/backfill';
import { IMPORT_KEY, loadImportState } from './import/importState';
import { PLAN_KEY, loadPlan } from './planStore';
import { readRestoreFile } from './restore/read';
import { RUN_SUMMARIES_KEY, loadTrack } from './runStore';
import { DRAFT_KEY, loadDraft } from './setup/storage';
import { checkStoredFormat } from './storedFormat';
import { SYNC_KEY, loadSyncState } from './sync/state';
import type { Hold, SyncState } from './sync/types';
import { webTrackStore } from './trackStore';
import { loadTrainingDocument } from './trainingStore';
import { INDOOR_KEY, loadIndoor } from './watch/indoor';
import type { SyncResult } from './watch/sync';
import { SENT_KEY, SYNC_KEY as WATCH_SYNC_KEY, readSent } from './watch/sync';

// Files saved by app 0.2.0, the first version with stored format 5. Runners' own data looks like
// this, so every later version must keep reading these files unchanged: never regenerate or edit
// them, also when the format grows. A new shape gets a new file beside them
type Phone = Record<string, string>;
const files = import.meta.glob<Phone>('../../../training/src/fixtures/format5/phone*.json', {
  eager: true,
  import: 'default',
});
const phones = Object.entries(files).map(
  ([path, phone]) => [path.split('/').at(-1), movedPhone(phone)] as const,
);
const today = '2026-12-09' as IsoDate;

function open(phone: Phone) {
  const storage = {
    getItem: (key: string) => phone[key] ?? null,
    setItem: (key: string): boolean => {
      throw new Error(`reading repairs nothing, but wrote ${key}`);
    },
    removeItem: (key: string) => {
      throw new Error(`reading removes nothing, but removed ${key}`);
    },
    loaded: () => true,
  };
  const raw = <T>(key: string, missing = 'null'): T => JSON.parse(phone[key] ?? missing) as T;
  return { storage, raw };
}

beforeEach(() => {
  vi.spyOn(console, 'warn');
  vi.spyOn(console, 'error');
});
afterEach(() => {
  // A reader says so when it drops something
  expect(console.warn).not.toHaveBeenCalled();
  expect(console.error).not.toHaveBeenCalled();
  vi.restoreAllMocks();
});

describe.each(phones)('%s, saved in format 5', (_, phone) => {
  const { storage, raw } = open(phone);

  it('is opened, and only its format is written again', () => {
    const setItem = vi.fn(() => true);
    expect(checkStoredFormat({ ...storage, setItem })).toBe('ok');
    expect(setItem.mock.calls).toEqual([['plansays.format', '7']]);
  });

  it('keeps its plan, every undo entry and what follows', () => {
    const { version, plan, history, ...rest } = raw<Record<string, unknown>>(PLAN_KEY);
    expect(version).toBe(3);
    expect(loadPlan(storage)).toEqual({ status: 'ok', current: { plan, history }, ...rest });
  });

  it('keeps its past plans, fitness log, runs, activities and settings', () => {
    const { doc, ...loaded } = loadTrainingDocument(storage, today);
    expect(loaded).toMatchObject({ invalid: false, runsDropped: 0, runsReadable: true });
    const ids = raw<string[]>(ARCHIVE_KEY, '[]');
    expect(doc.pastPlans).toEqual(ids.map((id) => raw<ArchivedPlan>(archiveKey(id))));
    const fitness = raw<FitnessEntry[]>(FITNESS_KEY, '[]');
    expect(doc.fitness.slice(0, fitness.length)).toEqual(fitness);
    expect(doc.runs).toEqual(raw<RunSummary[]>(RUN_SUMMARIES_KEY, '[]'));
    expect(doc.activities).toEqual(raw<ActivityRecord[]>(ACTIVITIES_KEY, '[]'));
    expect(doc.hr).toEqual(raw(HR_KEY, '{}'));
    expect(collectExport(storage, today)).toMatchObject({
      missing: [],
      settings: { unit: phone['plansays.unit'], theme: phone['plansays.theme'] ?? 'system' },
    });
  });

  it('keeps the tracks of its runs', async () => {
    const tracks = webTrackStore({ ...storage, keys: () => Object.keys(phone) });
    for (const { id, hasTrack } of raw<RunSummary[]>(RUN_SUMMARIES_KEY, '[]')) {
      if (hasTrack) expect(await loadTrack(tracks, id)).toEqual(raw(`plansays.track.${id}`));
    }
  });

  it('keeps the workouts sent to the Watch and the runs set to the treadmill', () => {
    expect(readSent(storage)).toEqual({ sent: raw(SENT_KEY, '{}'), readable: true });
    expect(loadIndoor(storage)).toEqual(raw(INDOOR_KEY, '[]'));
  });
});

describe('the working state of a phone saved in format 5', () => {
  const phone = phones.find(([name]) => name === 'phone.json')?.[1];
  if (phone === undefined) throw new Error('phone.json is missing');
  const { storage, raw } = open(phone);

  it('is kept', () => {
    expect(loadSyncState(storage, today)).toEqual(raw(SYNC_KEY));
    expect(loadImportState(storage)).toEqual(raw(IMPORT_KEY));
    expect(loadBackfill(storage)).toEqual(raw(BACKFILL_KEY));
    expect(loadDraft(storage)).toEqual(raw(DRAFT_KEY));
    expect(loadIndoor(storage)).toEqual(['2026-12-10-run-1']);
  });

  it('says when the Watch was last updated and with which runs', () => {
    // No reader yet: this pins the shape for the first one
    expect(raw<SyncResult>(WATCH_SYNC_KEY)).toEqual({
      at: '2026-12-09T10:00:00.000Z',
      sessionIds: ['2026-12-14-run-1', '2026-12-10-run-1'],
    });
  });

  it('is kept while a sync waits, for every reason it can', () => {
    const states = holdsJson as unknown as SyncState[];
    for (const state of states) {
      const stored = { getItem: () => JSON.stringify(state) };
      expect(loadSyncState(stored, today)).toEqual(state);
    }
    const kinds: Record<Hold['kind'], true> = {
      recheck: true,
      updateServer: true,
      updateApp: true,
      tooLarge: true,
      broken: true,
    };
    expect(new Set(states.map((s) => s.hold?.kind))).toEqual(new Set(Object.keys(kinds)));
  });
});

describe('an export of version 5', () => {
  it('restores without a loss', () => {
    const file = readRestoreFile(exportText, today);
    if (typeof file === 'string') throw new Error(`refused: ${file}`);
    const written = JSON.parse(exportText) as Omit<ExportSnapshot, 'runs'> & {
      runs: (RunSummary & { track: unknown[] })[];
    };
    expect(file).toMatchObject({ planState: 'ok', unreadable: [], incomplete: false });
    const { settings, training, pastPlans, fitness, runs, activities } = file.snapshot;
    expect({ settings, training, pastPlans, fitness, activities }).toEqual({
      settings: written.settings,
      training: written.training,
      pastPlans: written.pastPlans,
      fitness: written.fitness,
      activities: written.activities,
    });
    expect(
      runs.map(({ hasTrack, ...run }) => ({ ...run, track: hasTrack && file.tracks.get(run.id) })),
    ).toEqual(written.runs);
  });
});
