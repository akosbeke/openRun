import { readFileSync } from 'node:fs';
import { textFor } from '@plansays/text';
import { describe, expect, it } from 'vitest';
import { DEFAULT_GRANTS, historyOf, planOf, unitOf } from '../src/data.js';
import { PLAN_TOOLS } from '../src/plantools.js';
import { PreviewBook } from '../src/preview.js';
import { callTool } from '../src/tool.js';
import { readExport } from './readExport.js';

const TODAY = '2026-12-09';
const EXAMPLE = '../../app/src/lib/export/example-export.json';
const example = () => JSON.parse(readFileSync(new URL(EXAMPLE, import.meta.url), 'utf8'));

describe('readExport', () => {
  it('reads the example export with nothing skipped', () => {
    const file = example();
    const { data, skipped } = readExport(file, TODAY);
    expect(skipped).toEqual([]);
    expect(data.today).toBe(TODAY);
    expect(unitOf(data)).toBe('mi');
    expect(planOf(data)?.weeks).toHaveLength(file.training.plan.weeks.length);
    expect(data.doc.runs).toHaveLength(file.runs.length);
    expect(data.doc.activities).toHaveLength(file.activities.length);
    expect(data.doc.hr.maxHr).toBe(190);
    expect(data.waiting).toEqual([]);
    expect(data.doc.startTimes).toEqual(file.startTimes);
  });

  it('skips start times it cannot read and names them without their values', () => {
    const file = { ...example(), startTimes: { '2026-12-16-race-1': 'secret' } };
    const { data, skipped } = readExport(file, TODAY);
    expect(data.doc).not.toHaveProperty('startTimes');
    expect(skipped).toEqual(['startTimes: malformed']);
  });

  it('reads the chain, the past plans and the run tracks into the training document', () => {
    const file = example();
    const { data } = readExport(file, TODAY);
    const { chain } = data.doc;
    expect(chain).toMatchObject({
      currentId: file.training.id,
      fallback: false,
      goalDismissed: false,
      next: { id: file.training.next.id, lined: false },
      lined: file.training.linedUp,
      raceResult: file.training.raceResult,
    });
    expect(chain?.current.history.map((h) => h.id)).toEqual(['change-1']);
    expect(data.doc.pastPlans.map((p) => [p.id, p.archivedAt])).toEqual(
      file.pastPlans.map((p: { id: string; archivedAt: string }) => [p.id, p.archivedAt]),
    );
    expect(data.doc.runs.map((r) => r.hasTrack)).toEqual([true, false]);
    expect(data.tracks.get('run-outdoor')).toEqual(file.runs[0].track);
  });

  it('skips a lined-up request the engine refuses but keeps the plan', () => {
    const file = example();
    file.training.linedUp = { kind: 'nonsense' };
    const { data, skipped } = readExport(file, TODAY);
    expect(data.doc.chain?.lined).toBeUndefined();
    expect(planOf(data)).toBeDefined();
    expect(skipped).toEqual([expect.stringMatching(/^linedUp: /)]);
  });

  it('refuses a file that is not a Plan Says Run export', () => {
    expect(() => readExport({ ...example(), format: 'other' }, TODAY)).toThrow(
      'Not a Plan Says Run export file.',
    );
    expect(() => readExport(null, TODAY)).toThrow('Not a Plan Says Run export file.');
  });

  it('refuses a version that is not a whole number from 1', () => {
    for (const version of [0, -1, 1.5, '2', undefined]) {
      expect(() => readExport({ ...example(), version }, TODAY), String(version)).toThrow(
        'Not a valid export version.',
      );
    }
  });

  it('refuses a version newer than 7', () => {
    expect(() => readExport({ ...example(), version: 8 }, TODAY)).toThrow(
      'Export version 8 is newer than this connector reads (7).',
    );
  });

  it('refuses a file of a test version', () => {
    for (const version of [1, 2, 3, 4]) {
      expect(() => readExport({ ...example(), version }, TODAY), String(version)).toThrow(
        'This file is from an earlier test version of Plan Says Run',
      );
    }
  });

  // A file that later versions must keep reading (see packages/training/src/format5.test.ts)
  it('reads the export of the first version with format 5 with nothing skipped', () => {
    const url = new URL('../../training/src/fixtures/format5/export.json', import.meta.url);
    const file = JSON.parse(readFileSync(url, 'utf8'));
    const { data, skipped } = readExport(file, '2026-12-09');
    expect(skipped).toEqual([]);
    expect(data.doc.chain?.current.history).toEqual(file.training.history);
    expect(data.doc.pastPlans).toEqual(file.pastPlans);
    expect(data.doc.fitness).toEqual(file.fitness);
    expect(data.doc.runs).toHaveLength(file.runs.length);
  });

  it('reads the start times of the export of format 6 with nothing skipped', () => {
    const url = new URL('../../training/src/fixtures/format6/export.json', import.meta.url);
    const file = JSON.parse(readFileSync(url, 'utf8'));
    const { data, skipped } = readExport(file, '2026-12-14');
    expect(skipped).toEqual([]);
    expect(data.doc.startTimes).toEqual(file.startTimes);
  });

  it('reads the plan of the export of format 7, with sessions in another week, with nothing skipped', () => {
    const url = new URL('../../training/src/fixtures/format7/export.json', import.meta.url);
    const file = JSON.parse(readFileSync(url, 'utf8'));
    const { data, skipped } = readExport(file, '2026-12-08');
    expect(skipped).toEqual([]);
    expect(data.doc.chain?.current).toEqual({
      plan: file.training.plan,
      history: file.training.history,
    });
  });

  it('skips a run with a bad distance and names it without its values', () => {
    const file = example();
    const id = file.runs[0].id;
    file.runs[0].distanceM = -5;
    const { data, skipped } = readExport(file, TODAY);
    expect(data.doc.runs.map((r) => r.id)).not.toContain(id);
    expect(data.doc.runs).toHaveLength(file.runs.length - 1);
    expect(skipped).toHaveLength(1);
    expect(skipped[0]).toMatch(new RegExp(`^run ${id}: `));
    expect(skipped[0]).not.toContain('-5');
  });

  it('skips a history item whose plan is broken and a bad past plan', () => {
    const file = example();
    file.training.history = [
      {
        id: 'h1',
        note: { kind: 'easeBackIn' },
        appliedAt: '2026-12-01T10:00:00Z',
        before: {},
      },
    ];
    file.pastPlans = [{ id: 'p1', plan: { weeks: 'x' }, outcome: 'completed' }];
    const { data, skipped } = readExport(file, TODAY);
    expect(historyOf(data)).toEqual([]);
    expect(data.doc.pastPlans).toEqual([]);
    expect(skipped.some((s) => s.startsWith('history h1: '))).toBe(true);
    expect(skipped.some((s) => s.startsWith('pastPlan p1: '))).toBe(true);
  });

  it('skips a history item without a known change description', () => {
    const file = example();
    file.training.history = [
      {
        id: 'h1',
        note: { kind: 'magic' },
        appliedAt: '2026-12-01T10:00:00Z',
        before: file.training.plan,
      },
    ];
    const { data, skipped } = readExport(file, TODAY);
    expect(historyOf(data)).toEqual([]);
    expect(skipped).toEqual(['history h1: invalid note.kind']);
  });

  it('skips a bad race result but keeps the plan', () => {
    const file = example();
    file.training.raceResult = { distanceM: 10000, timeS: -1, date: '2026-12-01' };
    const { data, skipped } = readExport(file, TODAY);
    expect(data.doc.chain?.raceResult).toBeUndefined();
    expect(planOf(data)).toBeDefined();
    expect(skipped).toEqual([expect.stringMatching(/^raceResult: /)]);
  });

  it('skips a whole bad fitness log', () => {
    const file = example();
    file.fitness = [{ nonsense: true }];
    const { data, skipped } = readExport(file, TODAY);
    expect(data.doc.fitness).toEqual([]);
    expect(skipped).toEqual([expect.stringMatching(/^fitness: /)]);
  });

  it('reads a file without a plan, and the plan tools say so', () => {
    const { data } = readExport({ ...example(), training: null }, TODAY);
    expect(planOf(data)).toBeUndefined();
    const result = callTool(
      PLAN_TOOLS,
      {
        data,
        text: textFor('en'),
        grants: DEFAULT_GRANTS,
        now: new Date('2026-12-09T10:00:00Z'),
        previews: new PreviewBook(() => 'id'),
        apply: () => '',
      },
      'plan_overview',
      {},
    );
    expect(JSON.stringify(result)).toContain('No plan in Plan Says Run yet.');
  });

  it('reads the unit as km when the runner never chose one', () => {
    const file = example();
    file.settings.unit = null;
    expect(unitOf(readExport(file, TODAY).data)).toBe('km');
  });

  it('reports a unit that is neither km nor mi, and reads km', () => {
    const file = example();
    file.settings.unit = 'furlongs';
    const { data, skipped } = readExport(file, TODAY);
    expect(skipped).toEqual([expect.stringMatching(/^unit: .*furlongs/)]);
    expect(unitOf(data)).toBe('km');
  });
});
