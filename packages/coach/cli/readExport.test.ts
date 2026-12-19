import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DEFAULT_GRANTS } from '../src/data.js';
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
    expect(data.unit).toBe('mi');
    expect(data.plan?.weeks).toHaveLength(file.training.plan.weeks.length);
    expect(data.runs).toHaveLength(file.runs.length);
    expect(data.activities).toHaveLength(file.activities.length);
    expect(data.hr.maxHr).toBe(190);
    expect(data.waiting).toEqual([]);
  });

  it('refuses a file that is not an openRun export', () => {
    expect(() => readExport({ ...example(), format: 'other' }, TODAY)).toThrow(
      'Not an openRun export file.',
    );
    expect(() => readExport(null, TODAY)).toThrow('Not an openRun export file.');
  });

  it('refuses a version that is not a whole number from 1', () => {
    for (const version of [0, -1, 1.5, '2', undefined]) {
      expect(() => readExport({ ...example(), version }, TODAY), String(version)).toThrow(
        'Not a valid export version.',
      );
    }
  });

  it('refuses a version newer than 4', () => {
    expect(() => readExport({ ...example(), version: 5 }, TODAY)).toThrow(
      'Export version 5 is newer than this connector reads (4).',
    );
  });

  it('skips a run with a bad distance and names it without its values', () => {
    const file = example();
    const id = file.runs[0].id;
    file.runs[0].distanceM = -5;
    const { data, skipped } = readExport(file, TODAY);
    expect(data.runs.map((r) => r.id)).not.toContain(id);
    expect(data.runs).toHaveLength(file.runs.length - 1);
    expect(skipped).toHaveLength(1);
    expect(skipped[0]).toMatch(new RegExp(`^run ${id}: `));
    expect(skipped[0]).not.toContain('-5');
  });

  it('skips a history item whose plan is broken and a bad past plan', () => {
    const file = example();
    file.training.history = [
      { id: 'h1', label: 'Moved a run', appliedAt: '2026-12-01T10:00:00Z', before: {} },
    ];
    file.pastPlans = [{ id: 'p1', plan: { weeks: 'x' }, outcome: 'completed' }];
    const { data, skipped } = readExport(file, TODAY);
    expect(data.history).toEqual([]);
    expect(data.pastPlans).toEqual([]);
    expect(skipped.some((s) => s.startsWith('history h1: '))).toBe(true);
    expect(skipped.some((s) => s.startsWith('pastPlan p1: '))).toBe(true);
  });

  it('skips a history item whose label is over 200 characters', () => {
    const file = example();
    file.training.history = [
      {
        id: 'h1',
        label: 'x'.repeat(201),
        appliedAt: '2026-12-01T10:00:00Z',
        before: file.training.plan,
      },
    ];
    const { data, skipped } = readExport(file, TODAY);
    expect(data.history).toEqual([]);
    expect(skipped).toEqual(['history h1: invalid label']);
  });

  it('skips a bad race result but keeps the plan', () => {
    const file = example();
    file.training.raceResult = { distanceM: 10000, timeS: -1, date: '2026-12-01' };
    const { data, skipped } = readExport(file, TODAY);
    expect(data.raceResult).toBeUndefined();
    expect(data.plan).toBeDefined();
    expect(skipped).toEqual([expect.stringMatching(/^raceResult: /)]);
  });

  it('skips a whole bad fitness log', () => {
    const file = example();
    file.fitness = [{ nonsense: true }];
    const { data, skipped } = readExport(file, TODAY);
    expect(data.fitness).toEqual([]);
    expect(skipped).toEqual([expect.stringMatching(/^fitness: /)]);
  });

  it('reads a file without a plan, and the plan tools say so', () => {
    const { data } = readExport({ ...example(), training: null }, TODAY);
    expect(data.plan).toBeUndefined();
    const result = callTool(
      PLAN_TOOLS,
      {
        data,
        grants: DEFAULT_GRANTS,
        now: new Date('2026-12-09T10:00:00Z'),
        previews: new PreviewBook(() => 'id'),
        apply: () => '',
      },
      'plan_overview',
      {},
    );
    expect(JSON.stringify(result)).toContain('No plan in openRun yet.');
  });

  it('reads the unit as km when the runner never chose one', () => {
    const file = example();
    file.settings.unit = null;
    expect(readExport(file, TODAY).data.unit).toBe('km');
  });
});
