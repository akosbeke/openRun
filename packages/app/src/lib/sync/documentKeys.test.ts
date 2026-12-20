import type { IsoDate } from '@openrun/engine';
import type { TrainingDocument } from '@openrun/training';
import { describe, expect, it } from 'vitest';
import { chainOf } from '../export/collect';
import type { ExportTraining } from '../export/collect';
import exampleJson from '../export/example-export.json';
import { readRestoreFile } from '../restore/read';
import type { RestoreFile } from '../restore/read';
import { loadTrainingDocument } from '../trainingStore';
import { documentKeys, trainingKeys } from './documentKeys';

const today = '2026-12-16' as IsoDate;

function exampleDocument(): TrainingDocument {
  const { snapshot } = readRestoreFile(JSON.stringify(exampleJson), today) as RestoreFile;
  return {
    chain: chainOf(snapshot.training as ExportTraining),
    pastPlans: snapshot.pastPlans,
    fitness: snapshot.fitness,
    runs: snapshot.runs,
    activities: snapshot.activities,
    unit: 'mi',
    hr: snapshot.settings.heartRate,
  };
}

const load = (keys: ReadonlyMap<string, string>) =>
  loadTrainingDocument(
    {
      getItem: (key) => keys.get(key) ?? null,
      setItem: () => {
        throw new Error('a load of written keys repairs nothing');
      },
      removeItem: () => {
        throw new Error('a load of written keys repairs nothing');
      },
    },
    today,
  ).doc;

describe('documentKeys', () => {
  it('documentKeys loads back equal with loadTrainingDocument', () => {
    // As the app holds it: loaded once, with its follower and fitness log brought up to date
    const doc = load(documentKeys(exampleDocument()));
    expect(doc.pastPlans.length).toBeGreaterThan(1);
    expect(doc.runs.length).toBeGreaterThan(0);

    expect(load(documentKeys(doc))).toEqual(doc);
  });

  it('writes no plan or unit for a document without them', () => {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { chain, unit, ...noPlan } = exampleDocument();
    const keys = documentKeys(noPlan);

    expect(keys.has('openrun.plan')).toBe(false);
    expect(keys.has('openrun.unit')).toBe(false);
  });
});

describe('trainingKeys', () => {
  it('are the stored keys that hold training, rejected copies and past plans included', () => {
    const stored = [
      'openrun.plan',
      'openrun.plan.rejected',
      'openrun.request',
      'openrun.archive',
      'openrun.archive.p1',
      'openrun.archive-rejected',
      'openrun.fitness',
      'openrun.fitness.rejected',
      'openrun.runSummaries',
      'openrun.runSummaries.rejected',
      'openrun.activities',
      'openrun.unit',
      'openrun.hr',
      'openrun.theme',
      'openrun.sync',
      'openrun.track.r1',
      'openrun.watch.sent',
      'openrun.setupDraft',
    ];

    expect(trainingKeys(stored)).toEqual(stored.slice(0, 13));
  });
});
