import {
  addActivity,
  checkPlan,
  checkRunRecord,
  shortenLimits,
  shortenSession,
  summarize,
} from '@plansays/engine';
import type {
  ActivityRecord,
  FitnessEntry,
  HrSetting,
  IsoDate,
  Plan,
  RunSummary,
  TrackPoint,
} from '@plansays/engine';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import runJson from '../../test/fixtures/run.json';
import { saveActivities } from '../activityStore';
import { addDays } from '../dates';
import { archivePlan } from '../archiveStore';
import type { ArchivedPlan } from '@plansays/training';
import { HR_KEY } from '../hrSetting';
import { saveFitnessLog } from '../fitnessLog';
import { saveChain } from '../planStore';
import { RUN_SUMMARIES_KEY } from '../runStore';
import { START_TIMES_KEY } from '../startTimeStore';
import { THEME_KEY } from '../theme';
import { UNIT_KEY } from '../unit';
import { readRestoreFile } from '../restore/read';
import { chainOf, collectExport } from './collect';
import type { ExportSnapshot, ExportTraining, Missing } from './collect';
import exampleJson from './example-export.json';
import { EXPORT_FORMAT, EXPORT_VERSION, jsonChunks, trackOf } from './json';
import type { ExportContext } from './json';

const today = '2026-12-16' as IsoDate;
const now = new Date('2026-12-16T09:30:00.000Z');

const memoryStorage = () => {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => {
      data.set(k, v);
      return true;
    },
    removeItem: (k: string) => void data.delete(k),
    loaded: () => true,
  };
};

const record = checkRunRecord(runJson);
const indoor = summarize({ ...record, id: 'run-indoor', location: 'indoor', track: [] });
const outdoor = (id: string): RunSummary => ({ ...summarize(record), id });
const baseSnapshot = collectExport(memoryStorage(), today);
const snapshotOf = (
  runs: readonly RunSummary[],
  missing: readonly Missing[] = [],
  activities: readonly ActivityRecord[] = [],
) => ({
  ...baseSnapshot,
  runs,
  activities,
  missing,
});

const walk = (id: string): ActivityRecord => ({
  id,
  source: { bundleId: 'com.apple.health.test' },
  start: '2026-12-13T08:00:00.000Z',
  end: '2026-12-13T09:00:00.000Z',
  date: '2026-12-13' as IsoDate,
  type: 'walk',
  durationS: 3600,
});

const stored = JSON.stringify(record.track);
type Read = (id: string) => Promise<string | undefined>;

function setup(
  runs: readonly RunSummary[],
  read: Read,
  missing: readonly Missing[] = [],
  activities: readonly ActivityRecord[] = [],
) {
  const found: Missing[] = [];
  const context: ExportContext & { now: Date; appVersion: string } = {
    snapshot: snapshotOf(runs, missing, activities),
    tracks: { read },
    onMissing: (m) => found.push(m),
    now,
    appVersion: '0.2.0',
  };
  return { context, found };
}

async function write(context: Parameters<typeof jsonChunks>[0]): Promise<string[]> {
  const chunks: string[] = [];
  for await (const chunk of jsonChunks(context)) chunks.push(chunk);
  return chunks;
}

beforeEach(() => vi.spyOn(console, 'warn').mockImplementation(() => undefined));
afterEach(() => vi.restoreAllMocks());

describe('jsonChunks', () => {
  it('writes one valid JSON document', async () => {
    const { context } = setup([outdoor('a')], async () => stored);
    const doc = JSON.parse((await write(context)).join('')) as Record<string, unknown>;
    expect(doc.format).toBe(EXPORT_FORMAT);
    expect(doc.version).toBe(EXPORT_VERSION);
    expect(doc.exportedAt).toBe(now.toISOString());
    expect(doc.appVersion).toBe('0.2.0');
    expect(Object.keys(doc)).toEqual([
      'format',
      'version',
      'exportedAt',
      'appVersion',
      'settings',
      'training',
      'pastPlans',
      'fitness',
      'runs',
      'activities',
      'missing',
    ]);
  });

  it('writes each run with its track and without hasTrack', async () => {
    const { context } = setup([outdoor('a')], async () => stored);
    const doc = JSON.parse((await write(context)).join('')) as { runs: Record<string, unknown>[] };
    expect(doc.runs).toEqual([{ ...outdoor('a'), hasTrack: undefined, track: record.track }]);
    expect(doc.runs[0]).not.toHaveProperty('hasTrack');
  });

  it('writes the ascent and descent of a run', async () => {
    const climbed = { ...outdoor('a'), ascentM: 120, descentM: 118 };
    const { context } = setup([climbed], async () => stored);
    const doc = JSON.parse((await write(context)).join('')) as { runs: Record<string, unknown>[] };
    expect(doc.runs[0]).toMatchObject({ ascentM: 120, descentM: 118 });
  });

  it('is version 6', () => {
    expect(EXPORT_VERSION).toBe(6);
  });

  it('writes the start times after the fitness history, and leaves them out when there are none', async () => {
    const { context } = setup([], async () => stored);
    const startTimes = { '2026-12-16-run-1': '18:00' };
    const snapshot = { ...context.snapshot, startTimes };
    const doc = JSON.parse((await write({ ...context, snapshot })).join('')) as object;
    expect(doc).toMatchObject({ startTimes });
    const keys = Object.keys(doc);
    expect(keys[keys.indexOf('fitness') + 1]).toBe('startTimes');
    expect(JSON.parse((await write(context)).join(''))).not.toHaveProperty('startTimes');
  });

  it('writes activities after the runs, one per line', async () => {
    const { context } = setup([outdoor('a')], async () => stored, [], [walk('w1'), walk('w2')]);
    const text = (await write(context)).join('');
    const doc = JSON.parse(text) as { activities: ActivityRecord[] };
    expect(doc.activities).toEqual([walk('w1'), walk('w2')]);
    expect(text.indexOf('"activities"')).toBeGreaterThan(text.indexOf('"runs"'));
    expect(text.split('\n').filter((l) => l.includes('"type":"walk"'))).toHaveLength(2);
  });

  it('writes an empty activities list as valid JSON', async () => {
    const { context } = setup([], async () => stored);
    const doc = JSON.parse((await write(context)).join('')) as { activities: unknown[] };
    expect(doc.activities).toEqual([]);
  });

  it.each([[[]], [[outdoor('a'), outdoor('b'), outdoor('c')]]])(
    'writes valid JSON with no runs, and with several',
    async (runs) => {
      const { context } = setup(runs, async () => stored);
      const doc = JSON.parse((await write(context)).join('')) as { runs: { id: string }[] };
      expect(doc.runs.map((r) => r.id)).toEqual(runs.map((r) => r.id));
    },
  );

  it('writes one run per line', async () => {
    const { context } = setup([outdoor('a'), outdoor('b')], async () => stored);
    const lines = (await write(context)).join('').split('\n');
    const runs = lines.filter((l) => l.startsWith('{"id":'));
    expect(runs.map((l) => (JSON.parse(l.replace(/,$/, '')) as { id: string }).id)).toEqual([
      'a',
      'b',
    ]);
  });

  it.each([
    ['is missing', async () => undefined],
    ['is corrupt', async () => '{'],
    [
      'cannot be read',
      async () => {
        throw new Error('disk');
      },
    ],
  ] as [string, () => Promise<string | undefined>][])(
    'keeps a run whose track %s',
    async (_name, bad) => {
      const read: Read = (id) => (id === 'a' ? bad() : Promise.resolve(stored));
      const { context, found } = setup([outdoor('a'), outdoor('b')], read);
      const doc = JSON.parse((await write(context)).join('')) as {
        runs: { id: string; track: unknown[] }[];
        missing: Missing[];
      };
      expect(doc.runs.map((r) => [r.id, r.track.length])).toEqual([
        ['a', 0],
        ['b', record.track.length],
      ]);
      expect(doc.missing).toContainEqual({ kind: 'track', id: 'a' });
      expect(found).toEqual([{ kind: 'track', id: 'a' }]);
    },
  );

  it('does not report an indoor run that never had a track', async () => {
    const read = vi.fn<Read>();
    const { context, found } = setup([indoor], read);
    const doc = JSON.parse((await write(context)).join('')) as { runs: { track: unknown[] }[] };
    expect(doc.runs[0]?.track).toEqual([]);
    expect(found).toEqual([]);
    expect(read).not.toHaveBeenCalled();
  });

  it('puts the snapshot gaps before those found while writing', async () => {
    const { context } = setup([outdoor('a')], async () => undefined, [{ kind: 'fitness' }]);
    const doc = JSON.parse((await write(context)).join('')) as { missing: Missing[] };
    expect(doc.missing).toEqual([{ kind: 'fitness' }, { kind: 'track', id: 'a' }]);
  });

  it('reads one track at a time', async () => {
    const reads: string[] = [];
    const read: Read = async (id) => {
      reads.push(id);
      return stored;
    };
    const { context } = setup([outdoor('a'), outdoor('b')], read);
    const chunks = jsonChunks(context);
    await chunks.next(); // the head
    expect(reads).toEqual([]);
    await chunks.next(); // the first run
    expect(reads).toEqual(['a']);
    await chunks.next(); // the second run
    expect(reads).toEqual(['a', 'b']);
  });

  it('logs no exported contents when a track fails', async () => {
    const { context } = setup([outdoor('a')], async () => '[1,secret]');
    await write(context);
    expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toContain('secret');
  });

  // A failure here means the format changed: bump EXPORT_VERSION and update docs/DATA_FORMAT.md
  it('the example export comes out unchanged', async () => {
    const example = exampleJson as unknown as Omit<
      ExportSnapshot,
      'training' | 'runs' | 'activities'
    > & {
      exportedAt: string;
      appVersion: string;
      training: NonNullable<ExportSnapshot['training']>;
      runs: (RunSummary & { track: TrackPoint[] })[];
      activities: ActivityRecord[];
    };
    const storage = memoryStorage();
    const { training } = example;
    const chain = chainOf(training);
    saveChain(storage, chain);
    for (const past of example.pastPlans as ArchivedPlan[]) archivePlan(storage, past);
    saveFitnessLog(storage, example.fitness as FitnessEntry[]);
    storage.setItem(
      RUN_SUMMARIES_KEY,
      JSON.stringify(
        example.runs.map(({ track, ...run }) => ({ ...run, hasTrack: track.length > 0 })),
      ),
    );
    saveActivities(storage, example.activities);
    const { unit, theme, heartRate } = example.settings;
    if (unit !== null) storage.setItem(UNIT_KEY, unit);
    storage.setItem(THEME_KEY, theme);
    storage.setItem(HR_KEY, JSON.stringify(heartRate satisfies HrSetting));
    storage.setItem(START_TIMES_KEY, JSON.stringify(example.startTimes));
    const tracks = new Map(example.runs.map((r) => [r.id, JSON.stringify(r.track)]));

    const { context } = setup([], async (id) => tracks.get(id));
    const full = {
      ...context,
      snapshot: collectExport(storage, today),
      now: new Date(example.exportedAt),
      appVersion: example.appVersion,
    };
    expect(JSON.parse((await write(full)).join(''))).toEqual(example);
  });
});

describe('trackOf', () => {
  it('returns the stored track', async () => {
    const { context } = setup([], async () => stored);
    expect(await trackOf(outdoor('a'), context)).toEqual(record.track);
  });
});

describe('export and restore', () => {
  it('a plan with a planned activity comes back the same from a restore', async () => {
    const training = (exampleJson as unknown as { training: ExportTraining }).training;
    const day = training.plan.request.startDate;
    const plan = addActivity(
      training.plan,
      { date: addDays(day, 2), type: 'hike', minutes: 180 },
      day,
    ).proposed;
    expect(plan.weeks.flatMap((w) => w.sessions).some((s) => s.kind === 'activity')).toBe(true);
    expect(plan.adjustments?.some((r) => r.kind === 'activity')).toBe(true);
    const storage = memoryStorage();
    saveChain(storage, chainOf({ ...training, plan }));

    const { context } = setup([], async () => undefined);
    const text = (await write({ ...context, snapshot: collectExport(storage, today) })).join('');
    const restored = readRestoreFile(text, today);
    if (typeof restored === 'string') throw new Error(`refused: ${restored}`);
    expect(restored.planState).toBe('ok');
    expect(restored.unreadable).toEqual([]);
    expect(restored.snapshot.training?.plan).toEqual(plan);
    expect(() => checkPlan(restored.snapshot.training?.plan as Plan)).not.toThrow();
  });

  it('a plan with a shortened session comes back the same from a restore', async () => {
    const training = (exampleJson as unknown as { training: ExportTraining }).training;
    const day = training.plan.request.startDate;
    const run = training.plan.weeks
      .flatMap((w) => w.sessions)
      .find((s) => shortenLimits(training.plan, s.id, day) !== undefined);
    if (!run || run.kind !== 'run') throw new Error('the example plan has no run to shorten');
    const plan: Plan = shortenSession(
      training.plan,
      run.id,
      { seconds: run.estimatedDurationS - 600 },
      day,
    ).proposed;
    const week = plan.weeks.find((w) => w.sessions.some((s) => s.id === run.id));
    expect(week?.adjustment).toBe('shortened');
    const storage = memoryStorage();
    saveChain(storage, chainOf({ ...training, plan }));

    const { context } = setup([], async () => undefined);
    const text = (await write({ ...context, snapshot: collectExport(storage, today) })).join('');
    const restored = readRestoreFile(text, today);
    if (typeof restored === 'string') throw new Error(`refused: ${restored}`);
    expect(restored.planState).toBe('ok');
    expect(restored.unreadable).toEqual([]);
    expect(restored.snapshot.training?.plan).toEqual(plan);
    const short = restored.snapshot.training?.plan.weeks
      .flatMap((w) => w.sessions)
      .find((s) => s.id === run.id);
    expect(short?.why.some((r) => r.code === 'SHORTENED')).toBe(true);
  });
});
