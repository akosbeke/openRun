import { chainEnd, checkRunRecord, logSession, moveSession, summarize } from '@plansays/engine';
import type {
  ActivityRecord,
  IsoDate,
  Plan,
  RaceResult,
  RunPlanned,
  RunSummary,
  TrackPoint,
} from '@plansays/engine';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import runJson from '../../test/fixtures/run.json';
import { fixturePlans, withRunLoggedFrom } from '../../test/plans';
import { ACTIVITIES_KEY, loadActivities, saveActivities } from '../activityStore';
import {
  ARCHIVE_KEY,
  ARCHIVE_REJECTED_KEY,
  archiveKey,
  archivePlan,
  loadArchive,
  loadWholeArchive,
} from '../archiveStore';
import { rebuildNext } from '@plansays/training';
import type { ArchivedPlan, ChainState } from '@plansays/training';
import { localToday } from '../dates';
import { ON_KEY, REMOVE_KEY } from '../calendar/sync';
import { chainOf, collectExport } from '../export/collect';
import type { ExportTraining } from '../export/collect';
import exampleJson from '../export/example-export.json';
import { FITNESS_KEY } from '../fitnessLog';
import { HR_KEY } from '../hrSetting';
import { BACKFILL_KEY } from '../import/backfill';
import { IMPORT_KEY } from '../import/importState';
import { PLAN_KEY, saveChain } from '../planStore';
import { RUNS_REJECTED_KEY, RUN_SUMMARIES_KEY, loadRuns } from '../runStore';
import { DRAFT_KEY } from '../setup/storage';
import { LANGUAGE_KEY } from '../language';
import { START_TIMES_KEY, START_TIMES_REJECTED_KEY } from '../startTimeStore';
import { THEME_KEY } from '../theme';
import { UNIT_KEY } from '../unit';
import { INDOOR_KEY } from '../watch/indoor';
import { SENT_KEY } from '../watch/sync';
import { OFF_KEY } from '../watch/useWatchSync';
import { mergeRestore } from './merge';
import type { Merged } from './merge';
import { readRestoreFile } from './read';
import type { RestoreFile } from './read';

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const now = new Date(2026, 11, 16, 12);
const today = localToday(now);

const memoryStorage = () => {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => {
      data.set(k, v);
      return true;
    },
    removeItem: (k: string) => void data.delete(k),
    loaded: () => true,
  };
};
type Storage = ReturnType<typeof memoryStorage>;

const fileOf = (change: (file: Json) => void = () => undefined): RestoreFile => {
  const json = structuredClone(exampleJson) as unknown as Json;
  change(json);
  const file = readRestoreFile(JSON.stringify(json), today);
  if (typeof file === 'string') throw new Error(`refused: ${file}`);
  return file;
};
const unreadablePlan = (file: Json) => (file.training = 'x');

const merge = (file: RestoreFile, storage: Storage, trackIds: readonly string[] = [], at = now) =>
  mergeRestore(file, { storage, trackIds }, at);

const apply = (storage: Storage, { changes }: Merged) => {
  for (const key of changes.remove) {
    expect(changes.set.has(key)).toBe(false);
    storage.data.delete(key);
  }
  for (const [key, value] of changes.set) storage.data.set(key, value);
};

const restore = (file: RestoreFile, storage: Storage, at = now) => {
  const merged = merge(file, storage, [], at);
  apply(storage, merged);
  expectUniqueIds(storage);
  return merged.summary;
};

const listedIds = (storage: Storage) =>
  JSON.parse(storage.data.get(ARCHIVE_KEY) ?? '[]') as string[];

function expectUniqueIds(storage: Storage) {
  const { training } = collectExport(storage, today);
  const ids = [...listedIds(storage), training?.id, training?.next?.id].filter(Boolean);
  expect(new Set(ids).size).toBe(ids.length);
}

// A second restore of the same file adds nothing and renames nothing
function expectSettled(file: RestoreFile, storage: Storage, at = now) {
  const ids = listedIds(storage);
  const summary = restore(file, storage, at);
  expect(summary).toMatchObject({ runsAdded: 0, pastPlansAdded: 0 });
  expect(summary.toPastPlans).toBeUndefined();
  expect([...listedIds(storage)].sort()).toEqual([...ids].sort());
}

const example = fileOf();
const training = example.snapshot.training as ExportTraining;
const fileChain = chainOf(training);
const pastOf = (file: RestoreFile, id: string): ArchivedPlan => {
  const entry = file.snapshot.pastPlans.find((p) => p.id === id);
  if (entry === undefined) throw new Error(`no past plan ${id}`);
  return entry;
};
const plans = (storage: Storage) => loadWholeArchive(storage).entries;
const withPlan = (storage: Storage, plan: Plan) =>
  plans(storage).filter((e) => JSON.stringify(e.plan) === JSON.stringify(plan));

const chain = (plan: Plan, rest: Partial<ChainState> = {}): ChainState => ({
  current: { plan, history: [] },
  currentId: 'plan-here',
  fallback: false,
  goalDismissed: false,
  ...rest,
});
const past = (id: string, plan: Plan, rest: Partial<ArchivedPlan> = {}): ArchivedPlan => ({
  id,
  plan,
  history: [],
  outcome: 'completed',
  archivedAt: '2026-11-01T07:00:00.000Z',
  ...rest,
});
const resultOf = ({ raceResult }: { raceResult?: RaceResult }) =>
  raceResult ? { raceResult } : {};
const benchmark = fixturePlans.benchmark;
const logged = (plan: Plan) => withRunLoggedFrom(plan, plan.request.startDate);

const withRunId = (plan: Plan, runId: string): Plan => {
  const done = new Set(plan.log?.map((l) => l.sessionId));
  const run = plan.weeks
    .flatMap((w) => w.sessions)
    .find((s) => s.kind === 'run' && !done.has(s.id));
  if (run === undefined) throw new Error('no run left');
  return logSession(
    plan,
    { sessionId: run.id, date: run.date, status: 'done', effort: 3, runId },
    run.date,
  );
};

const record = checkRunRecord(runJson);
const runOf = (id: string, rest: Partial<RunSummary> = {}): RunSummary => ({
  ...summarize(record),
  id,
  ...rest,
});
const fileRun = (id: string): RunSummary => {
  const run = example.snapshot.runs.find((r) => r.id === id);
  if (run === undefined) throw new Error(`no run ${id}`);
  return run;
};

beforeEach(() => vi.spyOn(console, 'warn').mockImplementation(() => undefined));
afterEach(() => vi.restoreAllMocks());

describe('mergeRestore: the plan', () => {
  it('gives back equal data when restored into empty storage', () => {
    const storage = memoryStorage();
    const merged = merge(example, storage);
    apply(storage, merged);
    const { training: got, ...rest } = collectExport(storage, today);
    const { training: want, ...wanted } = example.snapshot;
    expect(rest).toEqual(wanted);
    expect({ ...got, next: undefined }).toEqual({ ...want, next: undefined });
    expect(got?.next?.plan.request.kind).toBe('recovery');
    expect(merged.tracks).toEqual(example.tracks);
    expect(merged.summary).toEqual({
      savedAt: example.exportedAt,
      plan: { kind: 'restored', request: training.plan.request, end: '2026-12-16' },
      pastPlansAdded: 3,
      runsAdded: 2,
      runsHere: 0,
      activitiesAdded: 2,
      activitiesUnreadableHere: false,
      startTimesChanged: 0,
      unlogged: 0,
      unreadable: [],
      incomplete: false,
    });
  });

  it('keeps the current plan here under Past plans as abandoned', () => {
    const storage = memoryStorage();
    saveChain(storage, chain(benchmark));
    const summary = restore(example, storage);
    expect(summary.toPastPlans?.request).toEqual(benchmark.request);
    expect(summary.toPastPlans?.end).toBeDefined();
    expect(summary.pastPlansAdded).toBe(3);
    expect(withPlan(storage, benchmark)).toMatchObject([
      { id: 'plan-here', outcome: 'abandoned', archivedAt: now.toISOString() },
    ]);
    expectSettled(example, storage);
  });

  it('keeps a fallback plan here as completed, with no end in the preview', () => {
    const storage = memoryStorage();
    saveChain(storage, chain(fixturePlans.baseOpenEnded, { fallback: true }));
    const summary = restore(example, storage);
    expect(summary.toPastPlans).toEqual({ request: fixturePlans.baseOpenEnded.request });
    expect(withPlan(storage, fixturePlans.baseOpenEnded)).toMatchObject([{ outcome: 'completed' }]);
  });

  it('keeps one copy of a plan that is the same on both sides', () => {
    const storage = memoryStorage();
    saveChain(storage, fileChain);
    archivePlan(storage, pastOf(example, 'plan-race-1'));
    const summary = restore(example, storage);
    expect(summary.toPastPlans).toBeUndefined();
    expect(summary.pastPlansAdded).toBe(2);
    expect([...listedIds(storage)].sort()).toEqual(['plan-base', 'plan-race-1', 'plan-recovery']);
  });

  it('takes a past plan here that the file has as its current plan back out of Past plans', () => {
    const storage = memoryStorage();
    saveChain(storage, chain(benchmark));
    archivePlan(storage, past(training.id, training.plan, resultOf(training)));
    restore(example, storage);
    expect(storage.data.has(archiveKey(training.id))).toBe(false);
    expect(withPlan(storage, training.plan)).toEqual([]);
  });

  it('keeps a newer version of the same plan here under a new id', () => {
    const storage = memoryStorage();
    const newer = withRunId(training.plan, 'run-new');
    saveChain(storage, { ...fileChain, current: { plan: newer, history: [] } });
    const summary = restore(example, storage);
    expect(summary.toPastPlans?.request).toEqual(newer.request);
    const [kept, ...others] = withPlan(storage, newer);
    expect(others).toEqual([]);
    expect(kept?.id).not.toBe(training.id);
    expect(collectExport(storage, today).training?.plan).toEqual(training.plan);
    expectSettled(example, storage);
  });

  it('renames a past plan here that has the id of the current plan in the file', () => {
    const storage = memoryStorage();
    archivePlan(storage, past(training.id, benchmark));
    const summary = restore(example, storage);
    expect(summary.toPastPlans).toBeUndefined();
    expect(withPlan(storage, benchmark)).toHaveLength(1);
    expect(storage.data.has(archiveKey(training.id))).toBe(false);
    expectSettled(example, storage);
  });

  it('keeps both versions of a past plan, whole and with its end', () => {
    const storage = memoryStorage();
    const own = pastOf(example, 'plan-base');
    const newer = { ...own, end: '2026-11-15' as IsoDate };
    archivePlan(storage, newer);
    restore(example, storage);
    const copies = withPlan(storage, own.plan);
    expect(copies.find((e) => e.id === 'plan-base')).toEqual(own);
    const renamed = copies.find((e) => e.id !== 'plan-base');
    expect(renamed).toEqual({ ...newer, id: renamed?.id });
    expectSettled(example, storage);
  });

  it('gives every renamed plan its own id', () => {
    const storage = memoryStorage();
    for (const id of ['plan-base', 'plan-recovery', 'plan-race-1']) {
      archivePlan(storage, past(id, benchmark));
    }
    restore(example, storage);
    expect(listedIds(storage)).toHaveLength(6);
    expect(withPlan(storage, benchmark)).toHaveLength(3);
  });

  it('changes nothing the second time', () => {
    const storage = memoryStorage();
    restore(example, storage);
    const keys = [...storage.data.keys()].sort();
    const before = collectExport(storage, today);
    expectSettled(example, storage);
    expect([...storage.data.keys()].sort()).toEqual(keys);
    expect(collectExport(storage, today)).toEqual(before);
  });

  it('moves an ended plan on before comparing ids', () => {
    const later = new Date(2028, 11, 16, 12);
    const storage = memoryStorage();
    saveChain(storage, fileChain);
    const merged = merge(example, storage, [], later);
    apply(storage, merged);
    const after = collectExport(storage, localToday(later));
    expect(after.training?.id).not.toBe(training.id);
    expect(merged.summary.plan).toMatchObject({
      kind: 'restored',
      request: after.training?.plan.request,
    });
    expect(listedIds(storage).filter((id) => id === training.id)).toHaveLength(1);
    expect(withPlan(storage, training.plan)).toHaveLength(1);
    const again = merge(example, storage, [], later);
    expect(again.summary.pastPlansAdded).toBe(0);
    expect(again.summary.toPastPlans).toBeUndefined();
  });

  it('builds the next plan in the unit kept here when the file lost its unit', () => {
    const storage = memoryStorage();
    storage.data.set(UNIT_KEY, 'mi');
    restore(
      fileOf((f) => (f.settings.unit = 'x')),
      storage,
    );
    expect(storage.data.get(UNIT_KEY)).toBe('mi');
    expect(collectExport(storage, today).training?.next?.plan.request.unit).toBe('mi');
  });
});

describe('mergeRestore: a malformed follower request in the file', () => {
  it.each([null, undefined])('still restores runs and past plans (fitness %s)', (fitness) => {
    const storage = memoryStorage();
    const file = fileOf((json) => {
      json.training.plan.nextPlan.fitness = fitness;
      json.training.raceResult = { distanceM: 10_000, timeS: 3000, date: '2027-01-24' };
    });
    expect(restore(file, storage)).toMatchObject({
      plan: { kind: 'unreadable', planHere: false },
      runsAdded: 2,
      pastPlansAdded: file.snapshot.pastPlans.length,
    });
  });
});

describe('mergeRestore: plans that share an id', () => {
  it('keeps a stored plan the unreadable list no longer names', () => {
    const storage = memoryStorage();
    const own = pastOf(example, 'plan-race-1');
    const newer = logged(own.plan);
    storage.data.set(archiveKey(own.id), JSON.stringify({ ...own, plan: newer }));
    storage.data.set(ARCHIVE_KEY, '{');
    const summary = restore(example, storage);
    expect(summary.pastPlansAdded).toBe(3);
    expect(withPlan(storage, own.plan)).toMatchObject([{ id: own.id }]);
    expect(withPlan(storage, newer)).toHaveLength(1);
    expectSettled(example, storage);
  });

  it('keeps a stored plan that is missing from a readable list', () => {
    const storage = memoryStorage();
    storage.data.set(archiveKey(training.id), JSON.stringify(past(training.id, benchmark)));
    restore(example, storage);
    expect(withPlan(storage, benchmark)).toHaveLength(1);
    expectSettled(example, storage);
  });

  it('renames the past copy when the current plan here has its id', () => {
    const storage = memoryStorage();
    const newer = logged(benchmark);
    saveChain(storage, chain(newer));
    archivePlan(storage, past('plan-here', benchmark));
    restore(example, storage);
    expect(withPlan(storage, newer)).toMatchObject([{ id: 'plan-here' }]);
    expect(withPlan(storage, benchmark)).toHaveLength(1);
    expectSettled(example, storage);
  });

  it('keeps one copy when the current plan here equals the past copy of its id', () => {
    const storage = memoryStorage();
    saveChain(storage, chain(benchmark));
    archivePlan(storage, past('plan-here', benchmark));
    const summary = restore(example, storage);
    expect(summary.toPastPlans?.request).toEqual(benchmark.request);
    expect(withPlan(storage, benchmark)).toHaveLength(1);
    expectSettled(example, storage);
  });

  it('keeps one copy of equal current and past plans here whose id the file uses', () => {
    const storage = memoryStorage();
    saveChain(storage, chain(benchmark, { currentId: 'plan-race-1' }));
    archivePlan(storage, past('plan-race-1', benchmark));
    restore(example, storage);
    expect(withPlan(storage, benchmark)).toHaveLength(1);
    expect(plans(storage)).toContainEqual(pastOf(example, 'plan-race-1'));
    expectSettled(example, storage);
  });

  it('keeps a different plan stored, but not listed, under the id of the current plan here', () => {
    const storage = memoryStorage();
    const newer = logged(benchmark);
    saveChain(storage, chain(benchmark));
    storage.data.set(ARCHIVE_KEY, '{');
    storage.data.set(archiveKey('plan-here'), JSON.stringify(past('plan-here', newer)));
    restore(example, storage);
    expect(withPlan(storage, benchmark)).toMatchObject([{ id: 'plan-here' }]);
    expect(withPlan(storage, newer)).toHaveLength(1);
    expectSettled(example, storage);
  });

  it('keeps one copy of an equal plan stored, but not listed, under the id of the current plan here', () => {
    const storage = memoryStorage();
    saveChain(storage, chain(benchmark));
    storage.data.set(archiveKey('plan-here'), JSON.stringify(past('plan-here', benchmark)));
    restore(example, storage);
    expect(withPlan(storage, benchmark)).toHaveLength(1);
    expectSettled(example, storage);
  });

  it('moves unreadable text off the id of the current plan here', () => {
    const storage = memoryStorage();
    saveChain(storage, chain(benchmark));
    storage.data.set(archiveKey('plan-here'), '{ text');
    restore(example, storage);
    expect(withPlan(storage, benchmark)).toMatchObject([{ id: 'plan-here' }]);
    expect([...storage.data.values()]).toContain('{ text');
    expectSettled(example, storage);
  });

  it('keeps a past plan in the file when its current plan ends and is archived under the same id', () => {
    const storage = memoryStorage();
    const file = fileOf((f) => f.pastPlans.push(past(f.training.id, benchmark)));
    const later = new Date(2027, 2, 1, 12);
    restore(file, storage, later);
    expect(withPlan(storage, benchmark)).toHaveLength(1);
    expect(withPlan(storage, training.plan)).toMatchObject([{ id: training.id }]);
    expectSettled(file, storage, later);
    expectSettled(file, storage, new Date(2027, 2, 3, 12));
  });

  it('keeps one copy of that past plan when the plan ends between two restores', () => {
    const storage = memoryStorage();
    const file = fileOf((f) => f.pastPlans.push(past(f.training.id, benchmark)));
    restore(file, storage);
    restore(file, storage, new Date(2027, 2, 1, 12));
    expect(withPlan(storage, benchmark)).toHaveLength(1);
    expect(withPlan(storage, training.plan)).toHaveLength(1);
  });

  it('keeps one copy of two equal past plans in the file that lose their ids', () => {
    const storage = memoryStorage();
    restore(example, storage);
    const nextId = collectExport(storage, today).training?.next?.id ?? '';
    storage.data.clear();
    const file = fileOf((f) =>
      f.pastPlans.push(past(f.training.id, benchmark), past(nextId, benchmark)),
    );
    restore(file, storage);
    expect(withPlan(storage, benchmark)).toHaveLength(1);
    expectSettled(file, storage);
  });

  it('treats a past plan stored under another id than its own as unreadable', () => {
    const storage = memoryStorage();
    const text = JSON.stringify(past(training.id, benchmark));
    storage.data.set(ARCHIVE_KEY, JSON.stringify(['other']));
    storage.data.set(archiveKey('other'), text);
    restore(example, storage);
    expect(listedIds(storage)).toContain('other');
    expect(storage.data.get(archiveKey('other'))).toBe(text);
    expectSettled(example, storage);
  });

  it('renames a past plan in the file that has the id of its current plan', () => {
    const storage = memoryStorage();
    const file = fileOf((f) => f.pastPlans.push(past(f.training.id, benchmark)));
    expect(restore(file, storage).pastPlansAdded).toBe(4);
    expect(withPlan(storage, benchmark)).toHaveLength(1);
    expectSettled(file, storage);
  });

  it('drops a past plan in the file that equals its current plan', () => {
    const storage = memoryStorage();
    const file = fileOf((f) =>
      f.pastPlans.push(past(f.training.id, f.training.plan, { raceResult: f.training.raceResult })),
    );
    expect(restore(file, storage).pastPlansAdded).toBe(3);
    expect(withPlan(storage, training.plan)).toEqual([]);
  });

  it('renames a past plan in the file that has the id of the plan staying here', () => {
    const storage = memoryStorage();
    saveChain(storage, chain(logged(benchmark), { currentId: 'plan-race-1' }));
    const file = fileOf(unreadablePlan);
    const own = pastOf(file, 'plan-race-1').plan;
    expect(restore(file, storage).pastPlansAdded).toBe(3);
    expect(withPlan(storage, own)).toHaveLength(1);
    expect(collectExport(storage, today).training?.id).toBe('plan-race-1');
    expectSettled(file, storage);
  });

  it('keeps the race plan that the recovery here points to under its id', () => {
    const storage = memoryStorage();
    const file = fileOf(unreadablePlan);
    const own = pastOf(file, 'plan-race-1');
    const newer = logged(own.plan);
    const recovery = pastOf(file, 'plan-recovery').plan;
    saveChain(storage, chain(recovery, { raceId: own.id }));
    archivePlan(storage, { ...own, plan: newer });
    restore(file, storage);
    expect(withPlan(storage, newer)).toMatchObject([{ id: own.id }]);
    const copies = withPlan(storage, own.plan);
    expect(copies).toHaveLength(1);
    expect(copies[0]?.id).not.toBe(own.id);
    expectSettled(file, storage);
  });

  it('replaces an unreadable past plan here with the copy in the file', () => {
    const storage = memoryStorage();
    storage.data.set(ARCHIVE_KEY, JSON.stringify(['plan-race-1']));
    storage.data.set(archiveKey('plan-race-1'), '{');
    expect(restore(example, storage).pastPlansAdded).toBe(3);
    expect(plans(storage)).toContainEqual(pastOf(example, 'plan-race-1'));
    expect(listedIds(storage)).toHaveLength(3);
  });

  it('moves the text of an unreadable past plan off the id of the restored plan', () => {
    const storage = memoryStorage();
    storage.data.set(ARCHIVE_KEY, JSON.stringify([training.id]));
    storage.data.set(archiveKey(training.id), '{ text');
    restore(example, storage);
    const { droppedIds } = loadWholeArchive(storage);
    expect(droppedIds.map((id) => storage.data.get(archiveKey(id)))).toEqual(['{ text']);
    expect(storage.data.has(archiveKey(training.id))).toBe(false);
    expectSettled(example, storage);
  });

  it('keeps one copy of a current plan here that the file has under Past plans', () => {
    const storage = memoryStorage();
    const own = pastOf(example, 'plan-race-1');
    saveChain(storage, chain(own.plan, { currentId: own.id, ...resultOf(own) }));
    const summary = restore(example, storage);
    expect(summary.toPastPlans?.request).toEqual(own.plan.request);
    expect(summary.pastPlansAdded).toBe(2);
    expect(withPlan(storage, own.plan)).toHaveLength(1);
    expectSettled(example, storage);
  });
});

describe('mergeRestore: runs', () => {
  it('keeps the copy here of a run on both sides and fills what it lacks', () => {
    const storage = memoryStorage();
    const { planned, ...own } = fileRun('run-outdoor');
    storage.setItem(
      RUN_SUMMARIES_KEY,
      JSON.stringify([{ ...own, effort: 9, hasTrack: false, bests: [] }]),
    );
    const merged = merge(example, storage);
    apply(storage, merged);
    const run = loadRuns(storage).runs.find((r) => r.id === 'run-outdoor');
    expect(run).toEqual({ ...fileRun('run-outdoor'), effort: 9 });
    expect(run?.planned).toEqual(planned);
    expect([...merged.tracks.keys()]).toEqual(['run-outdoor']);
    expect(merged.summary).toMatchObject({ runsAdded: 1, runsHere: 1 });
  });

  describe('a run planned as another session on each side', () => {
    const plannedHere: RunPlanned = { nameId: 'long-easy', where: 'outdoors', reps: [] };
    const plannedAfter = (file: RestoreFile, id: string) => {
      const storage = memoryStorage();
      storage.setItem(
        RUN_SUMMARIES_KEY,
        JSON.stringify([{ ...fileRun('run-outdoor'), id, planned: plannedHere }]),
      );
      restore(file, storage);
      return loadRuns(storage).runs.find((r) => r.id === id)?.planned;
    };

    it('takes the planned details of the file when its plan logs the run', () => {
      const { planned } = fileRun('run-outdoor');
      expect(planned).toBeDefined();
      expect(planned).not.toEqual(plannedHere);
      expect(plannedAfter(example, 'run-outdoor')).toEqual(planned);
    });

    it('takes those of the file when one of its past plans logs the run', () => {
      const file = fileOf((json) => {
        const { log } = json.training.plan;
        json.training.plan.log = log.filter((l: Json) => l.runId !== 'run-outdoor');
        json.pastPlans.push({
          ...past('plan-logged', withRunId(benchmark, 'run-outdoor')),
        });
      });
      expect(file.snapshot.pastPlans.map((p) => p.id)).toContain('plan-logged');
      expect(plannedAfter(file, 'run-outdoor')).toEqual(fileRun('run-outdoor').planned);
    });

    it('takes those of the file for a second recording of the run', () => {
      const file = fileOf((json) => {
        const run = json.runs.find((r: Json) => r.id === 'run-outdoor');
        json.runs.push({ ...run, id: 'run-copy' });
      });
      expect(plannedAfter(file, 'run-copy')).toEqual(fileRun('run-outdoor').planned);
    });

    it('keeps the planned details here when no plan in the file logs the run', () => {
      const file = fileOf((json) => {
        for (const log of json.training.plan.log) {
          if (log.runId === 'run-outdoor') delete log.runId;
        }
      });
      expect(plannedAfter(file, 'run-outdoor')).toEqual(plannedHere);
    });

    it('keeps the planned details here when the plan here stays', () => {
      expect(plannedAfter(fileOf(unreadablePlan), 'run-outdoor')).toEqual(plannedHere);
    });
  });

  it('fills the climbing of a run here that lacks it, and keeps the climbing it has', () => {
    const fileClimb = { ascentM: 86, descentM: 84 };
    expect(fileRun('run-outdoor')).toMatchObject(fileClimb);
    const storage = memoryStorage();
    const bare = { ...fileRun('run-outdoor') };
    delete bare.ascentM;
    delete bare.descentM;
    storage.setItem(RUN_SUMMARIES_KEY, JSON.stringify([{ ...bare, hasTrack: false, bests: [] }]));
    apply(storage, merge(example, storage));
    expect(loadRuns(storage).runs.find((r) => r.id === 'run-outdoor')).toMatchObject(fileClimb);

    const own = memoryStorage();
    own.setItem(
      RUN_SUMMARIES_KEY,
      JSON.stringify([{ ...bare, ascentM: 100, hasTrack: false, bests: [] }]),
    );
    apply(own, merge(example, own));
    expect(loadRuns(own).runs.find((r) => r.id === 'run-outdoor')).toMatchObject({
      ascentM: 100,
      descentM: 84,
    });
  });

  it('adds the track again when its file is gone here', () => {
    const storage = memoryStorage();
    storage.setItem(RUN_SUMMARIES_KEY, JSON.stringify([{ ...fileRun('run-outdoor'), bests: [] }]));
    const merged = merge(example, storage);
    apply(storage, merged);
    expect([...merged.tracks.keys()]).toEqual(['run-outdoor']);
    expect(loadRuns(storage).runs).toContainEqual(fileRun('run-outdoor'));
  });

  it('does not add a track the device has', () => {
    const storage = memoryStorage();
    const own = { ...fileRun('run-outdoor'), bests: [] };
    storage.setItem(RUN_SUMMARIES_KEY, JSON.stringify([own]));
    const merged = merge(example, storage, ['run-outdoor']);
    apply(storage, merged);
    expect(merged.tracks).toEqual(new Map<string, readonly TrackPoint[]>());
    expect(loadRuns(storage).runs).toContainEqual(own);
  });

  it('lists the runs of both sides, newest end first', () => {
    const storage = memoryStorage();
    storage.setItem(RUN_SUMMARIES_KEY, JSON.stringify([runOf('run-here')]));
    restore(example, storage);
    const stored = JSON.parse(storage.data.get(RUN_SUMMARIES_KEY) ?? '') as RunSummary[];
    expect(stored.map((r) => r.id)).toEqual(['run-outdoor', 'run-here', 'run-treadmill']);
  });

  it('counts runs logged here that the restored plan does not log', () => {
    const storage = memoryStorage();
    const next = fileChain.next;
    if (next === undefined) throw new Error('no next plan');
    const current = withRunId(withRunId(training.plan, 'run-a'), 'run-gone');
    saveChain(storage, {
      ...fileChain,
      current: { plan: current, history: [] },
      next: { ...next, plan: withRunId(withRunId(next.plan, 'run-b'), 'run-a') },
    });
    storage.setItem(
      RUN_SUMMARIES_KEY,
      JSON.stringify([runOf('run-a'), runOf('run-b'), runOf('run-unlinked')]),
    );
    expect(merge(example, storage).summary.unlogged).toBe(2);
    expect(merge(fileOf(unreadablePlan), storage).summary.unlogged).toBe(0);
  });

  it('restores over an unreadable run list and keeps its text', () => {
    const storage = memoryStorage();
    storage.data.set(RUN_SUMMARIES_KEY, '{ runs');
    expect(restore(example, storage)).toMatchObject({ runsAdded: 2, runsHere: 0 });
    expect(storage.data.get(RUNS_REJECTED_KEY)).toBe('{ runs');
    expect(loadRuns(storage).runs).toHaveLength(2);
  });

  it('keeps the text of a run list here when one run in it cannot be read', () => {
    const storage = memoryStorage();
    const text = JSON.stringify([runOf('run-here'), { id: 'broken' }]);
    storage.data.set(RUN_SUMMARIES_KEY, text);
    restore(example, storage);
    expect(storage.data.get(RUNS_REJECTED_KEY)).toBe(text);
    expect(loadRuns(storage).runs.map((r) => r.id)).toContain('run-here');
  });

  it('sets no run list aside when only a track is missing here', () => {
    const storage = memoryStorage();
    storage.setItem(RUN_SUMMARIES_KEY, JSON.stringify([{ ...runOf('run-here'), hasTrack: true }]));
    restore(
      fileOf((file) => (file.runs[0].track = 'x')),
      storage,
    );
    expect(storage.data.has(RUNS_REJECTED_KEY)).toBe(false);
  });
});

const fileActivity = (id: string): ActivityRecord => {
  const found = example.snapshot.activities.find((a) => a.id === id);
  if (found === undefined) throw new Error(`no activity ${id}`);
  return found;
};

describe('mergeRestore: activities', () => {
  it('restores the activities of a version 3 file into empty storage', () => {
    const storage = memoryStorage();
    expect(restore(example, storage)).toMatchObject({ activitiesAdded: 2 });
    expect(loadActivities(storage).activities).toEqual(example.snapshot.activities);
  });

  it('restores a version 2 file with no activities and leaves the activities here', () => {
    const storage = memoryStorage();
    const here = fileActivity('activity-hike');
    saveActivities(storage, [{ ...here, id: 'here' }]);
    const old = fileOf((file) => {
      file.activities = [];
    });
    expect(restore(old, storage)).toMatchObject({ activitiesAdded: 0 });
    expect(loadActivities(storage).activities.map((a) => a.id)).toEqual(['here']);
  });

  it('keeps the copy here of an activity on both sides', () => {
    const storage = memoryStorage();
    const hike = fileActivity('activity-hike');
    saveActivities(storage, [{ ...hike, durationS: 1, avgHr: 99 }]);
    const summary = restore(example, storage);
    expect(summary).toMatchObject({ activitiesAdded: 1 });
    const stored = loadActivities(storage).activities;
    expect(stored.find((a) => a.id === 'activity-hike')).toMatchObject({ durationS: 1, avgHr: 99 });
    expect(stored.map((a) => a.id)).toEqual(['activity-yoga', 'activity-hike']);
  });

  it('lists the activities of both sides, newest end first', () => {
    const storage = memoryStorage();
    saveActivities(storage, [
      { ...fileActivity('activity-hike'), id: 'newest', end: '2026-12-15T10:00:00.000Z' },
    ]);
    restore(example, storage);
    expect(loadActivities(storage).activities.map((a) => a.id)).toEqual([
      'newest',
      'activity-yoga',
      'activity-hike',
    ]);
  });

  it('replaces an unreadable activity list here with the activities in the file', () => {
    const storage = memoryStorage();
    storage.data.set(ACTIVITIES_KEY, '{ nope');
    expect(restore(example, storage)).toMatchObject({
      activitiesAdded: 2,
      activitiesUnreadableHere: true,
    });
    expect(loadActivities(storage).activities.map((a) => a.id)).toEqual([
      'activity-yoga',
      'activity-hike',
    ]);
  });

  it('leaves an unreadable activity list here as it is when the file has no activities', () => {
    const storage = memoryStorage();
    storage.data.set(ACTIVITIES_KEY, '{ nope');
    const old = fileOf((file) => {
      file.activities = [];
    });
    expect(restore(old, storage)).toMatchObject({
      activitiesAdded: 0,
      activitiesUnreadableHere: true,
    });
    expect(storage.data.get(ACTIVITIES_KEY)).toBe('{ nope');
  });

  it('leaves an unreadable activity list here as it is when every activity in the file is invalid', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const storage = memoryStorage();
    storage.data.set(ACTIVITIES_KEY, '{ nope');
    const file = fileOf((f) => (f.activities = [{ id: 'bad' }]));
    expect(restore(file, storage)).toMatchObject({ activitiesAdded: 0 });
    expect(storage.data.get(ACTIVITIES_KEY)).toBe('{ nope');
  });

  it('does not flag a readable activity list', () => {
    expect(restore(example, memoryStorage())).toMatchObject({ activitiesUnreadableHere: false });
  });
});

// The plan of the file starts on 2026-11-23
describe('mergeRestore: start times', () => {
  const timesOf = (storage: Storage) =>
    JSON.parse(storage.data.get(START_TIMES_KEY) ?? 'null') as unknown;
  const withTimes = (startTimes: unknown) => {
    const storage = memoryStorage();
    storage.data.set(START_TIMES_KEY, JSON.stringify(startTimes));
    return storage;
  };
  const HERE = {
    '2026-11-17-run-1': '07:00',
    '2026-11-20-run-1': '07:15',
    '2026-11-24-run-1': '07:30',
    '2026-12-16-race-1': '08:00',
  };

  it('replace those here from the first day of the plan, and keep both before it, where the copy here wins', () => {
    const storage = withTimes(HERE);
    const file = fileOf((f) => (f.startTimes['2026-11-18-run-1'] = '06:50'));
    restore(file, storage);
    expect(timesOf(storage)).toEqual({
      '2026-11-17-run-1': '07:00',
      '2026-11-18-run-1': '06:50',
      '2026-11-20-run-1': '07:15',
      '2026-12-13-run-1': '09:30',
      '2026-12-16-race-1': '10:00',
    });
  });

  it.each([
    ['a file that has none', (f: Json) => delete f.startTimes],
    ['a file whose times cannot be read', (f: Json) => (f.startTimes = 'x')],
  ])('from the first day of the plan are gone after %s', (_, edit) => {
    const storage = withTimes(HERE);
    restore(fileOf(edit), storage);
    expect(timesOf(storage)).toEqual({
      '2026-11-17-run-1': '07:00',
      '2026-11-20-run-1': '07:15',
    });
    const later = withTimes({ '2026-12-16-race-1': '08:00' });
    restore(fileOf(edit), later);
    expect(later.data.has(START_TIMES_KEY)).toBe(false);
  });

  it('are replaced from the first day of the plan of the file when that plan has ended since', () => {
    const storage = withTimes(HERE);
    restore(example, storage, new Date(2027, 0, 20, 12));
    expect(timesOf(storage)).toEqual({ ...exampleJson.startTimes, ...earlierHere });
  });
  const earlierHere = { '2026-11-17-run-1': '07:00', '2026-11-20-run-1': '07:15' };

  it.each([
    ['replace', example, exampleJson.startTimes],
    ['remove', fileOf((f) => delete f.startTimes), null],
  ])('%s those here that cannot be read, and keep their text', (_, file, times) => {
    const storage = withTimes('x');
    restore(file, storage);
    expect(timesOf(storage)).toEqual(times);
    expect(storage.data.get(START_TIMES_REJECTED_KEY)).toBe('"x"');
  });

  it('are not copied aside when they can be read, or stay as they are', () => {
    const readable = withTimes(HERE);
    restore(example, readable);
    expect(readable.data.has(START_TIMES_REJECTED_KEY)).toBe(false);
    const kept = withTimes('x');
    restore(fileOf(unreadablePlan), kept);
    expect(timesOf(kept)).toBe('x');
    expect(kept.data.has(START_TIMES_REJECTED_KEY)).toBe(false);
  });

  it.each([
    ['unreadable', unreadablePlan],
    ['none', (f: Json) => (f.training = null)],
  ])('stay as they are here when the plan is %s', (_, edit) => {
    const storage = withTimes(HERE);
    restore(fileOf(edit), storage);
    expect(timesOf(storage)).toEqual(HERE);
  });
});

describe('mergeRestore: start times the file cannot supply', () => {
  const HERE = {
    '2026-11-20-run-1': '07:15',
    '2026-12-13-run-1': '08:15',
    '2026-12-16-race-1': '08:00',
  };
  const here = (id: string, text = JSON.stringify(HERE)) => {
    const storage = memoryStorage();
    saveChain(storage, { ...fileChain, currentId: id });
    storage.data.set(START_TIMES_KEY, text);
    return storage;
  };
  const files = [
    ['unreadable', (f: Json) => (f.startTimes = 'x')],
    [
      'listed as missing',
      (f: Json) => {
        delete f.startTimes;
        f.missing = [{ kind: 'startTimes' }];
      },
    ],
    [
      'left out of a file made while stored files could not be read',
      (f: Json) => {
        delete f.startTimes;
        f.missing = [{ kind: 'storedFiles' }];
      },
    ],
  ] as const;

  it.each(files)('%s, leaves those here alone when the plan is the same', (_, edit) => {
    for (const text of [JSON.stringify(HERE), 'not json']) {
      const storage = here(training.id, text);
      const { changes, summary } = merge(fileOf(edit), storage);
      const touched = [...changes.set.keys(), ...changes.remove];
      expect(touched).not.toContain(START_TIMES_KEY);
      expect(touched).not.toContain(START_TIMES_REJECTED_KEY);
      expect(summary.startTimesChanged).toBe(0);
    }
  });

  it.each(files)('%s, keeps those before the plan of the file over another plan', (_, edit) => {
    const storage = here('plan-here');
    const summary = restore(fileOf(edit), storage);
    expect(JSON.parse(storage.data.get(START_TIMES_KEY) ?? '')).toEqual({
      '2026-11-20-run-1': '07:15',
    });
    expect(summary.startTimesChanged).toBe(1);
  });

  it('are taken from a file with other gaps that does have them', () => {
    const storage = here(training.id);
    restore(
      fileOf((f) => (f.missing = [{ kind: 'storedFiles' }])),
      storage,
    );
    expect(JSON.parse(storage.data.get(START_TIMES_KEY) ?? '')).toEqual({
      ...exampleJson.startTimes,
      '2026-11-20-run-1': '07:15',
    });
  });
});

describe('mergeRestore: start times the preview counts', () => {
  const changedFrom = (times: Json, file = example, plan = fileChain) => {
    const storage = memoryStorage();
    saveChain(storage, plan);
    storage.data.set(START_TIMES_KEY, JSON.stringify(times));
    return restore(file, storage).startTimesChanged;
  };

  it('are those from today on that are gone or different', () => {
    expect(changedFrom({ '2026-12-16-race-1': '08:00' })).toBe(1);
    expect(changedFrom({ '2026-12-16-race-1': '08:00', '2026-12-18-run-1': '07:00' })).toBe(2);
    expect(changedFrom({ '2026-12-16-race-1': '10:00' })).toBe(0);
    expect(changedFrom({})).toBe(0);
  });

  it('are not those of past days, nor any when the plan here stays', () => {
    expect(changedFrom({ '2026-12-13-run-1': '08:00', '2026-12-15-run-1': '07:00' })).toBe(0);
    expect(changedFrom({ '2026-12-16-race-1': '08:00' }, fileOf(unreadablePlan))).toBe(0);
  });

  it('go by the day a session moved to', () => {
    const week = benchmark.weeks.find((w) => w.startDate === '2026-12-14');
    const runs = week?.sessions.filter((s) => s.kind === 'run') ?? [];
    const changedAfterMove = (from: (date: IsoDate) => boolean, toDate: IsoDate) => {
      const run = runs.find((s) => from(s.date));
      if (run === undefined) throw new Error('expected a run');
      const { proposed } = moveSession(benchmark, run.id, toDate, chainEnd(benchmark));
      return changedFrom({ [run.id]: '08:00' }, example, chain(proposed));
    };
    expect(changedAfterMove((date) => date < today, '2026-12-20')).toBe(1);
    expect(changedAfterMove((date) => date > today, '2026-12-14')).toBe(0);
  });
});

it('gives no start time of the plan in the file to the plan that followed it since', () => {
  // The base runs from 14 Dec 2026, and the half marathon plan takes over on 28 Dec
  const base = chain(fixturePlans.baseOpenEnded, {
    currentId: 'base',
    lined: { ...fixturePlans.half205Hilly.request, startDate: '2026-12-28' },
  });
  const source = memoryStorage();
  saveChain(source, rebuildNext(base, 'km'));
  const saved = collectExport(source, today).training;
  const file = fileOf((f) => {
    f.training = saved;
    f.startTimes = { '2026-12-14-run-1': '06:30', '2027-01-03-run-1': '18:00' };
  });
  const storage = memoryStorage();
  restore(file, storage, new Date(2026, 11, 29, 12));
  expect(collectExport(storage, '2026-12-29').training?.plan.request.kind).toBe('race');
  expect(JSON.parse(storage.data.get(START_TIMES_KEY) ?? '')).toEqual({
    '2026-12-14-run-1': '06:30',
  });
});

describe('mergeRestore: settings and working state', () => {
  const WORKING = [IMPORT_KEY, INDOOR_KEY, DRAFT_KEY];
  const DEVICE = [OFF_KEY, SENT_KEY, BACKFILL_KEY, ON_KEY, REMOVE_KEY];

  it.each([
    ['unreadable', unreadablePlan],
    ['none', (f: Json) => (f.training = null)],
  ])('leaves plan, fitness, settings and working state alone when the plan is %s', (kind, edit) => {
    const storage = memoryStorage();
    const { changes, summary } = merge(fileOf(edit), storage);
    expect(summary.plan).toEqual({ kind, planHere: false });
    const touched = [...changes.set.keys(), ...changes.remove];
    for (const key of [PLAN_KEY, FITNESS_KEY, UNIT_KEY, THEME_KEY, HR_KEY, ...WORKING]) {
      expect(touched).not.toContain(key);
    }
    expect(summary).toMatchObject({ runsAdded: 2, pastPlansAdded: 3 });

    saveChain(storage, chain(benchmark));
    const withPlanHere = merge(fileOf(edit), storage);
    expect(withPlanHere.summary.plan).toEqual({ kind, planHere: true });
    expect(withPlanHere.summary.toPastPlans).toBeUndefined();
  });

  it('keeps a setting the file lost, and rebuilds a lost fitness log', () => {
    const storage = memoryStorage();
    const file = fileOf((f) => {
      f.settings = { unit: 'x', theme: 'x', language: 'x', heartRate: 'x' };
      f.fitness = 'x';
    });
    const { changes } = merge(file, storage);
    const touched = [...changes.set.keys(), ...changes.remove];
    for (const key of [UNIT_KEY, THEME_KEY, LANGUAGE_KEY, HR_KEY])
      expect(touched).not.toContain(key);
    expect(changes.remove).toContain(FITNESS_KEY);
  });

  describe('when the file was made while stored files could not be read', () => {
    const storedFiles = (settings: Json, fitness: unknown[]) =>
      fileOf((f) => {
        f.missing = [{ kind: 'storedFiles' }];
        f.settings = settings;
        f.fitness = fitness;
      });

    it('keeps the settings here that are at their default in the file, and rebuilds the fitness log', () => {
      const storage = memoryStorage();
      storage.data.set(UNIT_KEY, 'mi');
      const file = storedFiles({ unit: null, theme: 'system', language: null, heartRate: {} }, []);
      const merged = merge(file, storage);
      const touched = [...merged.changes.set.keys(), ...merged.changes.remove];
      for (const key of [UNIT_KEY, THEME_KEY, LANGUAGE_KEY, HR_KEY])
        expect(touched).not.toContain(key);
      expect(merged.changes.set.has(FITNESS_KEY)).toBe(false);
      expect(merged.changes.remove).toContain(FITNESS_KEY);
      apply(storage, merged);
      expect(collectExport(storage, today).training?.next?.plan.request.unit).toBe('mi');
    });

    it('restores the settings and fitness log that the file does have', () => {
      const { fitness } = example.snapshot;
      const { set } = merge(
        storedFiles({ unit: 'mi', theme: 'dark', language: 'hu', heartRate: { maxHr: 190 } }, [
          ...fitness,
        ]),
        memoryStorage(),
      ).changes;
      expect(set.get(UNIT_KEY)).toBe('mi');
      expect(set.get(THEME_KEY)).toBe('dark');
      expect(set.get(LANGUAGE_KEY)).toBe('hu');
      expect(JSON.parse(set.get(HR_KEY) ?? '')).toEqual({ maxHr: 190 });
      expect(JSON.parse(set.get(FITNESS_KEY) ?? '')).toEqual(fitness);
    });
  });

  it('removes a unit never chosen and the system theme, and sets the rest', () => {
    const unset = merge(
      fileOf((f) => (f.settings.unit = null)),
      memoryStorage(),
    ).changes;
    expect(unset.remove).toEqual(expect.arrayContaining([UNIT_KEY, THEME_KEY]));
    const set = merge(
      fileOf((f) => (f.settings.theme = 'dark')),
      memoryStorage(),
    ).changes.set;
    expect(set.get(UNIT_KEY)).toBe('mi');
    expect(set.get(THEME_KEY)).toBe('dark');
    expect(JSON.parse(set.get(HR_KEY) ?? '')).toEqual({ maxHr: 190 });
  });

  it('takes the language of the file, and keeps the one here when the file has none', () => {
    const device = memoryStorage();
    device.data.set(LANGUAGE_KEY, 'hu');
    restore(
      fileOf((f) => (f.settings.language = null)),
      device,
    );
    expect(device.data.has(LANGUAGE_KEY)).toBe(false);

    const none = memoryStorage();
    none.data.set(LANGUAGE_KEY, 'hu');
    restore(
      fileOf((f) => delete f.settings.language),
      none,
    );
    expect(none.data.get(LANGUAGE_KEY)).toBe('hu');

    const hungarian = memoryStorage();
    hungarian.data.set(LANGUAGE_KEY, 'en');
    restore(
      fileOf((f) => (f.settings.language = 'hu')),
      hungarian,
    );
    expect(hungarian.data.get(LANGUAGE_KEY)).toBe('hu');

    const unknown = memoryStorage();
    unknown.data.set(LANGUAGE_KEY, 'hu');
    restore(
      fileOf((f) => (f.settings.language = 'fr')),
      unknown,
    );
    expect(unknown.data.get(LANGUAGE_KEY)).toBe('hu');
  });

  it('clears working state but not the Watch, calendar or backfill keys', () => {
    const storage = memoryStorage();
    for (const key of [...WORKING, ...DEVICE]) storage.data.set(key, '1');
    restore(example, storage);
    for (const key of WORKING) expect(storage.data.has(key)).toBe(false);
    for (const key of DEVICE) expect(storage.data.get(key)).toBe('1');
  });

  it('restores over an unreadable past-plan list and keeps its text', () => {
    const storage = memoryStorage();
    storage.data.set(ARCHIVE_KEY, '{ plans');
    restore(example, storage);
    expect(storage.data.get(ARCHIVE_REJECTED_KEY)).toBe('{ plans');
    expect(loadArchive(storage).entries).toHaveLength(3);
  });

  it('keeps past plan ids here that cannot be read', () => {
    const storage = memoryStorage();
    storage.data.set(ARCHIVE_KEY, JSON.stringify(['broken', 'missing']));
    storage.data.set(archiveKey('broken'), '{');
    restore(example, storage);
    expect(listedIds(storage)).toEqual(expect.arrayContaining(['broken', 'missing']));
    expect(storage.data.get(archiveKey('broken'))).toBe('{');
  });
});
