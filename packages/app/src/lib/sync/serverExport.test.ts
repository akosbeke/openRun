import type { IsoDate, RunRecord, TrackPoint } from '@plansays/engine';
import { applyOperation, emptyDocument, makeOperation } from '@plansays/training';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { chainOf } from '../export/collect';
import type { ExportTraining } from '../export/collect';
import exampleJson from '../export/example-export.json';
import { exportServerTraining } from './serverExport';

const saved = vi.hoisted(() => ({ name: '', text: '', completed: true }));
vi.mock('../export/saveFile', () => ({
  async saveFile(file: { name: string }, chunks: AsyncIterable<string>) {
    saved.name = file.name;
    saved.text = '';
    for await (const chunk of chunks) saved.text += chunk;
    return saved.completed;
  },
}));

beforeEach(() => {
  saved.completed = true;
});

const today = '2026-12-16' as IsoDate;
const track: TrackPoint[] = [
  { t: 0, d: 0 },
  { t: 60, d: 200 },
];
const record: RunRecord = {
  id: 'server-run',
  source: { bundleId: 'com.apple.health' },
  start: '2026-12-15T09:00:00.000Z',
  end: '2026-12-15T09:25:00.000Z',
  date: '2026-12-15' as IsoDate,
  location: 'outdoor',
  distanceM: 5000,
  movingS: 1500,
  elapsedS: 1600,
  track,
};
const training = (exampleJson as unknown as { training: ExportTraining }).training;
const doc = applyOperation(
  { ...emptyDocument, chain: chainOf(training), unit: 'mi' },
  makeOperation(
    { op: 'recordRuns', args: { records: [record] } },
    { today, at: '2026-12-16T09:30:00.000Z' },
    [],
  ),
).doc;

describe('exporting the server’s training', () => {
  it('saves its plan, settings, runs and tracks as an export file', async () => {
    await exportServerTraining(
      doc,
      new Map([['server-run', track]]),
      new Date('2026-12-16T12:00:00Z'),
    );
    expect(saved.name).toBe('plan-says-run-server-2026-12-16.json');
    const file = JSON.parse(saved.text) as {
      format: string;
      settings: { unit: string };
      training: { id: string };
      runs: { id: string; track: TrackPoint[] }[];
      missing: unknown[];
    };
    expect(file.format).toBe('plansays-export');
    expect(file.settings.unit).toBe('mi');
    // The server doesn't know it, so a restore leaves that of the phone
    expect(file.settings).not.toHaveProperty('language');
    expect(file.training.id).toBe(training.id);
    expect(file.runs.map((r) => [r.id, r.track])).toEqual([['server-run', track]]);
    expect(file.missing).toEqual([]);
  });

  it('resolves whether the runner completed the share', async () => {
    const now = new Date('2026-12-16T12:00:00Z');
    await expect(exportServerTraining(doc, new Map(), now)).resolves.toBe(true);
    saved.completed = false;
    await expect(exportServerTraining(doc, new Map(), now)).resolves.toBe(false);
  });

  it('reports a track the server did not have', async () => {
    const onMissing = vi.fn();
    await exportServerTraining(doc, new Map(), new Date('2026-12-16T12:00:00Z'), onMissing);
    expect(onMissing).toHaveBeenCalledWith(expect.objectContaining({ kind: 'track' }));
    const file = JSON.parse(saved.text) as { missing: { kind: string }[] };
    expect(file.missing.map((m) => m.kind)).toEqual(['track']);
  });
});
