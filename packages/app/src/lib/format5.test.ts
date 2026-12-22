import type { ActivityRecord, FitnessEntry, IsoDate, RunSummary } from '@openrun/engine';
import type { ArchivedPlan } from '@openrun/training';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import exportText from '../../../training/src/fixtures/format5/export.json?raw';
import phoneJson from '../../../training/src/fixtures/format5/phone.json';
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
import { webTrackStore } from './trackStore';
import { loadTrainingDocument } from './trainingStore';
import { SENT_KEY, readSent } from './watch/sync';

// Files saved by app 0.2.0, the first version with stored format 5. Runners' own data looks like
// this, so every later version must keep reading these files unchanged: never regenerate or edit
// them, also when the format grows
const phone: Record<string, string> = phoneJson;
const today = '2026-12-09' as IsoDate;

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
const raw = <T>(key: string): T => JSON.parse(phone[key] ?? '') as T;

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

describe('a phone saved in format 5', () => {
  it('is opened as it is', () => {
    expect(checkStoredFormat(storage)).toBe('ok');
  });

  it('keeps its plan, every undo entry and why there is no next plan', () => {
    const { version, plan, history, ...rest } = raw<Record<string, unknown>>(PLAN_KEY);
    expect(version).toBe(3);
    expect(rest).toHaveProperty('nextError');
    expect(loadPlan(storage)).toEqual({ status: 'ok', current: { plan, history }, ...rest });
  });

  it('keeps its past plans, fitness log, runs, activities and settings', () => {
    const { doc, ...loaded } = loadTrainingDocument(storage, today);
    expect(loaded).toMatchObject({ invalid: false, runsDropped: 0, runsReadable: true });
    const ids = raw<string[]>(ARCHIVE_KEY);
    expect(doc.pastPlans).toEqual(ids.map((id) => raw<ArchivedPlan>(archiveKey(id))));
    const fitness = raw<FitnessEntry[]>(FITNESS_KEY);
    expect(doc.fitness.slice(0, fitness.length)).toEqual(fitness);
    expect(doc.runs).toEqual(raw<RunSummary[]>(RUN_SUMMARIES_KEY));
    expect(doc.activities).toEqual(raw<ActivityRecord[]>(ACTIVITIES_KEY));
    expect(doc.hr).toEqual(raw(HR_KEY));
    expect(doc.unit).toBe('km');
    expect(collectExport(storage, today)).toMatchObject({
      missing: [],
      settings: { unit: 'km', theme: 'dark' },
    });
  });

  it('keeps the tracks of its runs', async () => {
    const tracks = webTrackStore({ ...storage, keys: () => Object.keys(phone) });
    for (const { id } of raw<RunSummary[]>(RUN_SUMMARIES_KEY)) {
      expect(await loadTrack(tracks, id)).toEqual(raw(`openrun.track.${id}`));
    }
  });

  it('keeps the workouts sent to the Watch, in kilometres and in miles', () => {
    expect(readSent(storage)).toEqual({ sent: raw(SENT_KEY), readable: true });
  });

  it('keeps its working state', () => {
    expect(loadSyncState(storage, today)).toEqual(raw(SYNC_KEY));
    expect(loadImportState(storage)).toEqual(raw(IMPORT_KEY));
    expect(loadBackfill(storage)).toEqual(raw(BACKFILL_KEY));
    expect(loadDraft(storage)).toEqual(raw(DRAFT_KEY));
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
