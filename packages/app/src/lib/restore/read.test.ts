import { checkRunRecord, summarize } from '@openrun/engine';
import type { IsoDate } from '@openrun/engine';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import exampleJson from '../export/example-export.json';
import { EXPORT_VERSION } from '../export/json';
import { readRestoreFile } from './read';
import type { RestoreFile } from './read';

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const today = '2026-12-16' as IsoDate;
const example = exampleJson as unknown as Json;
const clone = (): Json => structuredClone(example);
const read = (file: Json | string) =>
  readRestoreFile(typeof file === 'string' ? file : JSON.stringify(file), today);
const readFile = (file: Json): RestoreFile => {
  const result = read(file);
  if (typeof result === 'string') throw new Error(`refused: ${result}`);
  return result;
};

beforeEach(() => vi.spyOn(console, 'warn').mockImplementation(() => undefined));
afterEach(() => vi.restoreAllMocks());

// Everything but what an edit touched is still read
function expectRestOf(file: RestoreFile, except: readonly string[]) {
  const { training, pastPlans, fitness, runs, settings } = file.snapshot;
  if (!except.includes('training')) expect(training).toEqual(example.training);
  if (!except.includes('pastPlans')) expect(pastPlans).toEqual(example.pastPlans);
  if (!except.includes('fitness')) expect(fitness).toEqual(example.fitness);
  if (!except.includes('settings')) expect(settings).toEqual(example.settings);
  if (!except.includes('runs'))
    expect(runs.map((r) => r.id)).toEqual(['run-outdoor', 'run-treadmill']);
}

const counts = (file: RestoreFile) =>
  file.unreadable.map(
    (m) =>
      `${m.kind}${m.id === undefined ? '' : `:${m.id}`}${m.count === undefined ? '' : `x${m.count}`}`,
  );

describe('readRestoreFile', () => {
  it.each([
    '',
    '[]',
    'null',
    '{"format":"other","version":1}',
    '{"format":"openrun-export"}',
    '{"format":"openrun-export","version":"1"}',
    '{"format":"openrun-export","version":0}',
  ])('refuses %s as not an export', (text) => {
    expect(read(text)).toBe('notExport');
  });

  it('refuses a newer version', () => {
    expect(read({ ...clone(), version: EXPORT_VERSION + 1 })).toBe('newer');
  });

  it('reads the example export whole', () => {
    const file = readFile(clone());
    expect(file.planState).toBe('ok');
    expect(file.unreadable).toEqual([]);
    expect(file.incomplete).toBe(false);
    expect(file.lost.size).toBe(0);
    expect(file.exportedAt).toBe(example.exportedAt);
    expectRestOf(file, []);
    expect(file.tracks.get('run-outdoor')).toHaveLength(12);
    expect(file.tracks.has('run-treadmill')).toBe(false);
  });

  it('recomputes bests from the track', () => {
    const file = clone();
    file.runs[0].bests = [{ distanceM: 1000, timeS: 1 }];
    const { bests, ...fields } = example.runs[0];
    expect(bests).not.toEqual(file.runs[0].bests);
    const record = checkRunRecord(fields);
    const outdoor = readFile(file).snapshot.runs.find((r) => r.id === 'run-outdoor');
    expect(outdoor?.bests).toEqual(summarize(record).bests);
  });

  it('keeps the checked bests of a run without a track', () => {
    const file = clone();
    const best = { distanceM: 1000, timeS: 300 };
    file.runs[0].track = [];
    file.runs[0].bests = [best];
    const outdoor = readFile(file).snapshot.runs.find((r) => r.id === 'run-outdoor');
    expect(outdoor?.hasTrack).toBe(false);
    expect(outdoor?.bests).toEqual([best]);
  });

  it('reads a file with no plan', () => {
    const file = clone();
    file.training = null;
    file.missing = [];
    const result = readFile(file);
    expect(result.planState).toBe('none');
    expect(result.snapshot.training).toBeNull();
    expect(result.incomplete).toBe(false);
    expectRestOf(result, ['training']);
  });

  it.each([[{ kind: 'plan' }], [{ kind: 'storedFiles' }]])(
    'reads a file whose plan was lost when it was written (%j)',
    (gap) => {
      const file = clone();
      file.training = null;
      file.missing = [gap];
      const result = readFile(file);
      expect(result.planState).toBe('unreadable');
      expect(result.incomplete).toBe(true);
      expect(result.lost.has(gap.kind as 'plan')).toBe(true);
      expectRestOf(result, ['training']);
    },
  );

  it('leaves out a plan that fails its checks', () => {
    const file = clone();
    file.training.plan.weeks = 'x';
    const result = readFile(file);
    expect(result.planState).toBe('unreadable');
    expect(result.snapshot.training).toBeNull();
    expect(counts(result)).toEqual(['plan']);
    expect(result.lost.has('plan')).toBe(true);
    expectRestOf(result, ['training']);
  });

  it.each([
    ['the plan id', (f: Json) => (f.training.id = '../x')],
    ['the id of the next plan', (f: Json) => (f.training.next.id = 'a/b')],
    ['a plan id that is not text', (f: Json) => (f.training.id = 7)],
  ])('leaves out a plan with an unsafe id (%s)', (_name, edit) => {
    const file = clone();
    edit(file);
    const result = readFile(file);
    expect(result.planState).toBe('unreadable');
    expect(result.snapshot.training).toBeNull();
    expectRestOf(result, ['training']);
  });

  it('drops a race plan id that is unsafe and keeps the plan', () => {
    const file = clone();
    const recovery = file.pastPlans.find((p: Json) => p.id === 'plan-recovery');
    file.training = {
      ...file.training,
      plan: recovery.plan,
      history: [],
      racePlanId: '../x',
    };
    delete file.training.next;
    const result = readFile(file);
    expect(result.planState).toBe('ok');
    expect(result.snapshot.training?.plan).toEqual(recovery.plan);
    expect(result.snapshot.training).not.toHaveProperty('racePlanId');
    expect(counts(result)).toEqual(['racePlanId']);
    expectRestOf(result, ['training']);
  });

  it('keeps a safe race plan id of a recovery', () => {
    const file = clone();
    const recovery = file.pastPlans.find((p: Json) => p.id === 'plan-recovery');
    file.training = {
      ...file.training,
      plan: recovery.plan,
      history: [],
      racePlanId: 'plan-race-1',
    };
    delete file.training.next;
    expect(readFile(file).snapshot.training?.racePlanId).toBe('plan-race-1');
  });

  it('leaves out a follower that is not an object, with a nextPlan gap', () => {
    const file = clone();
    file.training.next = 'x';
    const result = readFile(file);
    expect(result.planState).toBe('ok');
    expect(result.snapshot.training).not.toHaveProperty('next');
    expect(counts(result)).toEqual(['nextPlan']);
  });

  it('keeps the plan when its history is not a list, and says so', () => {
    const file = clone();
    file.training.history = 'x';
    const result = readFile(file);
    expect(result.planState).toBe('ok');
    expect(result.snapshot.training?.history).toEqual([]);
    expect(counts(result)).toEqual(['historyx1']);
  });

  it('leaves out past plans with an unsafe id or a bad plan, one gap each', () => {
    const file = clone();
    file.pastPlans[0].id = 'a.b';
    file.pastPlans[1].plan = { weeks: 'x' };
    const result = readFile(file);
    expect(result.snapshot.pastPlans.map((p) => p.id)).toEqual(['plan-race-1']);
    expect(counts(result)).toEqual(['pastPlan', 'pastPlan:plan-recovery']);
    expect(result.lost.has('pastPlan')).toBe(true);
    expectRestOf(result, ['pastPlans']);
  });

  it('leaves out a past plan that is not an object', () => {
    const file = clone();
    file.pastPlans.push(7);
    const result = readFile(file);
    expect(result.snapshot.pastPlans).toHaveLength(3);
    expect(counts(result)).toEqual(['pastPlan']);
  });

  it('keeps the first past plan of an id and counts the other', () => {
    const file = clone();
    const second = { ...structuredClone(file.pastPlans[1]), id: file.pastPlans[0].id };
    file.pastPlans = [file.pastPlans[0], second, file.pastPlans[2]];
    const result = readFile(file);
    expect(result.snapshot.pastPlans.map((p) => p.id)).toEqual(['plan-base', 'plan-race-1']);
    expect(result.snapshot.pastPlans[0]).toEqual(example.pastPlans[0]);
    expect(counts(result)).toEqual(['pastPlan:plan-base']);
  });

  it('leaves out a past plan archived at a time that is not a date', () => {
    const file = clone();
    file.pastPlans[0].archivedAt = 'soon';
    const result = readFile(file);
    expect(result.snapshot.pastPlans.map((p) => p.id)).toEqual(['plan-recovery', 'plan-race-1']);
    expect(counts(result)).toEqual(['pastPlan:plan-base']);
  });

  it('leaves out a history entry applied at a time that is not a date', () => {
    const file = clone();
    file.training.history[0].appliedAt = 'soon';
    const result = readFile(file);
    expect(result.snapshot.training?.history).toEqual([]);
    expect(counts(result)).toEqual(['historyx1']);
    expectRestOf(result, ['training']);
  });

  it('leaves out runs with an unsafe id, that are not objects or repeat an id, in one gap', () => {
    const file = clone();
    const [first, second] = file.runs;
    file.runs = [first, { ...second, id: '../../x' }, 7, { ...second, id: first.id }, second];
    const result = readFile(file);
    expect(result.snapshot.runs.map((r) => r.id)).toEqual(['run-outdoor', 'run-treadmill']);
    expect(counts(result)).toEqual(['runx3']);
    expect(result.lost.has('run')).toBe(true);
    expectRestOf(result, ['runs']);
  });

  it('keeps the first of two runs with one id', () => {
    const file = clone();
    const first = file.runs[0];
    file.runs = [first, { ...first, distanceM: 1 }];
    const result = readFile(file);
    expect(result.snapshot.runs).toHaveLength(1);
    expect(result.snapshot.runs[0]?.distanceM).toBe(first.distanceM);
  });

  it('keeps a run whose track has a bad point, without its track', () => {
    const file = clone();
    file.runs[0].track[3] = { t: 'x', d: 1 };
    const result = readFile(file);
    const outdoor = result.snapshot.runs.find((r) => r.id === 'run-outdoor');
    expect(outdoor?.hasTrack).toBe(false);
    expect(result.tracks.has('run-outdoor')).toBe(false);
    expect(counts(result)).toEqual(['track:run-outdoor']);
    expect(result.lost.has('track')).toBe(true);
  });

  it.each([
    ['runs', 'x', 'runs'],
    ['pastPlans', {}, 'pastPlans'],
    ['fitness', {}, 'fitness'],
  ])('reads %s that is not a list as empty', (field, value, kind) => {
    const file = clone();
    file[field] = value;
    const result = readFile(file);
    expect(counts(result)).toEqual([kind]);
    expect(result.lost.has(kind as 'runs')).toBe(true);
    const snapshot = result.snapshot as unknown as Json;
    expect(snapshot[field]).toEqual([]);
    expectRestOf(result, [field]);
  });

  it.each([
    ['theme', { theme: 'sepia' }],
    ['heartRate', { heartRate: { maxHr: 9999 } }],
    ['unit', { unit: 'furlong' }],
  ])('loses a setting that fails its check (%s)', (kind, edit) => {
    const file = clone();
    file.settings = { ...file.settings, ...edit };
    const result = readFile(file);
    expect([...result.lost]).toEqual([kind]);
    expect(counts(result)).toEqual([kind]);
    expectRestOf(result, ['settings']);
  });

  it('reads a unit that was never chosen as not lost', () => {
    const file = clone();
    file.settings.unit = null;
    const result = readFile(file);
    expect(result.snapshot.settings.unit).toBeNull();
    expect(result.lost.size).toBe(0);
    expect(result.unreadable).toEqual([]);
  });

  it('loses every setting of a file without settings', () => {
    const file = clone();
    delete file.settings;
    const result = readFile(file);
    expect([...result.lost].sort()).toEqual(['heartRate', 'theme', 'unit']);
    expect(result.unreadable.map((m) => m.kind).sort()).toEqual(['heartRate', 'theme', 'unit']);
    expectRestOf(result, ['settings']);
  });

  it('loses a setting that is absent from the settings', () => {
    const file = clone();
    delete file.settings.theme;
    expect([...readFile(file).lost]).toEqual(['theme']);
  });

  it('leaves out an exportedAt that is not a date', () => {
    const file = clone();
    file.exportedAt = 'x';
    expect(readFile(file)).not.toHaveProperty('exportedAt');
  });

  it('takes the gaps the file lists as lost, ignoring entries it cannot read', () => {
    const file = clone();
    file.missing = [
      { kind: 'track', id: 'run-outdoor' },
      { kind: 'bogus' },
      7,
      null,
      { kind: 'run', count: 2 },
    ];
    const result = readFile(file);
    expect(result.incomplete).toBe(true);
    expect([...result.lost].sort()).toEqual(['run', 'track']);
    expect(result.unreadable).toEqual([]);
  });

  it('counts a list of only unreadable entries as incomplete', () => {
    const file = clone();
    file.missing = [7];
    const result = readFile(file);
    expect(result.incomplete).toBe(true);
    expect(result.lost.size).toBe(0);
  });

  it.each([
    ['training', 7],
    ['training', []],
    ['settings', 'x'],
    ['runs', null],
    ['fitness', 'x'],
    ['pastPlans', null],
    ['missing', 'x'],
  ])('does not throw when %s is %j', (field, value) => {
    const file = clone();
    file[field] = value;
    expect(typeof read(file)).toBe('object');
  });

  it('does not throw when one value of the plan, a run or a past plan is replaced', () => {
    const paths: (string | number)[][] = [];
    const walk = (value: unknown, path: (string | number)[], depth: number) => {
      if (typeof value !== 'object' || value === null || depth > 4) return;
      for (const [key, child] of Object.entries(value)) {
        const here = [...path, Array.isArray(value) ? Number(key) : key];
        paths.push(here);
        if (!Array.isArray(child) || child.length > 0)
          walk(Array.isArray(child) ? child.slice(0, 1) : child, here, depth + 1);
      }
    };
    walk({ training: example.training, run: example.runs[0], past: example.pastPlans[2] }, [], 0);
    expect(paths.length).toBeGreaterThan(200);
    for (const path of paths) {
      for (const bad of [null, 'x', {}]) {
        const file: Json = { ...clone(), runs: [structuredClone(example.runs[0])] };
        file.run = file.runs[0];
        file.past = file.pastPlans[2];
        const holder = { training: file.training, run: file.run, past: file.past };
        let at: any = holder; // eslint-disable-line @typescript-eslint/no-explicit-any
        for (const key of path.slice(0, -1)) at = at[key];
        at[path[path.length - 1] as string] = bad;
        expect(() => read(file), JSON.stringify([path, bad])).not.toThrow();
      }
    }
  }, 30_000);

  it('never logs what the file holds', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const file = clone();
    file.pastPlans[0].plan = { secret: 'SECRET-VALUE' };
    file.runs[0].source = { bundleId: 'SECRET-VALUE', app: 'SECRET-VALUE', extra: 1 };
    readFile(file);
    expect(JSON.stringify(warn.mock.calls)).not.toContain('SECRET-VALUE');
  });
});
