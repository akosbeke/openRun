import { vi } from 'vitest';
import type { IsoDate, PlanRequest } from '@plansays/engine';
import { makeOperation } from '@plansays/training';
import type { OperationBody } from '@plansays/training';
import { fixturePlans } from './plans';

type StoredOperation = Exclude<OperationBody, { op: 'recordRuns' | 'deleteRuns' | 'importRuns' }>;

// What localStorage holds
export const stored = (): Record<string, string> => ({ ...localStorage });

export const storedWith = (prefix: string): string[] =>
  Object.keys(stored()).filter((key) => key.startsWith(prefix));

export const requestFrom = (startDate: IsoDate): PlanRequest => ({
  kind: 'base',
  startDate,
  runner: fixturePlans.benchmark.request.runner,
  style: fixturePlans.benchmark.request.style,
  strength: fixturePlans.benchmark.request.strength,
  fitness: { results: [], weeklyVolumeKm: 20, longestRunKm: 8 },
  base: { weeks: 6, ceilingKm: 30 },
});

// Starts a plan of the visitor's own
export const ownPlan = (startDate: IsoDate): StoredOperation => ({
  op: 'startPlan',
  args: { id: 'own', unit: 'km', request: requestFrom(startDate) },
});

// The app opened in a tab: fresh modules are a fresh launch
export async function openTab() {
  vi.resetModules();
  const storage = await import('../lib/storage');
  const format = await import('../lib/storedFormat');
  const training = await import('../lib/trainingStore');
  const state = await import('../demo/state');
  const { prepareDemo } = await import('../demo/launch');

  const load = (today: IsoDate) => training.loadTrainingDocument(storage.readWriteStorage, today);

  // Changes the training as the app does
  function change(today: IsoDate, ...bodies: StoredOperation[]): void {
    const { doc, fitnessWritable, fitnessStored } = load(today);
    const store = training.createTrainingStore(doc, {
      storage: storage.readWriteStorage,
      tracks: storage.trackStore,
      flush: storage.flushStorage,
      fitnessWritable,
      fitnessStored,
      held: storage.storageHeld,
    });
    for (const body of bodies) {
      const op = makeOperation(body, { today, at: `${today}T12:00:00.000Z` }, []);
      if (!store.dispatch(op).saved) throw new Error(`Could not save ${body.op}`);
    }
    store.saveDirty();
  }

  return { ...storage, ...format, ...state, prepareDemo, load, change };
}

// One launch of the demo, up to the first render
export async function launchDemo(today: IsoDate, build = 'build-1') {
  const tab = await openTab();
  if (tab.checkStoredFormat(tab.readWriteStorage) !== 'ok') throw new Error('Not a demo launch');
  await tab.secureStoredFormat();
  await tab.prepareDemo(today, build);
  return tab;
}
